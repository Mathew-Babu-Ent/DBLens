import { normalizeSchemaIR } from '../state.js';

export const LIVE_BRIDGE_QUERIES = {
  postgresql: `-- Run in PostgreSQL (read-only) and paste the JSON result into DBLens
SELECT json_build_object(
  'sourceType', 'postgresql',
  'tables', COALESCE((
    SELECT json_agg(json_build_object(
      'name', t.table_name,
      'schema', t.table_schema,
      'columns', (
        SELECT json_agg(json_build_object(
          'name', c.column_name,
          'type', c.udt_name,
          'nullable', c.is_nullable = 'YES',
          'defaultValue', COALESCE(c.column_default, ''),
          'pk', EXISTS (
            SELECT 1 FROM information_schema.table_constraints tc
            JOIN information_schema.key_column_usage kcu ON tc.constraint_name = kcu.constraint_name AND tc.table_schema = kcu.table_schema
            WHERE tc.constraint_type = 'PRIMARY KEY' AND tc.table_name = t.table_name AND kcu.column_name = c.column_name
          )
        ) ORDER BY c.ordinal_position)
        FROM information_schema.columns c
        WHERE c.table_schema = t.table_schema AND c.table_name = t.table_name
      )
    ))
    FROM information_schema.tables t
    WHERE t.table_schema NOT IN ('pg_catalog', 'information_schema') AND t.table_type = 'BASE TABLE'
  ), '[]'::json),
  'relationships', COALESCE((
    SELECT json_agg(json_build_object(
      'name', tc.constraint_name,
      'fromTable', kcu.table_name,
      'fromColumn', kcu.column_name,
      'toTable', ccu.table_name,
      'toColumn', ccu.column_name,
      'onDelete', rc.delete_rule
    ))
    FROM information_schema.table_constraints tc
    JOIN information_schema.key_column_usage kcu ON tc.constraint_name = kcu.constraint_name AND tc.table_schema = kcu.table_schema
    JOIN information_schema.constraint_column_usage ccu ON ccu.constraint_name = tc.constraint_name AND ccu.table_schema = tc.table_schema
    JOIN information_schema.referential_constraints rc ON rc.constraint_name = tc.constraint_name
    WHERE tc.constraint_type = 'FOREIGN KEY'
  ), '[]'::json)
) AS dblens_schema;`,

  mysql: `-- Run in MySQL 8+ (read-only) and paste the JSON result into DBLens
SELECT JSON_OBJECT(
  'sourceType', 'mysql',
  'tables', (
    SELECT JSON_ARRAYAGG(JSON_OBJECT(
      'name', t.TABLE_NAME,
      'schema', t.TABLE_SCHEMA,
      'columns', (
        SELECT JSON_ARRAYAGG(JSON_OBJECT(
          'name', c.COLUMN_NAME,
          'type', c.COLUMN_TYPE,
          'nullable', c.IS_NULLABLE = 'YES',
          'pk', c.COLUMN_KEY = 'PRI',
          'unique', c.COLUMN_KEY = 'UNI'
        ))
        FROM INFORMATION_SCHEMA.COLUMNS c
        WHERE c.TABLE_SCHEMA = t.TABLE_SCHEMA AND c.TABLE_NAME = t.TABLE_NAME
      )
    ))
    FROM INFORMATION_SCHEMA.TABLES t
    WHERE t.TABLE_SCHEMA = DATABASE() AND t.TABLE_TYPE = 'BASE TABLE'
  ),
  'relationships', (
    SELECT COALESCE(JSON_ARRAYAGG(JSON_OBJECT(
      'name', k.CONSTRAINT_NAME,
      'fromTable', k.TABLE_NAME,
      'fromColumn', k.COLUMN_NAME,
      'toTable', k.REFERENCED_TABLE_NAME,
      'toColumn', k.REFERENCED_COLUMN_NAME
    )), JSON_ARRAY())
    FROM INFORMATION_SCHEMA.KEY_COLUMN_USAGE k
    WHERE k.TABLE_SCHEMA = DATABASE() AND k.REFERENCED_TABLE_NAME IS NOT NULL
  )
) AS dblens_schema;`,

  sqlserver: `-- Run in SQL Server (read-only) and paste JSON result into DBLens
SELECT (
  SELECT t.name AS [name], SCHEMA_NAME(t.schema_id) AS [schema],
    (SELECT c.name AS [name], TYPE_NAME(c.user_type_id) AS [type], c.is_nullable AS [nullable]
     FROM sys.columns c WHERE c.object_id = t.object_id FOR JSON PATH) AS [columns]
  FROM sys.tables t FOR JSON PATH
) AS tables_json;`,

  oracle: `-- Run in Oracle (read-only) and export/paste result into DBLens
SELECT table_name, column_name, data_type, nullable
FROM user_tab_columns
ORDER BY table_name, column_id;`,

  snowflake: `-- Run in Snowflake (read-only) and paste CSV/JSON output into DBLens
SELECT TABLE_NAME, COLUMN_NAME, DATA_TYPE, IS_NULLABLE
FROM INFORMATION_SCHEMA.COLUMNS
WHERE TABLE_SCHEMA = CURRENT_SCHEMA()
ORDER BY TABLE_NAME, ORDINAL_POSITION;`
};

