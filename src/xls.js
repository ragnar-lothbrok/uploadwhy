// Reads one sheet of an older Excel workbook (.xls, Excel 97 to 2003) and returns its cells as text.
import { XlsxError, dateKind, numberText, serialToText, BUILT_IN } from './xlsx.js';

const damaged = () => new XlsxError('The workbook could not be opened. It may be damaged.');
const END = 0xfffffff0;

/** An .xls file is a small disk of its own. This takes the workbook out of it. */
function takeStream(b) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const u32 = (i) => v.getUint32(i, true), u16 = (i) => v.getUint16(i, true);
  const size = 1 << u16(30), small = 1 << u16(32);
  if (![512, 4096].includes(size) || small !== 64) throw damaged();
  const place = (n) => (n + 1) * size;
  // The list of the blocks that hold the table of blocks.
  const lists = [];
  for (let i = 0; i < 109; i++) lists.push(u32(76 + i * 4));
  for (let next = u32(68), left = u32(72); left-- > 0 && next < END; next = u32(place(next) + size - 4)) {
    for (let i = 0; i < size / 4 - 1; i++) lists.push(u32(place(next) + i * 4));
  }
  const table = [];
  for (const n of lists) if (n < END) for (let i = 0; i < size / 4; i++) table.push(u32(place(n) + i * 4));
  const chain = (first, links, read, unit, length = Infinity) => {
    const parts = [];
    let total = 0;
    for (let n = first; n < END && total < length; n = links[n]) {
      // A chain that is longer than the file goes round in circles.
      if (n >= links.length || total > b.length) throw damaged();
      parts.push(read(n));
      total += unit;
    }
    const out = new Uint8Array(total);
    parts.forEach((p, i) => out.set(p, i * unit));
    return out.subarray(0, Math.min(length, total));
  };
  const block = (n) => b.subarray(place(n), place(n) + size);
  const folder = chain(u32(48), table, block, size);
  const f = new DataView(folder.buffer, folder.byteOffset, folder.byteLength);
  const entries = [];
  for (let i = 0; i + 128 <= folder.length; i += 128) {
    const name = new TextDecoder('utf-16le').decode(folder.subarray(i, i + Math.max(0, f.getUint16(i + 64, true) - 2)));
    entries.push({ name, kind: folder[i + 66], first: f.getUint32(i + 116, true), length: f.getUint32(i + 120, true) });
  }
  const book = entries.find((e) => e.kind === 2 && e.name === 'Workbook');
  if (!book) throw new XlsxError('This workbook is from Excel 95 or earlier, which cannot be read here.');
  if (book.length >= u32(56)) return chain(book.first, table, block, size, book.length);
  const root = entries.find((e) => e.kind === 5);
  const little = chain(u32(60), table, block, size);
  const links = Array.from({ length: little.length / 4 }, (_, i) => new DataView(little.buffer, little.byteOffset).getUint32(i * 4, true));
  const pool = chain(root.first, table, block, size);
  return chain(book.first, links, (n) => pool.subarray(n * 64, n * 64 + 64), 64, book.length);
}

/** Lists the records: { type, at, length }. */
function* records(s, from) {
  for (let i = from; i + 4 <= s.length;) {
    const type = s[i] | (s[i + 1] << 8), length = s[i + 2] | (s[i + 3] << 8);
    if (i + 4 + length > s.length) throw damaged();
    yield { type, data: s.subarray(i + 4, i + 4 + length) };
    i += 4 + length;
  }
}

const view = (d) => new DataView(d.buffer, d.byteOffset, d.byteLength);
const wide = new TextDecoder('utf-16le');
/** Text of n characters that is stored in one or two bytes each. */
const plain = (d, at, n, two) => (two ? wide.decode(d.subarray(at, at + n * 2)) : Array.from(d.subarray(at, at + n), (c) => String.fromCharCode(c)).join(''));

/** The list of texts is cut into pieces. A text can go on in the next piece, and then says again how it is stored. */
export function readStrings(pieces) {
  const out = [];
  let p = 0, i = 8;
  const count = view(pieces[0]).getUint32(4, true);
  const step = () => { if (i >= pieces[p].length) { p++; i = 0; if (!pieces[p]) throw damaged(); } };
  const byte = () => { step(); return pieces[p][i++]; };
  const u16 = () => byte() | (byte() << 8);
  const skip = (n) => { while (n > 0) { step(); const k = Math.min(n, pieces[p].length - i); i += k; n -= k; } };
  while (out.length < count) {
    step();
    let left = u16();
    let flags = byte();
    const runs = flags & 8 ? u16() : 0;
    const extra = flags & 4 ? u16() + u16() * 65536 : 0;
    let text = '';
    while (left > 0) {
      if (i >= pieces[p].length) { step(); flags = pieces[p][i++]; }
      const unit = flags & 1 ? 2 : 1;
      const n = Math.min(left, Math.floor((pieces[p].length - i) / unit));
      if (!n) throw damaged();
      text += plain(pieces[p], i, n, flags & 1);
      i += n * unit;
      left -= n;
    }
    skip(runs * 4 + extra);
    out.push(text);
  }
  return out;
}

