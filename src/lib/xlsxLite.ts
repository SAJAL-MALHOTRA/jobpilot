/**
 * Lightweight, zero-dependency OOXML (.xlsx) reader & writer for browser environments.
 * Uses native DecompressionStream('deflate-raw') + DOMParser for reading Excel/openpyxl workbooks,
 * and standard STORE-mode ZIP + inlineStr OOXML XML for writing Excel-compatible .xlsx files.
 */

export interface XlsxSheetData {
  name: string;
  rows: string[][];
}

export interface XlsxWorkbookData {
  sheets: XlsxSheetData[];
}

// ---------------------------------------------------------------------------
// CRC-32 table for valid ZIP central directory / local file headers
// ---------------------------------------------------------------------------
const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    c = CRC32_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

// ---------------------------------------------------------------------------
// Minimal ZIP Reader (STORE method 0 + DEFLATE-RAW method 8)
// ---------------------------------------------------------------------------
async function inflateRaw(compressed: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('This browser does not support DecompressionStream for .xlsx files. Export as CSV instead.');
  }
  const stream = new DecompressionStream('deflate-raw');
  const writer = stream.writable.getWriter();
  const copy = new Uint8Array(compressed.byteLength);
  copy.set(compressed);
  void writer.write(copy).then(() => writer.close());

  const reader = stream.readable.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      total += value.byteLength;
    }
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

async function unzipEntries(buffer: ArrayBuffer): Promise<Map<string, Uint8Array>> {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);

  // Locate End of Central Directory (EOCD) signature 0x06054b50 from end of file
  let eocdOffset = -1;
  const minOffset = Math.max(0, bytes.length - 65557);
  for (let i = bytes.length - 22; i >= minOffset; i -= 1) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error('File is not a valid .xlsx (ZIP) archive.');
  }

  const totalEntries = view.getUint16(eocdOffset + 10, true);
  const cdOffset = view.getUint32(eocdOffset + 16, true);
  const decoder = new TextDecoder('utf-8');
  const entries = new Map<string, Uint8Array>();

  let pos = cdOffset;
  for (let i = 0; i < totalEntries; i += 1) {
    if (pos + 46 > bytes.length || view.getUint32(pos, true) !== 0x02014b50) {
      break;
    }
    const method = view.getUint16(pos + 10, true);
    const compressedSize = view.getUint32(pos + 20, true);
    const fileNameLen = view.getUint16(pos + 28, true);
    const extraLen = view.getUint16(pos + 30, true);
    const commentLen = view.getUint16(pos + 32, true);
    const localHeaderOffset = view.getUint32(pos + 42, true);

    const fileName = decoder.decode(bytes.subarray(pos + 46, pos + 46 + fileNameLen));
    pos += 46 + fileNameLen + extraLen + commentLen;

    if (fileName.endsWith('/')) continue;
    if (localHeaderOffset + 30 > bytes.length || view.getUint32(localHeaderOffset, true) !== 0x04034b50) {
      continue;
    }

    const localNameLen = view.getUint16(localHeaderOffset + 26, true);
    const localExtraLen = view.getUint16(localHeaderOffset + 28, true);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const rawSlice = bytes.subarray(dataStart, dataStart + compressedSize);

    if (method === 0) {
      entries.set(fileName, rawSlice);
    } else if (method === 8) {
      entries.set(fileName, await inflateRaw(rawSlice));
    }
  }

  return entries;
}

function columnLettersToIndex(ref: string): number {
  const letters = ref.replace(/[^A-Z]/gi, '').toUpperCase();
  let col = 0;
  for (let i = 0; i < letters.length; i += 1) {
    col = col * 26 + (letters.charCodeAt(i) - 64);
  }
  return Math.max(0, col - 1);
}

function parseXml(xmlText: string): Document {
  const doc = new DOMParser().parseFromString(xmlText, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length > 0) {
    throw new Error('Malformed XML inside .xlsx workbook.');
  }
  return doc;
}

function getElementsByLocalName(root: Document | Element, localName: string): Element[] {
  const byNs = root.getElementsByTagNameNS('*', localName);
  if (byNs.length > 0) return Array.from(byNs);
  return Array.from(root.getElementsByTagName(localName));
}