// --- Prisma Schema Parser ---
export function parsePrisma(text, name = 'schema.prisma') {
  const cleaned = String(text || '').replace(/\/\/[^\n]*/g, '');
  const enums = [];
  const tables = [];
  const pendingRels = [];

  const enumRe = /enum\s+(\w+)\s*\{([\s\S]*?)\}/g;
  let em;
  while ((em = enumRe.exec(cleaned)) !== null) {
    const values = em[2].split(/\r?\n/).map((l) => l.trim().split(/\s+/)[0]).filter(Boolean);
    enums.push({ name: em[1], values });
  }

  const modelRe = /model\s+(\w+)\s*\{([\s\S]*?)\}/g;
  let mm;
  while ((mm = modelRe.exec(cleaned)) !== null) {
    const modelName = mm[1];
    const body = mm[2];
    const tbl = { id: modelName, name: modelName, columns: [], indexes: [], rawSql: mm[0] };

    for (const rawLine of body.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line) continue;

      if (line.startsWith('@@map(')) {
        const m = line.match(/@@map\("([^"]+)"\)/);
        if (m) {
          tbl.name = m[1];
        }
        continue;
      }
      if (line.startsWith('@@index(') || line.startsWith('@@unique(')) {
        const colsM = line.match(/\[([^\]]+)\]/);
        if (colsM) {
          const cols = colsM[1].split(',').map((c) => c.trim()).filter(Boolean);
          tbl.indexes.push({ name: `idx_${tbl.name}_${cols.join('_')}`, columns: cols, unique: line.startsWith('@@unique') });
        }
        continue;
      }
      if (line.startsWith('@@')) continue;

      const fm = line.match(/^(\w+)\s+([^\s]+)\s*(.*)$/);
      if (!fm) continue;
      const colName = fm[1];
      let colType = fm[2];
      const attrs = fm[3] || '';

      const relM = attrs.match(/@relation\(([^)]+)\)/);
      if (relM) {
        const fieldsM = relM[1].match(/fields:\s*\[([^\]]+)\]/);
        const refsM = relM[1].match(/references:\s*\[([^\]]+)\]/);
        const delM = relM[1].match(/onDelete:\s*(\w+)/);
        if (fieldsM && refsM) {
          pendingRels.push({
            name: `fk_${modelName}_${fieldsM[1].trim()}`,
            fromTable: modelName,
            fromColumn: fieldsM[1].split(',')[0].trim(),
            toTable: colType.replace(/[?\[\]]/g, ''),
            toColumn: refsM[1].split(',')[0].trim(),
            onDelete: delM ? delM[1].replace(/([a-z])([A-Z])/g, '$1 $2').toUpperCase() : 'NO ACTION'
          });
        }
        continue;
      }

      // Skip reverse list relation fields
      if (colType.endsWith('[]')) continue;

      const nullable = colType.endsWith('?');
      colType = colType.replace(/\?$/, '');
      const defM = attrs.match(/@default\(([^)]+)\)/);

      tbl.columns.push({
        name: colName,
        type: colType,
        pk: /@id\b/.test(attrs),
        unique: /@unique\b/.test(attrs),
        nullable,
        defaultValue: defM ? defM[1] : ''
      });
    }
    if (tbl.columns.length > 0) tables.push(tbl);
  }

  return normalizeSchemaIR({ enums, tables, relationships: pendingRels }, { name, sourceType: 'prisma' });
}