/** Numbers that fit are stored in four bytes. */
function shortNumber(d, at) {
  const v = view(d), raw = v.getInt32(at, true);
  let n;
  if (raw & 2) n = raw >> 2;
  else {
    const f = new DataView(new ArrayBuffer(8));
    f.setInt32(4, raw & ~3, true);
    n = f.getFloat64(0, true);
  }
  return raw & 1 ? n / 100 : n;
}

const ERRORS = { 0: '#NULL!', 7: '#DIV/0!', 15: '#VALUE!', 23: '#REF!', 29: '#NAME?', 36: '#NUM!', 42: '#N/A' };

/** Lists the sheets, as openWorkbook does for the newer format. */
export function openXls(bytes) {
  let s;
  const sheets = [], kinds = [], custom = new Map();
  let strings = [], date1904 = false;
  try {
    s = takeStream(bytes);
    let pieces = null, first = true;
    for (const { type, data } of records(s, 0)) {
      const v = view(data);
      if (first && (type !== 0x809 || v.getUint16(0, true) !== 0x600)) throw new XlsxError('This workbook is from Excel 95 or earlier, which cannot be read here.');
      first = false;
      if (pieces && type !== 0x3c) { strings = readStrings(pieces); pieces = null; }
      if (type === 0x0a) break;
      if (type === 0x2f) throw new XlsxError('The workbook is protected with a password.');
      if (type === 0x22) date1904 = v.getUint16(0, true) === 1;
      if (type === 0xfc) pieces = [data];
      if (type === 0x3c && pieces) pieces.push(data);
      if (type === 0x41e) custom.set(v.getUint16(0, true), plain(data, 5, v.getUint16(2, true), data[4] & 1));
      if (type === 0xe0) kinds.push(v.getUint16(2, true));
      // Only sheets with cells. Charts and macros have another number here.
      if (type === 0x85 && data[5] === 0) sheets.push({ at: v.getUint32(0, true), hidden: data[4] !== 0, name: plain(data, 8, data[6], data[7] & 1) });
    }
  } catch (e) {
    throw e instanceof XlsxError ? e : damaged();
  }
  if (!sheets.length) throw new XlsxError('This workbook has no sheet with cells.');
  return { old: true, stream: s, strings, date1904, sheets, kinds: kinds.map((id) => dateKind(custom.get(id) ?? BUILT_IN[id])) };
}

/** Reads the cells of one sheet, in the same shape as readSheet. */
export function readXlsSheet(book, sheet) {
  const out = { name: sheet.name, rows: [], dropped: 0, formulas: 0, errors: 0, dates: 0, merged: 0 };
  const grid = new Map();
  const put = (row, column, text) => {
    if (text === '') return;
    if (!grid.has(row)) grid.set(row, []);
    grid.get(row)[column] = text;
  };
  const value = (n, format) => {
    const kind = book.kinds[format];
    const date = kind ? serialToText(n, kind, book.date1904) : null;
    if (date !== null) { out.dates++; return date; }
    return numberText(String(n));
  };
  try {
    let depth = 0, waiting = null;
    for (const { type, data } of records(book.stream, sheet.at)) {
      // A chart inside the sheet has its own start and end.
      if (type === 0x809) { depth++; continue; }
      if (type === 0x0a) { if (--depth === 0) break; continue; }
      if (depth !== 1) continue;
      const v = view(data);
      const at = () => [v.getUint16(0, true), v.getUint16(2, true)];
      if (type === 0xfd) put(...at(), book.strings[v.getUint32(6, true)] ?? '');
      else if (type === 0x204) put(...at(), plain(data, 9, v.getUint16(6, true), data[8] & 1));
      else if (type === 0x203) put(...at(), value(v.getFloat64(6, true), v.getUint16(4, true)));
      else if (type === 0x27e) put(...at(), value(shortNumber(data, 6), v.getUint16(4, true)));
      else if (type === 0xbd) {
        const [row, column] = at();
        for (let i = 4, k = 0; i + 8 <= data.length; i += 6, k++) put(row, column + k, value(shortNumber(data, i + 2), v.getUint16(i, true)));
      } else if (type === 0x205) {
        if (data[7]) { out.errors++; put(...at(), ERRORS[data[6]] || '#N/A'); } else put(...at(), data[6] ? 'TRUE' : 'FALSE');
      } else if (type === 0x06) {
        out.formulas++;
        waiting = null;
        if (v.getUint16(12, true) !== 0xffff) put(...at(), value(v.getFloat64(6, true), v.getUint16(4, true)));
        else if (data[6] === 0) waiting = at(); // the text comes in the next record
        else if (data[6] === 1) put(...at(), data[8] ? 'TRUE' : 'FALSE');
        else if (data[6] === 2) { out.errors++; put(...at(), ERRORS[data[8]] || '#N/A'); }
      } else if (type === 0x207 && waiting) {
        put(...waiting, plain(data, 3, v.getUint16(0, true), data[2] & 1));
        waiting = null;
      } else if (type === 0xe5) out.merged += v.getUint16(0, true);
    }
  } catch (e) {
    throw e instanceof XlsxError ? e : damaged();
  }
  const used = [...grid.keys()].sort((a, b) => a - b);
  const width = Math.max(0, ...[...grid.values()].map((cells) => cells.length));
  out.rows = used.map((n) => Array.from({ length: width }, (_, k) => grid.get(n)[k] ?? ''));
  if (used.length) out.dropped = used.at(-1) - used[0] + 1 - used.length;
  return out;
}
