import { normalizeSchemaIR } from '../state.js';

function stripIdent(name) {
  return String(name || '')
    .trim()
    .replace(/^["'`\[]+|["'`\]]+$/g, '')
    .split('.')
    .pop()
    .replace(/^["'`\[]+|["'`\]]+$/g, '');
}

function splitTopLevelCommas(block) {
  const parts = [];
  let buf = '';
  let depth = 0;
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < block.length; i++) {
    const ch = block[i];
    if (ch === "'" && !inDouble && block[i - 1] !== '\\') {
      if (inSingle && block[i + 1] === "'") {
        buf += "''";
        i++;
        continue;
      }
      inSingle = !inSingle;
    } else if (ch === '"' && !inSingle && block[i - 1] !== '\\') {
      inDouble = !inDouble;
    }
    if (!inSingle && !inDouble) {
      if (ch === '(') depth++;
      else if (ch === ')') depth = Math.max(0, depth - 1);
      else if (ch === ',' && depth === 0) {
        if (buf.trim()) parts.push(buf.trim());
        buf = '';
        continue;
      }
    }
    buf += ch;
  }
  if (buf.trim()) parts.push(buf.trim());
  return parts;
}

function parseSqlValue(raw) {
  const v = String(raw || '').trim();
  if (/^NULL$/i.test(v)) return null;
  if (/^TRUE$/i.test(v)) return true;
  if (/^FALSE$/i.test(v)) return false;
  if (/^-?\d+(\.\d+)?$/.test(v)) return Number(v);
  if (v.startsWith("'") && v.endsWith("'")) {
    return v.slice(1, -1).replace(/''/g, "'").replace(/\\'/g, "'");
  }
  return v.replace(/^"|"$/g, '');
}

function detectSqlDialect(sql, hint = '') {
  if (hint && hint !== 'sql') return hint;
  if (/\bENGINE\s*=\s*InnoDB\b|`[^`]+`|\bAUTO_INCREMENT\b/i.test(sql)) return 'mysql';
  if (/\bPRAGMA\b|\bAUTOINCREMENT\b/i.test(sql)) return 'sqlite';
  if (/\bGO\b|\bNVARCHAR\b|\bIDENTITY\s*\(/i.test(sql)) return 'sqlserver';
  if (/\bVARCHAR2\b|\bNUMBER\s*\(/i.test(sql)) return 'oracle';
  return 'postgresql';
}

export function parseSQL(sqlText, { name = 'schema.sql', sourceType = 'sql' } = {}) {
  const detectedDialect = detectSqlDialect(sqlText, sourceType);
  const warnings = [];

  // Remove comments while preserving strings
  const cleaned = String(sqlText || '')
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/--[^\n]*/g, '')
    .replace(/^\s*(?:SET|LOCK\s+TABLES|UNLOCK\s+TABLES|USE|GO|PRAGMA)\b[^\n;]*;?/gim, '');

  const enums = [];
  const tables = [];
  const views = [];
  const pendingRels = [];
  const pendingIndexes = [];
  const sampleRowsByTable = new Map();

  // 1. CREATE TYPE ... AS ENUM (...)
  const enumRe = /CREATE\s+TYPE\s+(?:IF\s+NOT\s+EXISTS\s+)?([^\s]+)\s+AS\s+ENUM\s*\(([\s\S]*?)\)/gi;
  let em;
  while ((em = enumRe.exec(cleaned)) !== null) {
    const eName = stripIdent(em[1]);
    const values = em[2]
      .split(',')
      .map((s) => s.trim().replace(/^'|'$/g, '').replace(/''/g, "'"))
      .filter(Boolean);
    if (eName && values.length > 0) enums.push({ name: eName, values });
  }

  // 2. CREATE TABLE ... (...)
  const tblRe = /CREATE\s+(?:TEMP(?:ORARY)?\s+)?TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?([^\s(]+)\s*\(/gi;
  let tm;
  while ((tm = tblRe.exec(cleaned)) !== null) {
    const rawTableFull = tm[1].trim();
    const partsSchema = rawTableFull.split('.');
    const schemaName = partsSchema.length > 1 ? stripIdent(partsSchema[0]) : 'public';
    const tblName = stripIdent(rawTableFull);

    const startIdx = tblRe.lastIndex;
    let depth = 1;
    let i = startIdx;
    let inSingle = false;
    while (i < cleaned.length && depth > 0) {
      const ch = cleaned[i];
      if (ch === "'" && cleaned[i - 1] !== '\\') inSingle = !inSingle;
      if (!inSingle) {
        if (ch === '(') depth++;
        else if (ch === ')') depth--;
      }
      i++;
    }
    const body = cleaned.slice(startIdx, i - 1);
    const semiIdx = cleaned.indexOf(';', i);
    const rawSql = cleaned.slice(tm.index, semiIdx > -1 ? semiIdx + 1 : i).trim();

    const tbl = {
      id: tblName,
      name: tblName,
      schema: schemaName,
      rawSql,
      comment: '',
      columns: [],
      indexes: [],
      sampleRows: []
    };

    const pkCols = new Set();
    const uqCols = new Set();

    for (const rawItem of splitTopLevelCommas(body)) {
      const item = rawItem.trim();
      if (!item) continue;

      const pkM = item.match(/^(?:CONSTRAINT\s+[^\s]+\s+)?PRIMARY\s+KEY\s*(?:CLUSTERED\s*)?\(([^)]+)\)/i);
      if (pkM) {
        pkM[1].split(',').forEach((c) => pkCols.add(stripIdent(c).split(/\s+/)[0].toLowerCase()));
        continue;
      }

      const fkM = item.match(
        /^(?:CONSTRAINT\s+([^\s]+)\s+)?FOREIGN\s+KEY\s*\(([^)]+)\)\s+REFERENCES\s+([^\s(]+)\s*\(([^)]+)\)(?:\s+ON\s+DELETE\s+(CASCADE|SET\s+NULL|RESTRICT|NO\s+ACTION))?(?:\s+ON\s+UPDATE\s+(CASCADE|SET\s+NULL|RESTRICT|NO\s+ACTION))?/i
      );
      if (fkM) {
        pendingRels.push({
          name: fkM[1] ? stripIdent(fkM[1]) : '',
          fromTable: tblName,
          fromColumn: stripIdent(fkM[2].split(',')[0]),
          toTable: stripIdent(fkM[3]),
          toColumn: stripIdent(fkM[4].split(',')[0]),
          onDelete: fkM[5] ? fkM[5].toUpperCase().replace(/\s+/g, ' ') : 'NO ACTION',
          onUpdate: fkM[6] ? fkM[6].toUpperCase().replace(/\s+/g, ' ') : 'NO ACTION'
        });
        continue;
      }

      const uqM = item.match(/^(?:CONSTRAINT\s+([^\s]+)\s+)?UNIQUE\s*(?:KEY|INDEX)?\s*(?:([^\s(]+)\s*)?\(([^)]+)\)/i);
      if (uqM) {
        const cols = uqM[3].split(',').map((c) => stripIdent(c)).filter(Boolean);
        if (cols.length === 1) uqCols.add(cols[0].toLowerCase());
        tbl.indexes.push({
          name: uqM[1] || uqM[2] ? stripIdent(uqM[1] || uqM[2]) : `uq_${tblName}_${cols.join('_')}`,
          columns: cols,
          unique: true
        });
        continue;
      }

      const keyM = item.match(/^(?:KEY|INDEX)\s+([^\s(]+)?\s*\(([^)]+)\)/i);
      if (keyM) {
        const cols = keyM[2].split(',').map((c) => stripIdent(c).split(/\s+/)[0]).filter(Boolean);
        tbl.indexes.push({
          name: keyM[1] ? stripIdent(keyM[1]) : `idx_${tblName}_${cols.join('_')}`,
          columns: cols,
          unique: false
        });
        continue;
      }

      if (/^(?:CHECK|CONSTRAINT)\b/i.test(item)) continue;

      // Column definition
      const colM = item.match(/^("[^"]+"|`[^`]+`|\[[^\]]+\]|[^\s]+)\s+([^\s,]+(?:\s*\([^)]+\))?(?:\s+precision|\s+with(?:out)?\s+time\s+zone|\s+varying)?)\s*(.*)$/i);
      if (!colM) continue;

      const colName = stripIdent(colM[1]);
      const colType = colM[2].trim();
      const rest = colM[3] || '';

      const isPk = /\bPRIMARY\s+KEY\b/i.test(rest);
      const isNotNull = /\bNOT\s+NULL\b/i.test(rest) || isPk;
      const isUnique = /\bUNIQUE\b/i.test(rest);
      const defM = rest.match(/\bDEFAULT\s+('(?:''|[^'])*'|[^\s,]+)/i);
      const comM = rest.match(/\bCOMMENT\s+'((?:''|[^'])*)'/i);

      tbl.columns.push({
        name: colName,
        type: colType,
        pk: isPk,
        fk: false,
        nullable: !isNotNull,
        unique: isUnique,
        defaultValue: defM ? defM[1] : '',
        comment: comM ? comM[1].replace(/''/g, "'") : ''
      });

      const refM = rest.match(
        /\bREFERENCES\s+([^\s(]+)\s*\(([^)]+)\)(?:\s+ON\s+DELETE\s+(CASCADE|SET\s+NULL|RESTRICT|NO\s+ACTION))?/i
      );
      if (refM) {
        pendingRels.push({
          name: `fk_${tblName}_${colName}`,
          fromTable: tblName,
          fromColumn: colName,
          toTable: stripIdent(refM[1]),
          toColumn: stripIdent(refM[2]),
          onDelete: refM[3] ? refM[3].toUpperCase().replace(/\s+/g, ' ') : 'NO ACTION',
          onUpdate: 'NO ACTION'
        });
      }
    }

    for (const c of tbl.columns) {
      if (pkCols.has(c.name.toLowerCase())) {
        c.pk = true;
        c.nullable = false;
      }
      if (uqCols.has(c.name.toLowerCase())) c.unique = true;
    }

    if (tbl.columns.length > 0) tables.push(tbl);
  }

  // 3. ALTER TABLE ... ADD CONSTRAINT ...
  const alterFkRe =
    /ALTER\s+TABLE\s+(?:ONLY\s+)?([^\s]+)\s+ADD\s+(?:CONSTRAINT\s+([^\s]+)\s+)?FOREIGN\s+KEY\s*\(([^)]+)\)\s+REFERENCES\s+([^\s(]+)\s*\(([^)]+)\)(?:\s+ON\s+DELETE\s+(CASCADE|SET\s+NULL|RESTRICT|NO\s+ACTION))?(?:\s+ON\s+UPDATE\s+(CASCADE|SET\s+NULL|RESTRICT|NO\s+ACTION))?/gi;
  let am;
  while ((am = alterFkRe.exec(cleaned)) !== null) {
    pendingRels.push({
      name: am[2] ? stripIdent(am[2]) : '',
      fromTable: stripIdent(am[1]),
      fromColumn: stripIdent(am[3].split(',')[0]),
      toTable: stripIdent(am[4]),
      toColumn: stripIdent(am[5].split(',')[0]),
      onDelete: am[6] ? am[6].toUpperCase().replace(/\s+/g, ' ') : 'NO ACTION',
      onUpdate: am[7] ? am[7].toUpperCase().replace(/\s+/g, ' ') : 'NO ACTION'
    });
  }

  // 4. CREATE [UNIQUE] INDEX
  const idxRe = /CREATE\s+(UNIQUE\s+)?INDEX\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:CONCURRENTLY\s+)?([^\s]+)\s+ON\s+(?:ONLY\s+)?([^\s(]+)\s*(?:USING\s+\w+\s*)?\(([^)]+)\)/gi;
  let im;
  while ((im = idxRe.exec(cleaned)) !== null) {
    pendingIndexes.push({
      unique: Boolean(im[1]),
      name: stripIdent(im[2]),
      table: stripIdent(im[3]),
      columns: im[4].split(',').map((c) => stripIdent(c.trim().split(/\s+/)[0])).filter(Boolean)
    });
  }

  // 5. CREATE VIEW
  const viewRe = /CREATE\s+(?:OR\s+REPLACE\s+)?VIEW\s+([^\s(]+)\s+AS\s+([\s\S]*?);/gi;
  let vm;
  while ((vm = viewRe.exec(cleaned)) !== null) {
    views.push({
      name: stripIdent(vm[1]),
      sql: vm[0].trim()
    });
  }

  // 6. COMMENT ON TABLE / COLUMN
  const comTblRe = /COMMENT\s+ON\s+TABLE\s+([^\s]+)\s+IS\s+'((?:''|[^'])*)'/gi;
  let ctm;
  const tblMap = new Map(tables.map((t) => [t.name.toLowerCase(), t]));
  while ((ctm = comTblRe.exec(cleaned)) !== null) {
    const t = tblMap.get(stripIdent(ctm[1]).toLowerCase());
    if (t) t.comment = ctm[2].replace(/''/g, "'");
  }

  // Attach pending indexes
  for (const ix of pendingIndexes) {
    const t = tblMap.get(ix.table.toLowerCase());
    if (t && !t.indexes.some((e) => e.name === ix.name)) {
      t.indexes.push({ name: ix.name, columns: ix.columns, unique: ix.unique });
    }
  }

  // 7. Extract up to 100 sample rows per table from INSERT INTO statements
  const insRe = /INSERT\s+(?:IGNORE\s+)?INTO\s+([^\s(]+)\s*(?:\(([^)]+)\))?\s*VALUES\s*([\s\S]*?);/gi;
  let ism;
  while ((ism = insRe.exec(cleaned)) !== null) {
    const tName = stripIdent(ism[1]).toLowerCase();
    const tbl = tblMap.get(tName);
    if (!tbl) continue;
    const rows = sampleRowsByTable.get(tName) || [];
    if (rows.length >= 100) continue;

    const colNames = ism[2]
      ? ism[2].split(',').map((c) => stripIdent(c)).filter(Boolean)
      : tbl.columns.map((c) => c.name);

    const tuplesBlock = ism[3];
    let pos = 0;
    while (pos < tuplesBlock.length && rows.length < 100) {
      const open = tuplesBlock.indexOf('(', pos);
      if (open === -1) break;
      let d = 1;
      let j = open + 1;
      let inS = false;
      while (j < tuplesBlock.length && d > 0) {
        const ch = tuplesBlock[j];
        if (ch === "'" && tuplesBlock[j - 1] !== '\\') {
          if (inS && tuplesBlock[j + 1] === "'") {
            j += 2;
            continue;
          }
          inS = !inS;
        }
        if (!inS) {
          if (ch === '(') d++;
          else if (ch === ')') d--;
        }
        j++;
      }
      const tupleText = tuplesBlock.slice(open + 1, j - 1);
      const vals = splitTopLevelCommas(tupleText).map(parseSqlValue);
      const row = {};
      colNames.forEach((cn, idx) => {
        row[cn] = idx < vals.length ? vals[idx] : null;
      });
      rows.push(row);
      pos = j;
    }
    sampleRowsByTable.set(tName, rows);
  }

  for (const t of tables) {
    const rows = sampleRowsByTable.get(t.name.toLowerCase());
    if (rows && rows.length > 0) {
      t.sampleRows = rows;
      t.rowCountEstimate = rows.length;
    }
  }

  return normalizeSchemaIR(
    { enums, views, tables, relationships: pendingRels },
    { name, sourceType: detectedDialect, warnings }
  );
}
