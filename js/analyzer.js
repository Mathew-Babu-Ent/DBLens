// --- Blast-Radius & Lineage Engine ---
export function computeBlastRadius(schema, rootTableId, maxHops = 2) {
  const upstream = new Set(); // Parent tables root depends on
  const downstream = new Set(); // Child tables referencing root
  const cascadeDownstream = new Set(); // Reached exclusively via ON DELETE CASCADE
  const highlightedRelIds = new Set();
  const cascadeRelIds = new Set();

  // Upstream BFS (follow fromTable -> toTable)
  let q = [{ id: rootTableId, depth: 0 }];
  const seenUp = new Set([rootTableId]);
  while (q.length > 0) {
    const { id, depth } = q.shift();
    if (depth >= maxHops) continue;
    for (const r of schema.relationships) {
      if (r.fromTable === id && r.toTable !== rootTableId) {
        highlightedRelIds.add(r.id);
        if (!seenUp.has(r.toTable)) {
          seenUp.add(r.toTable);
          upstream.add(r.toTable);
          q.push({ id: r.toTable, depth: depth + 1 });
        }
      }
    }
  }

  // Downstream BFS (follow toTable -> fromTable)
  q = [{ id: rootTableId, depth: 0, viaCascade: true }];
  const seenDown = new Set([rootTableId]);
  while (q.length > 0) {
    const { id, depth, viaCascade } = q.shift();
    if (depth >= maxHops) continue;
    for (const r of schema.relationships) {
      if (r.toTable === id && r.fromTable !== rootTableId) {
        highlightedRelIds.add(r.id);
        const isCascade = viaCascade && /CASCADE/i.test(r.onDelete);
        if (isCascade) {
          cascadeRelIds.add(r.id);
          cascadeDownstream.add(r.fromTable);
        }
        if (!seenDown.has(r.fromTable)) {
          seenDown.add(r.fromTable);
          downstream.add(r.fromTable);
          q.push({ id: r.fromTable, depth: depth + 1, viaCascade: isCascade });
        }
      }
    }
  }

  return {
    rootTableId,
    upstream,
    downstream,
    cascadeDownstream,
    highlightedRelIds,
    cascadeRelIds
  };
}

// --- Schema X-Ray Linter & Health Score (0-100) ---
export function runSchemaXRay(schema) {
  const issues = [];
  const tblMap = new Map(schema.tables.map((t) => [t.id, t]));
  const snakeCount = schema.tables.filter((t) => /^[a-z][a-z0-9_]*$/.test(t.name)).length;
  const camelCount = schema.tables.filter((t) => /^[a-z][a-zA-Z0-9]*$/.test(t.name) && /[A-Z]/.test(t.name)).length;

  if (snakeCount > 0 && camelCount > 0) {
    issues.push({
      severity: 'info',
      title: 'Mixed naming conventions',
      detail: `Detected ${snakeCount} snake_case and ${camelCount} camelCase table names.`
    });
  }

  for (const tbl of schema.tables) {
    const hasPk = tbl.columns.some((c) => c.pk);
    if (!hasPk) {
      issues.push({
        severity: 'error',
        title: `Missing Primary Key: ${tbl.name}`,
        detail: 'Without a PK, rows cannot be uniquely referenced or updated safely.',
        tableId: tbl.id
      });
    }

    for (const c of tbl.columns) {
      if (c.pk && c.nullable) {
        issues.push({
          severity: 'error',
          title: `Nullable Primary Key: ${tbl.name}.${c.name}`,
          detail: 'Primary keys must disallow NULL values.',
          tableId: tbl.id
        });
      }
    }

    if (tbl.columns.length > 20) {
      issues.push({
        severity: 'warning',
        title: `Wide "God Table": ${tbl.name} (${tbl.columns.length} cols)`,
        detail: 'Consider normalizing unrelated attributes into satellite tables.',
        tableId: tbl.id
      });
    }

    const connected = schema.relationships.some((r) => r.fromTable === tbl.id || r.toTable === tbl.id);
    if (!connected && schema.tables.length > 1) {
      issues.push({
        severity: 'info',
        title: `Orphan table: ${tbl.name}`,
        detail: 'No foreign keys reference or originate from this table.',
        tableId: tbl.id
      });
    }
  }

  for (const rel of schema.relationships) {
    const ft = tblMap.get(rel.fromTable);
    const tt = tblMap.get(rel.toTable);
    const fc = ft?.columns.find((c) => c.name === rel.fromColumn);
    const tc = tt?.columns.find((c) => c.name === rel.toColumn);
    if (!ft || !tt || !fc || !tc) continue;

    if (!rel.inferred && fc.normalizedType !== tc.normalizedType) {
      issues.push({
        severity: 'error',
        title: `FK type mismatch: ${ft.name}.${fc.name}`,
        detail: `${fc.type} (${fc.normalizedType}) references ${tt.name}.${tc.name} (${tc.type}).`,
        tableId: ft.id
      });
    }

    const isIndexed = fc.pk || fc.unique || ft.indexes.some((ix) => ix.columns[0]?.toLowerCase() === fc.name.toLowerCase());
    if (!rel.inferred && !isIndexed) {
      issues.push({
        severity: 'warning',
        title: `Unindexed FK: ${ft.name}.${fc.name}`,
        detail: 'Add an index to accelerate JOINs and DELETE cascades.',
        tableId: ft.id
      });
    }
  }

  // Circular FK loop check
  const adj = new Map();
  for (const r of schema.relationships) {
    if (r.fromTable === r.toTable) continue;
    if (!adj.has(r.fromTable)) adj.set(r.fromTable, []);
    adj.get(r.fromTable).push(r.toTable);
  }
  const visited = new Set();
  const stack = new Set();
  let hasCycle = false;
  const dfs = (id) => {
    visited.add(id);
    stack.add(id);
    for (const nxt of adj.get(id) || []) {
      if (stack.has(nxt)) hasCycle = true;
      else if (!visited.has(nxt)) dfs(nxt);
    }
    stack.delete(id);
  };
  for (const t of schema.tables) {
    if (!visited.has(t.id)) dfs(t.id);
  }
  if (hasCycle) {
    issues.push({
      severity: 'warning',
      title: 'Circular FK dependency loop detected',
      detail: 'Circular references complicate bulk loads, migrations, and cascading deletes.'
    });
  }

  const penalty = issues.reduce(
    (sum, i) => sum + (i.severity === 'error' ? 14 : i.severity === 'warning' ? 6 : 2),
    0
  );
  const score = Math.max(0, Math.min(100, 100 - penalty));
  return { score, issues };
}