function parseSharedStrings(xmlText: string): string[] {
  const doc = parseXml(xmlText);
  const items = getElementsByLocalName(doc, 'si');
  return items.map((si) => {
    const tNodes = getElementsByLocalName(si, 't');
    return tNodes.map((n) => n.textContent ?? '').join('');
  });
}

function parseSheetRows(xmlText: string, sharedStrings: string[]): string[][] {
  const doc = parseXml(xmlText);
  const rowEls = getElementsByLocalName(doc, 'row');
  const rows: string[][] = [];

  for (const rowEl of rowEls) {
    const cellEls = getElementsByLocalName(rowEl, 'c');
    const rowValues: string[] = [];
    let fallbackCol = 0;

    for (const cellEl of cellEls) {
      const ref = cellEl.getAttribute('r');
      const colIdx = ref ? columnLettersToIndex(ref) : fallbackCol;
      fallbackCol = colIdx + 1;

      const cellType = cellEl.getAttribute('t') ?? '';
      let value = '';

      if (cellType === 'inlineStr') {
        const tNodes = getElementsByLocalName(cellEl, 't');
        value = tNodes.map((n) => n.textContent ?? '').join('');
      } else {
        const vNode = getElementsByLocalName(cellEl, 'v')[0];
        const raw = vNode?.textContent ?? '';
        if (cellType === 's') {
          const idx = Number.parseInt(raw, 10);
          value = !Number.isNaN(idx) ? (sharedStrings[idx] ?? '') : '';
        } else if (cellType === 'b') {
          value = raw === '1' ? 'TRUE' : 'FALSE';
        } else {
          value = raw;
        }
      }

      while (rowValues.length < colIdx) rowValues.push('');
      rowValues[colIdx] = value.trim();
    }

    if (rowValues.some((v) => v !== '')) {
      rows.push(rowValues);
    }
  }

  return rows;
}

function resolveZipTarget(baseDir: string, target: string): string {
  const cleaned = target.replace(/^\/+/, '');
  if (cleaned.startsWith('xl/')) return cleaned;
  return `${baseDir}${cleaned}`;
}

/**
 * Parses an Excel `.xlsx` ArrayBuffer into named worksheets of string matrices.
 */
export async function readXlsxWorkbook(buffer: ArrayBuffer): Promise<XlsxWorkbookData> {
  const entries = await unzipEntries(buffer);
  const decoder = new TextDecoder('utf-8');

  const workbookBytes = entries.get('xl/workbook.xml');
  if (!workbookBytes) {
    throw new Error('Missing xl/workbook.xml inside .xlsx file.');
  }

  const sharedBytes = entries.get('xl/sharedStrings.xml');
  const sharedStrings = sharedBytes ? parseSharedStrings(decoder.decode(sharedBytes)) : [];

  const relsBytes = entries.get('xl/_rels/workbook.xml.rels');
  const relMap = new Map<string, string>();
  if (relsBytes) {
    const relsDoc = parseXml(decoder.decode(relsBytes));
    for (const rel of getElementsByLocalName(relsDoc, 'Relationship')) {
      const id = rel.getAttribute('Id');
      const target = rel.getAttribute('Target');
      if (id && target) {
        relMap.set(id, resolveZipTarget('xl/', target));
      }
    }
  }

  const wbDoc = parseXml(decoder.decode(workbookBytes));
  const sheetEls = getElementsByLocalName(wbDoc, 'sheet');
  const sheets: XlsxSheetData[] = [];

  for (let i = 0; i < sheetEls.length; i += 1) {
    const sheetEl = sheetEls[i];
    const name = sheetEl.getAttribute('name') || `Sheet${i + 1}`;
    const rId =
      sheetEl.getAttribute('r:id') ||
      sheetEl.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
    const targetPath =
      (rId ? relMap.get(rId) : undefined) ?? `xl/worksheets/sheet${i + 1}.xml`;
    const sheetBytes = entries.get(targetPath);
    if (!sheetBytes) continue;
    const rows = parseSheetRows(decoder.decode(sheetBytes), sharedStrings);
    sheets.push({ name, rows });
  }

  return { sheets };
}

