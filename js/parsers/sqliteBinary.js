import { parseSQL } from './sqlParser.js';

const SQLITE_MAGIC = 'SQLite format 3\0';
const textDecoder = new TextDecoder('utf-8', { fatal: false });

export function isSQLiteBinary(buffer) {
  if (!buffer || buffer.byteLength < 100) return false;
  const bytes = new Uint8Array(buffer, 0, 16);
  let header = '';
  for (let i = 0; i < 16; i++) header += String.fromCharCode(bytes[i]);
  return header === SQLITE_MAGIC;
}

function readVarint(bytes, offset) {
  let value = 0;
  let i = 0;
  while (i < 8 && offset + i < bytes.length) {
    const b = bytes[offset + i];
    value = value * 128 + (b & 0x7f);
    i++;
    if ((b & 0x80) === 0) return { value, next: offset + i };
  }
  if (i === 8 && offset + i < bytes.length) {
    value = value * 256 + bytes[offset + i];
    return { value, next: offset + 9 };
  }
  return { value, next: offset + i };
}

function readBigIntSigned(view, offset, byteLen) {
  let val = 0n;
  for (let i = 0; i < byteLen; i++) {
    val = (val << 8n) | BigInt(view.getUint8(offset + i));
  }
  const bits = BigInt(byteLen * 8);
  const signBit = 1n << (bits - 1n);
  if (val >= signBit) val -= 1n << bits;
  const num = Number(val);
  return Number.isSafeInteger(num) ? num : val.toString();
}

function parseRecord(bytes, view, offset, endOffset) {
  const hdr = readVarint(bytes, offset);
  const hdrEnd = Math.min(offset + hdr.value, endOffset);
  let p = hdr.next;
  const serialTypes = [];
  while (p < hdrEnd) {
    const st = readVarint(bytes, p);
    serialTypes.push(st.value);
    p = st.next;
  }

  let dataPtr = hdrEnd;
  const values = [];
  for (const st of serialTypes) {
    if (st === 0) {
      values.push(null);
    } else if (st === 1) {
      values.push(dataPtr + 1 <= endOffset ? view.getInt8(dataPtr) : null);
      dataPtr += 1;
    } else if (st === 2) {
      values.push(dataPtr + 2 <= endOffset ? view.getInt16(dataPtr, false) : null);
      dataPtr += 2;
    } else if (st === 3) {
      values.push(dataPtr + 3 <= endOffset ? readBigIntSigned(view, dataPtr, 3) : null);
      dataPtr += 3;
    } else if (st === 4) {
      values.push(dataPtr + 4 <= endOffset ? view.getInt32(dataPtr, false) : null);
      dataPtr += 4;
    } else if (st === 5) {
      values.push(dataPtr + 6 <= endOffset ? readBigIntSigned(view, dataPtr, 6) : null);
      dataPtr += 6;
    } else if (st === 6) {
      values.push(dataPtr + 8 <= endOffset ? readBigIntSigned(view, dataPtr, 8) : null);
      dataPtr += 8;
    } else if (st === 7) {
      values.push(dataPtr + 8 <= endOffset ? view.getFloat64(dataPtr, false) : null);
      dataPtr += 8;
    } else if (st === 8) {
      values.push(0);
    } else if (st === 9) {
      values.push(1);
    } else if (st >= 12 && st % 2 === 0) {
      const len = (st - 12) / 2;
      values.push(`<BLOB ${len}B>`);
      dataPtr += len;
    } else if (st >= 13 && st % 2 === 1) {
      const len = (st - 13) / 2;
      const safeEnd = Math.min(dataPtr + len, endOffset);
      values.push(textDecoder.decode(bytes.subarray(dataPtr, safeEnd)));
      dataPtr += len;
    } else {
      values.push(null);
    }
  }
  return values;
}