// --- Visual Schema Diff Engine (v1 vs v2) ---
export function computeVisualDiff(base, target) {
  const tableStatus = new Map(); // tableId -> 'added' | 'removed' | 'modified' | 'unchanged'
  const columnDiffs = new Map(); // tableId -> Map<colName, { status, oldType?, newType? }>
  const relStatus = new Map(); // relId -> 'added' | 'removed' | 'unchanged'
  const summary = [];
  const sqlLines = ['-- DBLens Schema Diff Migration (PostgreSQL)', ''];

  const baseTbls = new Map(base.tables.map((t) => [t.name.toLowerCase(), t]));
  const targetTbls = new Map(target.tables.map((t) => [t.name.toLowerCase(), t]));
  const unionTables = [];

  for (const t of target.tables) {
    const old = baseTbls.get(t.name.toLowerCase());
    if (!old) {
      tableStatus.set(t.id, 'added');
      summary.push({ type: 'added', text: `Table added: ${t.name} (${t.columns.length} cols)` });
      sqlLines.push(`CREATE TABLE "${t.name}" (\n${t.columns.map((c) => `  "${c.name}" ${c.type}${c.pk ? ' PRIMARY KEY' : ''}${!c.nullable && !c.pk ? ' NOT NULL' : ''}`).join(',\n')}\n);`);
      unionTables.push(t);
    } else {
      const colMap = new Map();
      const oldCols = new Map(old.columns.map((c) => [c.name.toLowerCase(), c]));
      const newCols = new Map(t.columns.map((c) => [c.name.toLowerCase(), c]));
      let modified = false;

      for (const nc of t.columns) {
        const oc = oldCols.get(nc.name.toLowerCase());
        if (!oc) {
          colMap.set(nc.name, { status: 'added' });
          summary.push({ type: 'added', text: `Column added: ${t.name}.${nc.name} (${nc.type})` });
          sqlLines.push(`ALTER TABLE "${t.name}" ADD COLUMN "${nc.name}" ${nc.type}${!nc.nullable ? ' NOT NULL' : ''};`);
          modified = true;
        } else if (oc.type !== nc.type || oc.nullable !== nc.nullable) {
          colMap.set(nc.name, { status: 'modified', oldType: oc.type, newType: nc.type, oldNull: oc.nullable, newNull: nc.nullable });
          summary.push({ type: 'modified', text: `Column changed: ${t.name}.${nc.name} (${oc.type} → ${nc.type})` });
          if (oc.type !== nc.type) {
            sqlLines.push(`ALTER TABLE "${t.name}" ALTER COLUMN "${nc.name}" TYPE ${nc.type};`);
          }
          modified = true;
        } else {
          colMap.set(nc.name, { status: 'unchanged' });
        }
      }
      for (const oc of old.columns) {
        if (!newCols.has(oc.name.toLowerCase())) {
          colMap.set(oc.name, { status: 'removed' });
          summary.push({ type: 'removed', text: `Column removed: ${t.name}.${oc.name}` });
          sqlLines.push(`ALTER TABLE "${t.name}" DROP COLUMN IF EXISTS "${oc.name}";`);
          modified = true;
        }
      }
      // Include removed columns in display union
      const mergedCols = [...t.columns];
      for (const oc of old.columns) {
        if (!newCols.has(oc.name.toLowerCase())) mergedCols.push(oc);
      }
      columnDiffs.set(t.id, colMap);
      tableStatus.set(t.id, modified ? 'modified' : 'unchanged');
      unionTables.push({ ...t, columns: mergedCols });
    }
  }

  for (const ot of base.tables) {
    if (!targetTbls.has(ot.name.toLowerCase())) {
      tableStatus.set(ot.id, 'removed');
      summary.push({ type: 'removed', text: `Table removed: ${ot.name}` });
      sqlLines.push(`DROP TABLE IF EXISTS "${ot.name}" CASCADE;`);
      unionTables.push(ot);
    }
  }

  const baseRels = new Set(base.relationships.map((r) => r.id));
  const targetRels = new Set(target.relationships.map((r) => r.id));
  const unionRels = [];
  for (const r of target.relationships) {
    const st = baseRels.has(r.id) ? 'unchanged' : 'added';
    relStatus.set(r.id, st);
    if (st === 'added') summary.push({ type: 'added', text: `Relationship added: ${r.fromTable}.${r.fromColumn} → ${r.toTable}.${r.toColumn}` });
    unionRels.push(r);
  }
  for (const r of base.relationships) {
    if (!targetRels.has(r.id)) {
      relStatus.set(r.id, 'removed');
      summary.push({ type: 'removed', text: `Relationship removed: ${r.fromTable}.${r.fromColumn} → ${r.toTable}.${r.toColumn}` });
      unionRels.push(r);
    }
  }

  if (summary.length === 0) sqlLines.push('-- Schemas are identical.');

  return {
    tableStatus,
    columnDiffs,
    relStatus,
    summary,
    sql: sqlLines.join('\n'),
    unionSchema: {
      ...target,
      meta: { ...target.meta, name: `${base.meta.name} vs ${target.meta.name}` },
      tables: unionTables,
      relationships: unionRels
    }
  };
}