// ---------------------------------------------------------------------------
// Minimal STORE-Mode ZIP + OOXML .xlsx Writer
// ---------------------------------------------------------------------------
function xmlEscape(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function indexToColumnLetters(index: number): string {
  let n = index + 1;
  let out = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

function buildWorksheetXml(rows: string[][]): string {
  const rowXml = rows
    .map((cells, rIdx) => {
      const rowNum = rIdx + 1;
      const cellXml = cells
        .map((raw, cIdx) => {
          const ref = `${indexToColumnLetters(cIdx)}${rowNum}`;
          return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${xmlEscape(raw ?? '')}</t></is></c>`;
        })
        .join('');
      return `<row r="${rowNum}">${cellXml}</row>`;
    })
    .join('');

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
    `<sheetData>${rowXml}</sheetData>` +
    `</worksheet>`;
}

function buildStoreZip(files: { name: string; data: Uint8Array }[]): Uint8Array {
  const encoder = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const file of files) {
    const nameBytes = encoder.encode(file.name);
    const data = file.data;
    const checksum = crc32(data);

    const local = new Uint8Array(30 + nameBytes.length + data.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true); // UTF-8 filename flag
    lv.setUint16(8, 0, true); // STORE
    lv.setUint16(10, 0, true);
    lv.setUint16(12, 0, true);
    lv.setUint32(14, checksum, true);
    lv.setUint32(18, data.length, true);
    lv.setUint32(22, data.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    local.set(nameBytes, 30);
    local.set(data, 30 + nameBytes.length);
    localParts.push(local);

    const central = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0, true);
    cv.setUint32(16, checksum, true);
    cv.setUint32(20, data.length, true);
    cv.setUint32(24, data.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    central.set(nameBytes, 46);
    centralParts.push(central);

    offset += local.length;
  }

  const centralSize = centralParts.reduce((sum, p) => sum + p.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const totalLen = offset + centralSize + eocd.length;
  const out = new Uint8Array(totalLen);
  let cursor = 0;
  for (const part of localParts) {
    out.set(part, cursor);
    cursor += part.length;
  }
  for (const part of centralParts) {
    out.set(part, cursor);
    cursor += part.length;
  }
  out.set(eocd, cursor);
  return out;
}

/**
 * Generates an Excel-compatible `.xlsx` byte array for one or more named sheets.
 */
export function buildXlsxBytes(sheets: XlsxSheetData[]): Uint8Array {
  const safeSheets = sheets.length > 0 ? sheets : [{ name: 'Sheet1', rows: [] }];
  const encoder = new TextEncoder();

  const sheetOverrides = safeSheets
    .map(
      (_, idx) =>
        `<Override PartName="/xl/worksheets/sheet${idx + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
    )
    .join('');

  const contentTypes =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
    `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
    `<Default Extension="xml" ContentType="application/xml"/>` +
    `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
    sheetOverrides +
    `</Types>`;

  const rootRels =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>` +
    `</Relationships>`;

  const sheetDefs = safeSheets
    .map((s, idx) => {
      const safeName = s.name.replace(/[[\]:*?/\\]/g, ' ').trim().slice(0, 31) || `Sheet${idx + 1}`;
      return `<sheet name="${xmlEscape(safeName)}" sheetId="${idx + 1}" r:id="rId${idx + 1}"/>`;
    })
    .join('');

  const workbookXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
    `<sheets>${sheetDefs}</sheets>` +
    `</workbook>`;

  const wbRels =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    safeSheets
      .map(
        (_, idx) =>
          `<Relationship Id="rId${idx + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${idx + 1}.xml"/>`,
      )
      .join('') +
    `</Relationships>`;

  const zipFiles: { name: string; data: Uint8Array }[] = [
    { name: '[Content_Types].xml', data: encoder.encode(contentTypes) },
    { name: '_rels/.rels', data: encoder.encode(rootRels) },
    { name: 'xl/workbook.xml', data: encoder.encode(workbookXml) },
    { name: 'xl/_rels/workbook.xml.rels', data: encoder.encode(wbRels) },
    ...safeSheets.map((sheet, idx) => ({
      name: `xl/worksheets/sheet${idx + 1}.xml`,
      data: encoder.encode(buildWorksheetXml(sheet.rows)),
    })),
  ];

  return buildStoreZip(zipFiles);
}
