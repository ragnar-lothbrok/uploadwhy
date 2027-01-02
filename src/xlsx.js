// Reads one sheet of an Excel workbook (.xlsx) and returns its cells as text. Browser only.
// The older .xls format is in xls.js.
import { openXls, readXlsSheet } from './xls.js';

export class XlsxError extends Error {}

const SHEET_LIMIT = 100 * 1024 * 1024;
const u16 = (b, i) => b[i] | (b[i + 1] << 8);
const u32 = (b, i) => (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24)) >>> 0;

function zipEntries(b) {
  for (let i = b.length - 22; i >= Math.max(0, b.length - 65557); i--) {
    if (u32(b, i) !== 0x06054b50) continue;
    const count = u16(b, i + 10);
    let p = u32(b, i + 16);
    if (count === 0xffff || p === 0xffffffff) throw new XlsxError('This workbook is too big to convert here.');
    const entries = new Map();
    for (let k = 0; k < count && p + 46 <= b.length && u32(b, p) === 0x02014b50; k++) {
      const nameLen = u16(b, p + 28);
      entries.set(new TextDecoder().decode(b.subarray(p + 46, p + 46 + nameLen)), {
        locked: !!(u16(b, p + 8) & 1), method: u16(b, p + 10), packed: u32(b, p + 20), size: u32(b, p + 24), at: u32(b, p + 42),
      });
      p += 46 + nameLen + u16(b, p + 30) + u16(b, p + 32);
    }
    return entries;
  }
  throw new XlsxError('The workbook could not be opened. It may be damaged.');
}

async function readEntry(b, entries, name) {
  const e = entries.get(name) || [...entries].find(([k]) => k.toLowerCase() === name.toLowerCase())?.[1];
  if (!e) return null;
  if (e.locked) throw new XlsxError('The workbook is protected with a password.');
  if (e.size > SHEET_LIMIT) throw new XlsxError('This sheet is too big to convert here.');
  const start = e.at + 30 + u16(b, e.at + 26) + u16(b, e.at + 28);
  const data = b.subarray(start, start + e.packed);
  if (e.method === 0) return data;
  if (e.method !== 8) throw new XlsxError('The workbook is packed in a way this tool cannot read.');
  try {
    const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  } catch {
    throw new XlsxError('The workbook could not be opened. It may be damaged.');
  }
}