// --- Column Data Profiler ---
export function profileTableData(table) {
  const rows = table.sampleRows || [];
  if (rows.length === 0) return [];

  return table.columns.map((col) => {
    const vals = rows.map((r) => r[col.name]);
    const nonNull = vals.filter((v) => v !== null && v !== undefined && v !== '');
    const fillPct = Math.round((nonNull.length / rows.length) * 100);

    const freq = new Map();
    for (const v of nonNull) {
      const k = String(v);
      freq.set(k, (freq.get(k) || 0) + 1);
    }
    const distinct = freq.size;
    const topValues = [...freq.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([value, count]) => ({ value, count, pct: Math.round((count / rows.length) * 100) }));

    let minVal = null;
    let maxVal = null;
    if (col.normalizedType === 'integer' || col.normalizedType === 'numeric') {
      const nums = nonNull.map(Number).filter((n) => Number.isFinite(n));
      if (nums.length > 0) {
        minVal = String(Math.min(...nums));
        maxVal = String(Math.max(...nums));
      }
    } else if (col.normalizedType === 'datetime') {
      const dates = nonNull.map((v) => String(v).slice(0, 10)).sort();
      if (dates.length > 0) {
        minVal = dates[0];
        maxVal = dates[dates.length - 1];
      }
    }

    return {
      column: col.name,
      type: col.type,
      rowCount: rows.length,
      nonNullCount: nonNull.length,
      fillPct,
      distinct,
      minVal,
      maxVal,
      topValues
    };
  });
}
