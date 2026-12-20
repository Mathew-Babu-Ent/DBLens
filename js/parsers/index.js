import { normalizeSchemaIR } from '../state.js';
import { isSQLiteBinary, parseSQLiteBinary } from './sqliteBinary.js';
import { parseSQL } from './sqlParser.js';
import {
  LIVE_BRIDGE_QUERIES,
  parseCSV,
  parseDBML,
  parseDrizzle,
  parseGraphQL,
  parseJSONOrBridge,
  parsePrisma
} from './schemaParsers.js';

export { LIVE_BRIDGE_QUERIES };

export function detectTextFormat(text, filename = '') {
  const lowerName = String(filename || '').toLowerCase();
  const sample = String(text || '').slice(0, 4000);

  if (lowerName.endsWith('.prisma') || /\bmodel\s+\w+\s*\{[\s\S]*@(id|default|relation)\b/.test(sample)) {
    return 'prisma';
  }
  if (lowerName.endsWith('.dbml') || /\bTable\s+\w+\s*\{|\bRef\s*:/i.test(sample)) {
    return 'dbml';
  }
  if (lowerName.endsWith('.graphql') || lowerName.endsWith('.gql') || /\btype\s+\w+\s*\{[\s\S]*:\s*(ID|String|Int|Float|Boolean)/.test(sample)) {
    return 'graphql';
  }
  if (/\b(pgTable|mysqlTable|sqliteTable)\s*\(/.test(sample)) {
    return 'drizzle';
  }
  if (lowerName.endsWith('.tsv') || lowerName.endsWith('.csv')) {
    return 'csv';
  }
  if (lowerName.endsWith('.json') || lowerName.endsWith('.ndjson') || /^\s*[\[{]/.test(sample)) {
    return 'json';
  }
  return 'sql';
}

export function inferRelationships(schema) {
  const existingKeys = new Set(schema.relationships.map((r) => `${r.fromTable}.${r.fromColumn}->${r.toTable}.${r.toColumn}`));
  const tblByStem = new Map();

  for (const t of schema.tables) {
    const lower = t.name.toLowerCase();
    tblByStem.set(lower, t);
    if (lower.endsWith('ies')) tblByStem.set(lower.slice(0, -3) + 'y', t);
    else if (lower.endsWith('s')) tblByStem.set(lower.slice(0, -1), t);
  }

  const inferred = [];
  for (const ft of schema.tables) {
    for (const col of ft.columns) {
      if (col.pk || col.fk) continue;
      const m = col.name.toLowerCase().match(/^([a-z0-9_]+)_id$/);
      if (!m) continue;
      const stem = m[1];
      const target = tblByStem.get(stem) || tblByStem.get(stem + 's');
      if (!target || target.id === ft.id) continue;
      const targetPk = target.columns.find((c) => c.pk) || target.columns.find((c) => c.name.toLowerCase() === 'id');
      if (!targetPk) continue;
      const key = `${ft.id}.${col.name}->${target.id}.${targetPk.name}`;
      if (existingKeys.has(key)) continue;

      existingKeys.add(key);
      inferred.push({
        id: key,
        name: `inferred_${ft.name}_${col.name}`,
        fromTable: ft.id,
        fromColumn: col.name,
        toTable: target.id,
        toColumn: targetPk.name,
        cardinality: col.unique ? '1:1' : 'N:1',
        onDelete: 'NO ACTION',
        onUpdate: 'NO ACTION',
        inferred: true
      });
    }
  }

  if (inferred.length > 0) {
    schema.relationships.push(...inferred);
    return normalizeSchemaIR(schema, schema.meta);
  }
  return schema;
}

export function parseTextInput(text, { filename = 'pasted.sql', forceFormat = 'auto' } = {}) {
  const fmt = forceFormat === 'auto' ? detectTextFormat(text, filename) : forceFormat;
  let schema;
  switch (fmt) {
    case 'prisma':
      schema = parsePrisma(text, filename);
      break;
    case 'drizzle':
      schema = parseDrizzle(text, filename);
      break;
    case 'dbml':
      schema = parseDBML(text, filename);
      break;
    case 'graphql':
      schema = parseGraphQL(text, filename);
      break;
    case 'csv':
      schema = parseCSV(text, filename);
      break;
    case 'json':
    case 'bridge':
      schema = parseJSONOrBridge(text, filename);
      break;
    case 'sql':
    default:
      schema = parseSQL(text, { name: filename, sourceType: 'sql' });
      break;
  }
  return inferRelationships(schema);
}

export async function parseFiles(fileList) {
  const files = [...fileList];
  if (files.length === 0) throw new Error('No files provided.');

  // Single binary SQLite file
  if (files.length === 1) {
    const f = files[0];
    const buf = await f.arrayBuffer();
    if (isSQLiteBinary(buf) || /\.(sqlite|sqlite3|db)$/i.test(f.name)) {
      return inferRelationships(parseSQLiteBinary(buf, f.name));
    }
    const text = new TextDecoder('utf-8').decode(buf);
    return parseTextInput(text, { filename: f.name });
  }

  // Multi-file merge (e.g., multiple CSV/JSON/SQL files)
  const merged = { enums: [], views: [], tables: [], relationships: [] };
  const warnings = [];
  let sourceType = 'multi';

  for (const f of files) {
    try {
      const buf = await f.arrayBuffer();
      const partial = isSQLiteBinary(buf)
        ? parseSQLiteBinary(buf, f.name)
        : parseTextInput(new TextDecoder('utf-8').decode(buf), { filename: f.name });
      sourceType = partial.meta.sourceType;
      merged.enums.push(...partial.enums);
      merged.views.push(...partial.views);
      merged.tables.push(...partial.tables);
      merged.relationships.push(...partial.relationships);
      warnings.push(...(partial.meta.warnings || []));
    } catch (err) {
      warnings.push(`Skipped ${f.name}: ${err.message}`);
    }
  }

  const unified = normalizeSchemaIR(merged, {
    name: `${files.length} files merged`,
    sourceType,
    warnings
  });
  return inferRelationships(unified);
}