// --- Drizzle ORM Parser ---
export function parseDrizzle(text, name = 'schema.ts') {
  const cleaned = String(text || '').replace(/\/\/[^\n]*/g, '');
  const enums = [];
  const tables = [];
  const pendingRels = [];
  const varToTable = new Map();

  const enumRe = /export\s+const\s+(\w+)\s*=\s*pgEnum\(\s*'([^']+)'\s*,\s*\[([\s\S]*?)\]\s*\)/g;
  let em;
  while ((em = enumRe.exec(cleaned)) !== null) {
    const values = em[3].split(',').map((s) => s.trim().replace(/^['"]|['"]$/g, '')).filter(Boolean);
    enums.push({ name: em[2], values });
  }

  const tblRe = /(?:export\s+)?const\s+(\w+)\s*=\s*(?:pgTable|mysqlTable|sqliteTable)\(\s*['"]([^'"]+)['"]\s*,\s*\{([\s\S]*?)\}\s*(?:,|\))/g;
  let tm;
  while ((tm = tblRe.exec(cleaned)) !== null) {
    const varName = tm[1];
    const tblName = tm[2];
    varToTable.set(varName, tblName);
    const body = tm[3];
    const tbl = { id: tblName, name: tblName, columns: [], indexes: [], rawSql: tm[0] };

    const colRe = /(\w+)\s*:\s*(\w+)\(\s*['"]([^'"]+)['"][^)]*\)((?:\.\w+\([^)]*\))*)/g;
    let cm;
    while ((cm = colRe.exec(body)) !== null) {
      const builder = cm[2];
      const colName = cm[3];
      const chain = cm[4] || '';
      tbl.columns.push({
        name: colName,
        type: builder,
        pk: /\.primaryKey\(/.test(chain),
        unique: /\.unique\(/.test(chain),
        nullable: !/\.notNull\(|\.primaryKey\(/.test(chain),
        defaultValue: /\.defaultNow\(/.test(chain) ? 'now()' : /\.defaultRandom\(/.test(chain) ? 'gen_random_uuid()' : ''
      });

      const refM = chain.match(/\.references\(\s*\(\)\s*=>\s*(\w+)\.(\w+)/);
      if (refM) {
        pendingRels.push({
          fromTable: tblName,
          fromColumn: colName,
          toTableVar: refM[1],
          toColumn: refM[2],
          onDelete: (chain.match(/onDelete:\s*['"]([^'"]+)['"]/)?.[1] || 'NO ACTION').toUpperCase()
        });
      }
    }
    if (tbl.columns.length > 0) tables.push(tbl);
  }

  const relationships = pendingRels.map((r) => ({
    fromTable: r.fromTable,
    fromColumn: r.fromColumn,
    toTable: varToTable.get(r.toTableVar) || r.toTableVar,
    toColumn: r.toColumn,
    onDelete: r.onDelete
  }));

  return normalizeSchemaIR({ enums, tables, relationships }, { name, sourceType: 'drizzle' });
}

// --- DBML Parser ---
export function parseDBML(text, name = 'schema.dbml') {
  const cleaned = String(text || '').replace(/\/\/[^\n]*/g, '');
  const enums = [];
  const tables = [];
  const pendingRels = [];

  const enumRe = /Enum\s+([^\s{]+)\s*\{([\s\S]*?)\}/gi;
  let em;
  while ((em = enumRe.exec(cleaned)) !== null) {
    const values = em[2].split(/\r?\n/).map((l) => l.trim().split(/\s+/)[0]).filter(Boolean);
    enums.push({ name: em[1], values });
  }

  const tblRe = /Table\s+([^\s{]+)\s*\{([\s\S]*?)\}/gi;
  let tm;
  while ((tm = tblRe.exec(cleaned)) !== null) {
    const tblName = tm[1].replace(/['"]/g, '');
    const body = tm[2].replace(/Indexes\s*\{[\s\S]*?\}/gi, '');
    const tbl = { id: tblName, name: tblName, columns: [], indexes: [], rawSql: tm[0] };

    for (const rawLine of body.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line) continue;
      const cm = line.match(/^([^\s]+)\s+([^\s\[]+)(?:\s*\[([^\]]+)\])?/);
      if (!cm) continue;
      const colName = cm[1].replace(/['"]/g, '');
      const attrs = cm[3] || '';
      const defM = attrs.match(/default:\s*`([^`]+)`|default:\s*('[^']*'|[^\s,\]]+)/i);
      tbl.columns.push({
        name: colName,
        type: cm[2],
        pk: /\bpk\b|\bprimary key\b/i.test(attrs),
        unique: /\bunique\b/i.test(attrs),
        nullable: !/\bnot null\b|\bpk\b/i.test(attrs),
        defaultValue: defM ? defM[1] || defM[2] || '' : ''
      });
      const inlineRef = attrs.match(/ref:\s*(<>|[<>-])\s*([^\s.]+)\.([^\s,\]]+)/i);
      if (inlineRef) {
        const op = inlineRef[1];
        pendingRels.push({
          fromTable: tblName,
          fromColumn: colName,
          toTable: inlineRef[2],
          toColumn: inlineRef[3],
          cardinality: op === '-' ? '1:1' : op === '<>' ? 'N:M' : 'N:1'
        });
      }
    }
    if (tbl.columns.length > 0) tables.push(tbl);
  }

  const refRe = /Ref(?:\s+([^\s:]+))?\s*:\s*([^\s.]+)\.([^\s]+)\s*(<>|[<>-])\s*([^\s.]+)\.([^\s\[]+)(?:\s*\[([^\]]+)\])?/gi;
  let rm;
  while ((rm = refRe.exec(cleaned)) !== null) {
    const op = rm[4];
    pendingRels.push({
      name: rm[1] || '',
      fromTable: rm[2],
      fromColumn: rm[3],
      toTable: rm[5],
      toColumn: rm[6],
      cardinality: op === '-' ? '1:1' : op === '<>' ? 'N:M' : op === '<' ? '1:N' : 'N:1',
      onDelete: (rm[7]?.match(/delete:\s*(cascade|set null|restrict|no action)/i)?.[1] || 'NO ACTION').toUpperCase()
    });
  }

  return normalizeSchemaIR({ enums, tables, relationships: pendingRels }, { name, sourceType: 'dbml' });
}

// --- GraphQL SDL Parser ---
export function parseGraphQL(text, name = 'schema.graphql') {
  const cleaned = String(text || '').replace(/#[^\n]*/g, '');
  const enums = [];
  const tables = [];
  const pendingRels = [];
  const scalars = new Set(['ID', 'String', 'Int', 'Float', 'Boolean']);

  const enumRe = /enum\s+(\w+)\s*\{([\s\S]*?)\}/g;
  let em;
  while ((em = enumRe.exec(cleaned)) !== null) {
    const values = em[2].split(/\r?\n/).map((l) => l.trim().split(/\s+/)[0]).filter(Boolean);
    enums.push({ name: em[1], values });
  }

  const typeRe = /type\s+(\w+)\s*(?:implements\s+[\w\s,&]+)?\{([\s\S]*?)\}/g;
  let tm;
  while ((tm = typeRe.exec(cleaned)) !== null) {
    if (['Query', 'Mutation', 'Subscription'].includes(tm[1])) continue;
    const tName = tm[1];
    const tbl = { id: tName, name: tName, columns: [], indexes: [], rawSql: tm[0] };
    const fieldRe = /(\w+)(?:\([^)]*\))?\s*:\s*([\[\]\w!]+)/g;
    let fm;
    while ((fm = fieldRe.exec(tm[2])) !== null) {
      const fName = fm[1];
      const rawType = fm[2];
      const baseType = rawType.replace(/[\[\]!]/g, '');
      const nullable = !rawType.endsWith('!');
      if (!scalars.has(baseType) && !enums.some((e) => e.name === baseType)) {
        pendingRels.push({
          name: `rel_${tName}_${fName}`,
          fromTable: tName,
          fromColumn: fName,
          toTable: baseType,
          toColumn: 'id',
          cardinality: rawType.startsWith('[') ? '1:N' : 'N:1'
        });
      }
      tbl.columns.push({
        name: fName,
        type: rawType,
        pk: baseType === 'ID' || fName === 'id',
        nullable
      });
    }
    if (tbl.columns.length > 0) tables.push(tbl);
  }

  return normalizeSchemaIR({ enums, tables, relationships: pendingRels }, { name, sourceType: 'graphql' });
}

// --- CSV / TSV Inference ---
function inferJsType(values) {
  const nonNull = values.filter((v) => v !== null && v !== undefined && String(v).trim() !== '');
  if (nonNull.length === 0) return 'text';
  if (nonNull.every((v) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(v)))) return 'uuid';
  if (nonNull.every((v) => /^(true|false|0|1)$/i.test(String(v)))) return 'boolean';
  if (nonNull.every((v) => /^-?\d+$/.test(String(v)))) return 'integer';
  if (nonNull.every((v) => /^-?\d+(\.\d+)?$/.test(String(v)))) return 'decimal';
  if (nonNull.every((v) => !Number.isNaN(Date.parse(String(v))) && String(v).length >= 8)) return 'timestamptz';
  return 'text';
}

function parseDelimitedLine(line, delim) {
  const out = [];
  let cur = '';
  let inQ = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQ && line[i + 1] === '"') { cur += '"'; i++; }
      else inQ = !inQ;
    } else if (ch === delim && !inQ) {
      out.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out;
}

export function parseCSV(text, filename = 'data.csv') {
  const delim = filename.toLowerCase().endsWith('.tsv') ? '\t' : ',';
  const lines = String(text || '').split(/\r?\n/).filter((l) => l.trim() !== '');
  if (lines.length === 0) throw new Error('Empty CSV file.');

  const headers = parseDelimitedLine(lines[0], delim).map((h, i) => h.trim() || `col_${i + 1}`);
  const sampleRows = lines.slice(1, 101).map((line) => {
    const cells = parseDelimitedLine(line, delim);
    const obj = {};
    headers.forEach((h, i) => {
      const val = cells[i] !== undefined ? cells[i].trim() : null;
      obj[h] = val === '' ? null : val;
    });
    return obj;
  });

  const tblName = filename.replace(/\.(csv|tsv)$/i, '').replace(/[^a-zA-Z0-9_]/g, '_') || 'table';
  const columns = headers.map((h) => {
    const vals = sampleRows.map((r) => r[h]);
    return {
      name: h,
      type: inferJsType(vals),
      pk: /^id$/i.test(h),
      nullable: vals.some((v) => v === null)
    };
  });

  return normalizeSchemaIR(
    {
      tables: [{ id: tblName, name: tblName, columns, sampleRows, rowCountEstimate: lines.length - 1 }],
      relationships: []
    },
    { name: filename, sourceType: 'csv' }
  );
}

// --- JSON / NDJSON / Bridge Output ---
export function parseJSONOrBridge(text, filename = 'data.json') {
  const trimmed = String(text || '').trim();
  let parsed;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    // Try NDJSON
    const lines = trimmed.split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l));
    parsed = { [filename.replace(/\.(ndjson|jsonl|json)$/i, '') || 'records']: lines };
  }

  // Live DB Bridge JSON format check
  if (parsed && typeof parsed === 'object' && Array.isArray(parsed.tables)) {
    return normalizeSchemaIR(parsed, { name: filename, sourceType: parsed.sourceType || 'bridge' });
  }

  // Nested JSON collections -> tables
  const tables = [];
  const relationships = [];

  const processCollection = (tblName, arr, parentTbl = null) => {
    const rows = arr.filter((r) => r && typeof r === 'object' && !Array.isArray(r)).slice(0, 100);
    if (rows.length === 0) return;

    const keySet = new Set();
    for (const r of rows) Object.keys(r).forEach((k) => keySet.add(k));

    const sampleRows = [];
    const columns = [];
    const nestedCols = [];

    for (const k of keySet) {
      const vals = rows.map((r) => r[k]);
      const hasArrObjs = vals.some((v) => Array.isArray(v) && v.some((x) => x && typeof x === 'object'));
      if (hasArrObjs) {
        nestedCols.push(k);
        continue;
      }
      columns.push({
        name: k,
        type: vals.some((v) => v && typeof v === 'object') ? 'jsonb' : inferJsType(vals),
        pk: /^id$/i.test(k),
        nullable: vals.some((v) => v === null || v === undefined)
      });
    }

    for (const r of rows) {
      const flat = {};
      for (const c of columns) {
        const v = r[c.name];
        flat[c.name] = v && typeof v === 'object' ? JSON.stringify(v) : v ?? null;
      }
      sampleRows.push(flat);
    }

    tables.push({ id: tblName, name: tblName, columns, sampleRows, rowCountEstimate: arr.length });

    // Extract nested arrays as child tables
    for (const nk of nestedCols) {
      const childRows = [];
      for (const r of rows) {
        if (Array.isArray(r[nk])) {
          for (const item of r[nk]) {
            if (item && typeof item === 'object') {
              childRows.push({ [`${tblName}_id`]: r.id ?? null, ...item });
            }
          }
        }
      }
      if (childRows.length > 0) {
        processCollection(nk, childRows, tblName);
        if (columns.some((c) => c.name === 'id')) {
          relationships.push({
            fromTable: nk,
            fromColumn: `${tblName}_id`,
            toTable: tblName,
            toColumn: 'id',
            inferred: true
          });
        }
      }
    }
  };

  if (Array.isArray(parsed)) {
    const base = filename.replace(/\.json$/i, '').replace(/[^a-zA-Z0-9_]/g, '_') || 'items';
    processCollection(base, parsed);
  } else if (parsed && typeof parsed === 'object') {
    for (const [key, val] of Object.entries(parsed)) {
      if (Array.isArray(val)) processCollection(key, val);
    }
  }

  return normalizeSchemaIR({ tables, relationships }, { name: filename, sourceType: 'json' });
}