function collectTableLeafRecords(bytes, view, pageSize, pageNum, usableSize, maxRows, outRows, visited) {
  if (outRows.length >= maxRows || pageNum < 1 || visited.has(pageNum)) return;
  const pageOffset = (pageNum - 1) * pageSize;
  if (pageOffset >= bytes.length || pageOffset + 12 > bytes.length) return;
  visited.add(pageNum);

  const hdrOffset = pageNum === 1 ? 100 : pageOffset;
  const pageType = bytes[hdrOffset];
  const cellCount = view.getUint16(hdrOffset + 3, false);

  if (pageType === 0x05) {
    // Interior table B-tree page
    const ptrArrayStart = hdrOffset + 12;
    for (let i = 0; i < cellCount && outRows.length < maxRows; i++) {
      const cellPtr = view.getUint16(ptrArrayStart + i * 2, false);
      const cellAbs = pageOffset + cellPtr;
      if (cellAbs + 4 <= bytes.length) {
        const childPage = view.getUint32(cellAbs, false);
        collectTableLeafRecords(bytes, view, pageSize, childPage, usableSize, maxRows, outRows, visited);
      }
    }
    const rightChild = view.getUint32(hdrOffset + 8, false);
    if (outRows.length < maxRows) {
      collectTableLeafRecords(bytes, view, pageSize, rightChild, usableSize, maxRows, outRows, visited);
    }
    return;
  }

  if (pageType === 0x0d) {
    // Leaf table B-tree page
    const ptrArrayStart = hdrOffset + 8;
    const maxLocal = usableSize - 35;
    for (let i = 0; i < cellCount && outRows.length < maxRows; i++) {
      const cellPtr = view.getUint16(ptrArrayStart + i * 2, false);
      const cellAbs = pageOffset + cellPtr;
      if (cellAbs >= bytes.length) continue;

      const payloadLenInfo = readVarint(bytes, cellAbs);
      const rowidInfo = readVarint(bytes, payloadLenInfo.next);
      const payloadStart = rowidInfo.next;
      const payloadLen = payloadLenInfo.value;

      // Skip overflow cells gracefully, or read local prefix
      const localLen = payloadLen <= maxLocal ? payloadLen : Math.min(maxLocal, bytes.length - payloadStart);
      if (payloadStart + localLen > bytes.length || localLen <= 0) continue;

      try {
        const values = parseRecord(bytes, view, payloadStart, payloadStart + localLen);
        outRows.push({ rowid: rowidInfo.value, values });
      } catch {
        // Gracefully skip malformed/overflowed cell
      }
    }
  }
}

export function parseSQLiteBinary(buffer, filename = 'database.sqlite') {
  const warnings = [];
  if (!isSQLiteBinary(buffer)) {
    throw new Error('File is not a valid SQLite 3 database (missing magic header).');
  }

  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);

  const rawPageSize = view.getUint16(16, false);
  const pageSize = rawPageSize === 1 ? 65536 : rawPageSize;
  const reserved = bytes[20] || 0;
  const usableSize = pageSize - reserved;

  // Traverse sqlite_master starting at Page 1
  const masterRows = [];
  collectTableLeafRecords(bytes, view, pageSize, 1, usableSize, 500, masterRows, new Set());

  const ddlParts = [];
  const tableRootPages = new Map();

  for (const r of masterRows) {
    const [type, name, tblName, rootPage, sql] = r.values;
    if (typeof name === 'string' && name.startsWith('sqlite_')) continue;
    if (typeof sql === 'string' && sql.trim()) {
      ddlParts.push(sql.trim().replace(/;?\s*$/, ';'));
    }
    if (type === 'table' && typeof tblName === 'string' && Number(rootPage) > 0) {
      tableRootPages.set(tblName.toLowerCase(), Number(rootPage));
    }
  }

  if (ddlParts.length === 0) {
    warnings.push('No schema definitions found in sqlite_master (database may be empty or encrypted).');
  }

  const parsed = parseSQL(ddlParts.join('\n\n'), { name: filename, sourceType: 'sqlite' });
  parsed.meta.warnings.push(...warnings);

  // Sample up to 50 rows per table from its B-tree root page
  for (const tbl of parsed.tables) {
    const rootPage = tableRootPages.get(tbl.name.toLowerCase());
    if (!rootPage) continue;
    const rawSample = [];
    collectTableLeafRecords(bytes, view, pageSize, rootPage, usableSize, 50, rawSample, new Set());
    if (rawSample.length > 0) {
      tbl.sampleRows = rawSample.map((rec) => {
        const obj = {};
        tbl.columns.forEach((col, idx) => {
          let val = rec.values[idx];
          if (col.pk && (val === null || val === undefined) && /int/i.test(col.type)) {
            val = rec.rowid;
          }
          obj[col.name] = val;
        });
        return obj;
      });
      tbl.rowCountEstimate = rawSample.length;
    }
  }

  parsed.meta.stats.sampleRowsTotal = parsed.tables.reduce((sum, t) => sum + t.sampleRows.length, 0);
  return parsed;
}
