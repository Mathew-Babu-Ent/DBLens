export const STORAGE_KEY = 'dblens-state-v1';
export const THEME_KEY = 'dblens-theme';
export const MAX_RECENT = 8;

export const DOMAIN_PALETTE = [
  '#6366f1', // Indigo
  '#3b82f6', // Blue
  '#10b981', // Emerald
  '#f59e0b', // Amber
  '#ec4899', // Pink
  '#06b6d4', // Cyan
  '#8b5cf6', // Violet
  '#f97316', // Orange
  '#14b8a6', // Teal
  '#64748b'  // Slate
];

export function hashColor(str) {
  let h = 0;
  const s = String(str || 'core');
  for (let i = 0; i < s.length; i++) {
    h = (h * 31 + s.charCodeAt(i)) >>> 0;
  }
  return DOMAIN_PALETTE[h % DOMAIN_PALETTE.length];
}

export function normalizeTypeName(raw) {
  const t = String(raw || 'text').toLowerCase().trim();
  if (!t) return 'text';
  if (/^uuid\b/.test(t)) return 'uuid';
  if (/(bigserial|serial8)/.test(t)) return 'bigint';
  if (/(serial|int4|int8|bigint|smallint|tinyint|mediumint|\bint\b|\binteger\b)/.test(t)) return 'integer';
  if (/(decimal|numeric|float|double|real|money|number)/.test(t)) return 'numeric';
  if (/(bool|bit\b)/.test(t)) return 'boolean';
  if (/(timestamp|datetime|date|time\b)/.test(t)) return 'datetime';
  if (/(jsonb|json)/.test(t)) return 'json';
  if (/(bytea|blob|binary|varbinary)/.test(t)) return 'binary';
  if (/(varchar|nvarchar|char|text|clob|string|citext)/.test(t)) return 'text';
  return t.replace(/\(.*$/, '').trim() || 'text';
}

export function inferDomain(tableName, explicitDomain = '') {
  if (explicitDomain && explicitDomain !== 'core') return explicitDomain;
  const n = String(tableName || '').toLowerCase();
  const prefixMatch = n.match(/^([a-z]{2,12})_/);
  if (prefixMatch && !['tbl', 'tmp', 'ref', 'dim', 'fct'].includes(prefixMatch[1])) {
    return prefixMatch[1];
  }
  if (/user|auth|role|perm|member|session|token|account|identity|login/.test(n)) return 'auth';
  if (/bill|pay|invoice|sub|plan|charge|refund|price|wallet|ledger/.test(n)) return 'billing';
  if (/order|cart|checkout|ship|deliver|item|fulfill/.test(n)) return 'orders';
  if (/prod|catalog|categ|invent|stock|sku|media|asset|track|album|artist|genre|playlist/.test(n)) return 'catalog';
  if (/post|comment|like|follow|feed|notif|message|chat|thread|react/.test(n)) return 'social';
  if (/audit|log|event|metric|analytic|track|webhook|job|queue/.test(n)) return 'system';
  return 'core';
}

export function normalizeSchemaIR(raw, metaOverrides = {}) {
  if (!raw || typeof raw !== 'object') return null;

  const enums = Array.isArray(raw.enums)
    ? raw.enums
        .filter((e) => e && e.name)
        .map((e) => ({
          name: String(e.name).trim(),
          values: Array.isArray(e.values) ? e.values.map((v) => String(v).trim()).filter(Boolean) : []
        }))
    : [];

  const tables = Array.isArray(raw.tables)
    ? raw.tables
        .filter((t) => t && (t.name || t.id))
        .map((t, idx) => {
          const name = String(t.name || t.id).trim();
          const id = String(t.id || name).trim();
          const columns = Array.isArray(t.columns)
            ? t.columns
                .filter((c) => c && c.name)
                .map((c) => {
                  const type = String(c.type || 'text').trim() || 'text';
                  return {
                    name: String(c.name).trim(),
                    type,
                    normalizedType: normalizeTypeName(c.normalizedType || type),
                    pk: Boolean(c.pk),
                    fk: Boolean(c.fk),
                    nullable: c.pk ? false : c.nullable !== false,
                    unique: Boolean(c.unique),
                    defaultValue: c.defaultValue != null ? String(c.defaultValue) : '',
                    comment: c.comment != null ? String(c.comment) : ''
                  };
                })
            : [];

          const colSet = new Set(columns.map((c) => c.name.toLowerCase()));
          const indexes = Array.isArray(t.indexes)
            ? t.indexes
                .filter((i) => i && Array.isArray(i.columns) && i.columns.length > 0)
                .map((i) => ({
                  name: String(i.name || `idx_${name}_${i.columns.join('_')}`),
                  columns: i.columns.map((cn) => String(cn).trim()).filter((cn) => colSet.has(cn.toLowerCase())),
                  unique: Boolean(i.unique)
                }))
                .filter((i) => i.columns.length > 0)
            : [];

          const sampleRows = Array.isArray(t.sampleRows)
            ? t.sampleRows.slice(0, 100).filter((r) => r && typeof r === 'object')
            : [];

          return {
            id,
            name,
            schema: String(t.schema || 'public'),
            domain: inferDomain(name, t.domain),
            comment: t.comment != null ? String(t.comment) : '',
            x: Number.isFinite(Number(t.x)) ? Math.round(Number(t.x)) : (idx % 4) * 320,
            y: Number.isFinite(Number(t.y)) ? Math.round(Number(t.y)) : Math.floor(idx / 4) * 260,
            collapsed: Boolean(t.collapsed),
            rowCountEstimate: Number.isFinite(Number(t.rowCountEstimate)) ? Number(t.rowCountEstimate) : sampleRows.length,
            rawSql: t.rawSql != null ? String(t.rawSql) : '',
            columns,
            indexes,
            sampleRows
          };
        })
    : [];

  const tblMap = new Map(tables.map((t) => [t.id.toLowerCase(), t]));
  const colFind = (t, cname) => t?.columns.find((c) => c.name.toLowerCase() === String(cname || '').toLowerCase());

  const relSeen = new Set();
  const relationships = [];
  for (const r of Array.isArray(raw.relationships) ? raw.relationships : []) {
    if (!r) continue;
    const ft = tblMap.get(String(r.fromTable || '').toLowerCase());
    const tt = tblMap.get(String(r.toTable || '').toLowerCase());
    const fc = colFind(ft, r.fromColumn);
    const tc = colFind(tt, r.toColumn);
    if (!ft || !tt || !fc || !tc) continue;
    if (ft.id === tt.id && fc.name === tc.name) continue;
    const id = `${ft.id}.${fc.name}->${tt.id}.${tc.name}`;
    if (relSeen.has(id)) continue;
    relSeen.add(id);

    fc.fk = true;
    relationships.push({
      id,
      name: String(r.name || `fk_${ft.name}_${fc.name}`),
      fromTable: ft.id,
      fromColumn: fc.name,
      toTable: tt.id,
      toColumn: tc.name,
      cardinality: ['1:1', '1:N', 'N:1', 'N:M'].includes(r.cardinality) ? r.cardinality : fc.unique ? '1:1' : 'N:1',
      onDelete: String(r.onDelete || 'NO ACTION').toUpperCase(),
      onUpdate: String(r.onUpdate || 'NO ACTION').toUpperCase(),
      inferred: Boolean(r.inferred)
    });
  }

  const tblNames = new Set(tables.map((t) => t.name.toLowerCase()));
  const views = Array.isArray(raw.views)
    ? raw.views
        .filter((v) => v && v.name)
        .map((v) => {
          const sql = String(v.sql || '');
          const refs = new Set(Array.isArray(v.referencedTables) ? v.referencedTables : []);
          if (sql) {
            const refRe = /\b(?:FROM|JOIN)\s+["'`\[]?([a-zA-Z_][a-zA-Z0-9_]*)["'`\]]?/gi;
            let m;
            while ((m = refRe.exec(sql)) !== null) {
              const cand = m[1].toLowerCase();
              if (tblNames.has(cand)) refs.add(tables.find((t) => t.name.toLowerCase() === cand).id);
            }
          }
          return {
            name: String(v.name).trim(),
            sql,
            referencedTables: [...refs]
          };
        })
    : [];

  const sampleRowsTotal = tables.reduce((s, t) => s + t.sampleRows.length, 0);
  const meta = {
    name: String(metaOverrides.name || raw.meta?.name || 'Untitled Database').slice(0, 80),
    sourceType: String(metaOverrides.sourceType || raw.meta?.sourceType || 'sql'),
    parsedAt: metaOverrides.parsedAt || raw.meta?.parsedAt || new Date().toISOString(),
    warnings: Array.isArray(metaOverrides.warnings || raw.meta?.warnings) ? [...(metaOverrides.warnings || raw.meta?.warnings)] : [],
    stats: {
      tables: tables.length,
      columns: tables.reduce((s, t) => s + t.columns.length, 0),
      relationships: relationships.length,
      views: views.length,
      enums: enums.length,
      sampleRowsTotal
    }
  };

  return { meta, enums, views, tables, relationships };
}

export function stripSampleRows(schema) {
  const clone = JSON.parse(JSON.stringify(schema));
  for (const t of clone.tables) {
    t.sampleRows = [];
  }
  clone.meta.stats.sampleRowsTotal = 0;
  return clone;
}

export function createStore() {
  const listeners = new Set();

  const state = {
    schema: null,
    recent: [], // lightweight metadata + schema without large sampleRows if needed
    selectedTableId: null,
    selectedViewName: null,
    selectedRelId: null,
    inspectorTab: 'schema', // 'schema' | 'lineage' | 'data' | 'ddl'
    blastRadius: { active: false, hops: 2 }, // hops: 1 | 2 | 999
    diffMode: { active: false, baseSchema: null, targetSchema: null, filter: 'all' },
    options: {
      layout: 'layered', // 'layered' | 'grid'
      routing: 'bezier', // 'bezier' | 'orthogonal'
      showInferred: true,
      showDomains: true,
      keysOnly: false,
      showMinimap: true
    }
  };

  function emit(reason = 'update') {
    for (const fn of listeners) fn(reason, state);
  }

  function loadRecent() {
    try {
      const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
      if (raw && Array.isArray(raw.recent)) {
        state.recent = raw.recent.slice(0, MAX_RECENT);
      }
      if (raw && raw.options) {
        Object.assign(state.options, raw.options);
      }
    } catch {
      state.recent = [];
    }
  }

  function persist() {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          recent: state.recent.slice(0, MAX_RECENT),
          options: state.options
        })
      );
    } catch {
      // If quota exceeded, persist options only
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify({ recent: [], options: state.options }));
      } catch {}
    }
  }

  function loadSchema(rawSchema, { saveToRecent = true, autoKeysOnly = true } = {}) {
    const normalized = normalizeSchemaIR(rawSchema);
    if (!normalized) return null;
    state.schema = normalized;
    state.selectedTableId = null;
    state.selectedViewName = null;
    state.selectedRelId = null;
    state.blastRadius.active = false;
    state.diffMode.active = false;

    if (autoKeysOnly && normalized.tables.length > 25) {
      state.options.keysOnly = true;
    }

    if (saveToRecent) {
      const lite = stripSampleRows(normalized);
      state.recent = [
        lite,
        ...state.recent.filter((r) => !(r.meta?.name === lite.meta.name && r.meta?.sourceType === lite.meta.sourceType))
      ].slice(0, MAX_RECENT);
      persist();
    }
    emit('schema-loaded');
    return normalized;
  }

  loadRecent();

  return {
    get state() {
      return state;
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    emit,
    persist,
    loadSchema,
    selectTable(id, tab = null) {
      state.selectedTableId = id;
      state.selectedViewName = null;
      state.selectedRelId = null;
      if (tab) state.inspectorTab = tab;
      emit('selection');
    },
    selectView(name) {
      state.selectedViewName = name;
      state.selectedTableId = null;
      state.selectedRelId = null;
      state.inspectorTab = 'ddl';
      emit('selection');
    },
    selectRel(id) {
      state.selectedRelId = id;
      state.selectedTableId = null;
      state.selectedViewName = null;
      emit('selection');
    },
    clearSelection() {
      state.selectedTableId = null;
      state.selectedViewName = null;
      state.selectedRelId = null;
      state.blastRadius.active = false;
      emit('selection');
    },
    toggleBlastRadius(force = null) {
      if (!state.selectedTableId) {
        state.blastRadius.active = false;
      } else {
        state.blastRadius.active = force === null ? !state.blastRadius.active : Boolean(force);
      }
      emit('blast');
    },
    setBlastHops(hops) {
      state.blastRadius.hops = hops;
      emit('blast');
    },
    setOption(key, val) {
      state.options[key] = val;
      persist();
      emit('options');
    },
    enterDiff(targetSchema) {
      const normalizedTarget = normalizeSchemaIR(targetSchema);
      if (!state.schema || !normalizedTarget) return false;
      state.diffMode = {
        active: true,
        baseSchema: state.schema,
        targetSchema: normalizedTarget,
        filter: 'all'
      };
      state.blastRadius.active = false;
      emit('diff');
      return true;
    },
    exitDiff() {
      state.diffMode.active = false;
      emit('diff');
    }
  };
}