async function readXml(b, entries, name) {
  const data = await readEntry(b, entries, name);
  if (!data) return null;
  const doc = new DOMParser().parseFromString(new TextDecoder().decode(data), 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new XlsxError('The workbook could not be opened. It may be damaged.');
  return doc;
}

const all = (node, name) => [...node.getElementsByTagNameNS('*', name)];
const child = (node, name) => [...node.children].find((c) => c.localName === name);
// Phonetic hints (rPh) sit next to the text and are not part of it.
const textOf = (node) => all(node, 't').filter((t) => !t.closest('rPh')).map((t) => t.textContent).join('')
  // Excel writes characters that XML cannot hold as codes, such as _x000D_.
  .replace(/_x([0-9a-f]{4})_/gi, (_, code) => String.fromCharCode(parseInt(code, 16)));

/** Lists the sheets of a workbook. */
export async function openWorkbook(bytes) {
  if (bytes[0] === 0xd0) return openXls(bytes);
  const entries = zipEntries(bytes);
  const book = await readXml(bytes, entries, 'xl/workbook.xml');
  const rels = await readXml(bytes, entries, 'xl/_rels/workbook.xml.rels');
  if (!book || !rels) throw new XlsxError('The workbook could not be opened. It may be damaged.');
  const targets = new Map(all(rels, 'Relationship').filter((r) => /\/worksheet$/.test(r.getAttribute('Type') || ''))
    .map((r) => [r.getAttribute('Id'), r.getAttribute('Target')]));
  const sheets = [];
  for (const s of all(book, 'sheet')) {
    const id = [...s.attributes].find((a) => a.localName === 'id' && a.name !== 'sheetId')?.value;
    const target = targets.get(id);
    if (!target) continue; // a chart sheet has no cells
    const path = target.startsWith('/') ? target.slice(1) : new URL(target, 'http://x/xl/').pathname.slice(1);
    sheets.push({ name: s.getAttribute('name') || '', hidden: (s.getAttribute('state') || 'visible') !== 'visible', path });
  }
  if (!sheets.length) throw new XlsxError('This workbook has no sheet with cells.');
  const date1904 = ['1', 'true'].includes(all(book, 'workbookPr')[0]?.getAttribute('date1904'));
  return { bytes, entries, sheets, date1904 };
}

export const BUILT_IN = { 14: 'm/d/yy', 15: 'd-mmm-yy', 16: 'd-mmm', 17: 'mmm-yy', 18: 'h:mm', 19: 'h:mm:ss', 20: 'h:mm', 21: 'h:mm:ss', 22: 'm/d/yy h:mm', 45: 'mm:ss', 46: 'h:mm:ss', 47: 'mm:ss' };
for (const id of [27, 28, 29, 30, 31, 34, 36, 50, 51, 52, 53, 54, 55, 56, 57, 58]) BUILT_IN[id] = 'yyyy/m/d';
for (const id of [32, 33, 35]) BUILT_IN[id] = 'h:mm:ss';

/** "date", "time", "both" or null for a number format. */
export function dateKind(code) {
  if (!code || /general/i.test(code)) return null;
  const bare = code.replace(/"[^"]*"/g, '').replace(/\\./g, '').replace(/\[[^\]]*\]/g, (m) => (/^\[(h+|m+|s+)\]$/i.test(m) ? m.slice(1, -1) : ''));
  if (!/[dmyhs]/i.test(bare) || /[0#?]/.test(bare.replace(/s+\.0+/gi, 's'))) return null;
  const time = /[hs]/i.test(bare);
  const date = /[dy]/i.test(bare) || (/m/i.test(bare) && !time);
  return date && time ? 'both' : date ? 'date' : 'time';
}

const two = (n) => String(n).padStart(2, '0');

/** Excel stores dates as a count of days. */
export function serialToText(value, kind, date1904) {
  const serial = Number(value);
  if (!Number.isFinite(serial) || serial < 0 || serial > 2958466) return null;
  let days = Math.floor(serial);
  let seconds = Math.round((serial - days) * 86400);
  if (seconds === 86400) { days++; seconds = 0; }
  const clock = (hours) => `${two(hours)}:${two(Math.floor(seconds / 60) % 60)}:${two(seconds % 60)}`;
  if (kind === 'time') return clock(days * 24 + Math.floor(seconds / 3600));
  // Excel counts a 29 February 1900 that never happened, so earlier days are one off.
  const start = date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, days < 60 ? 31 : 30);
  const day = new Date(start + days * 86400000).toISOString().slice(0, 10);
  return kind === 'date' ? day : `${day} ${clock(Math.floor(seconds / 3600))}`;
}

/** Writes a stored number the way Excel shows it in a plain cell: at most 15 digits, no exponent. */
export function numberText(v) {
  if (/^-?\d+(\.\d+)?$/.test(v) && v.replace(/\D/g, '').replace(/^0+/, '').length <= 15) return v;
  const n = Number(v);
  if (v.trim() === '' || !Number.isFinite(n)) return v;
  return Number(n.toPrecision(15)).toLocaleString('en-US', { useGrouping: false, maximumFractionDigits: 20 });
}

function columnOf(ref) {
  let n = 0;
  for (const ch of ref) {
    const c = ch.charCodeAt(0);
    if (c < 65 || c > 90) break;
    n = n * 26 + c - 64;
  }
  return n - 1;
}

/** Reads one sheet. Returns { name, rows, dropped, formulas, errors, dates, merged }. */
export async function readSheet(book, wanted) {
  const visible = book.sheets.find((s) => !s.hidden) || book.sheets[0];
  const sheet = wanted === undefined || wanted === null || wanted === '' ? visible : book.sheets.find((s) => s.name === wanted);
  if (!sheet) throw new XlsxError(`There is no sheet called "${wanted}" in this workbook.`);
  if (book.old) return readXlsSheet(book, sheet);
  const { bytes, entries } = book;
  const doc = await readXml(bytes, entries, sheet.path);
  if (!doc) throw new XlsxError('The sheet could not be read. The workbook may be damaged.');
  const stringsDoc = await readXml(bytes, entries, 'xl/sharedStrings.xml');
  const strings = stringsDoc ? all(stringsDoc, 'si').map(textOf) : [];
  const stylesDoc = await readXml(bytes, entries, 'xl/styles.xml');
  let kinds = [];
  if (stylesDoc) {
    const custom = new Map(all(stylesDoc, 'numFmt').map((f) => [f.getAttribute('numFmtId'), f.getAttribute('formatCode')]));
    const xfs = all(stylesDoc, 'cellXfs')[0];
    kinds = xfs ? [...xfs.children].map((xf) => {
      const id = xf.getAttribute('numFmtId') || '0';
      return dateKind(custom.get(id) ?? BUILT_IN[id]);
    }) : [];
  }
  const out = { name: sheet.name, rows: [], dropped: 0, formulas: 0, errors: 0, dates: 0, merged: all(doc, 'mergeCell').length };
  let width = 0, expected = 1, first = 0, last = 0;
  for (const row of all(doc, 'row')) {
    const number = Number(row.getAttribute('r')) || expected;
    expected = number + 1;
    const cells = [];
    let next = 0;
    for (const c of row.children) {
      if (c.localName !== 'c') continue;
      const ref = c.getAttribute('r');
      const col = ref ? columnOf(ref) : next;
      next = col + 1;
      const type = c.getAttribute('t') || 'n';
      const v = child(c, 'v')?.textContent ?? '';
      if (child(c, 'f')) out.formulas++;
      let text = v;
      if (type === 's') text = strings[Number(v)] ?? '';
      else if (type === 'inlineStr') text = child(c, 'is') ? textOf(child(c, 'is')) : '';
      else if (type === 'b') text = v === '1' ? 'TRUE' : v === '0' ? 'FALSE' : v;
      else if (type === 'e') out.errors++;
      else if (type === 'n' && v !== '') {
        const kind = kinds[Number(c.getAttribute('s') || 0)];
        const date = kind ? serialToText(v, kind, book.date1904) : null;
        if (date !== null) { text = date; out.dates++; } else text = numberText(v);
      }
      if (text === '') continue;
      while (cells.length < col) cells.push('');
      cells[col] = text;
    }
    if (!cells.length) continue;
    first ||= number;
    last = number;
    out.rows.push(cells);
    width = Math.max(width, cells.length);
  }
  // Empty rows between the first and the last row with content are left out, and counted.
  if (out.rows.length) out.dropped = last - first + 1 - out.rows.length;
  for (const cells of out.rows) while (cells.length < width) cells.push('');
  return out;
}
