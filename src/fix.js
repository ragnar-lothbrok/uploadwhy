import { TYPES, extensionOf, typeForExtension, sniff } from './sniff.js';
import { encodeUtf8, isBlank, parseCsv, writeCsv, writeRow } from './csv.js';
import { diagnose, matchColumns, outputType, readCsv, sizeText } from './diagnose.js';
import { decodeHeic } from './heic.js';
import { XlsxError, openWorkbook, readSheet } from './xlsx.js';

/** An expected failure with a message that is safe to show. */
export class FixError extends Error {}

/** Swaps a wrong ending for the right one, or marks a changed copy as "-fixed". */
export function fixedName(name, type) {
  const T = TYPES[type];
  const ext = extensionOf(name);
  if (T.exts.includes(ext)) return `${name.slice(0, -ext.length - 1)}-fixed.${ext}`;
  const base = typeForExtension(ext) ? name.slice(0, -ext.length - 1) : name;
  return `${base || 'file'}.${T.exts[0]}`;
}

const clamp = (v, lo, hi) => Math.min(hi || Infinity, Math.max(lo || 1, v));

/**
 * Picks the new canvas size and where the picture sits on it.
 * The picture is never stretched. If its shape cannot fit the rules, mode decides:
 * "pad" keeps the whole picture and adds a border, "crop" fills the frame and trims the edges.
 * at says which part a crop keeps: 0 is the left or the top, 0.5 the middle, 1 the right or the bottom.
 */
export function planImage(w, h, rule = {}, mode = 'pad', k = 1, at = 0.5) {
  const { minWidth, maxWidth, minHeight, maxHeight } = rule;
  const lo = Math.max((minWidth || 1) / w, (minHeight || 1) / h);
  const hi = Math.min((maxWidth || Infinity) / w, (maxHeight || Infinity) / h);
  if (lo <= hi * 1.0001) {
    const s = Math.min(Math.max(1, lo), hi) * k;
    if (s < lo * 0.9999 || s > hi * 1.0001) return null;
    const width = clamp(Math.round(w * s), minWidth, maxWidth), height = clamp(Math.round(h * s), minHeight, maxHeight);
    return { width, height, dw: width, dh: height, dx: 0, dy: 0, reshaped: false, enlarged: s > 1.001 };
  }
  const width = Math.round(clamp(w, minWidth, maxWidth) * k), height = Math.round(clamp(h, minHeight, maxHeight) * k);
  if (width < (minWidth || 1) || height < (minHeight || 1) || width > (maxWidth || Infinity) || height > (maxHeight || Infinity)) return null;
  const s = mode === 'crop' ? Math.max(width / w, height / h) : Math.min(width / w, height / h);
  const dw = Math.round(w * s), dh = Math.round(h * s);
  const keep = mode === 'crop' ? Math.min(1, Math.max(0, Number(at) || 0)) : 0.5;
  return { width, height, dw, dh, dx: Math.round((width - dw) * keep), dy: Math.round((height - dh) * keep), reshaped: true, enlarged: s > 1.001 };
}

/** True when the picture's shape cannot meet the rules without a border or a crop. */
export const needsReshape = (w, h, rule) => !!planImage(w, h, rule)?.reshaped;

/**
 * Finds a scale and quality whose encoded size lands between min and max bytes.
 * encode(k, quality) returns { size }, or null when scale k breaks the pixel rules.
 * A size of Infinity means the browser cannot save a picture this large, so a smaller scale is tried.
 */
export async function searchSize(encode, { min = 0, max = Infinity, lossy = true }) {
  const over = (r) => r.size > max || r.size === Infinity;
  const inRange = (r) => r.size >= min && !over(r);
  const START = 0.92, LOW = 0.4;
  let best = null;
  const tryScale = async (k) => {
    const first = await encode(k, START);
    if (!first) return 'stop';
    if (inRange(first)) { best = first; return 'done'; }
    const big = over(first);
    if (!lossy) return big ? 'big' : 'small';
    const edge = await encode(k, big ? LOW : 1);
    if (inRange(edge) && !big) best = edge;
    if (big ? over(edge) : edge.size < min) return big ? 'big' : 'small';
    let lo = big ? LOW : START, hi = big ? START : 1;
    if (inRange(edge)) best = edge;
    for (let i = 0; i < 7; i++) {
      const q = (lo + hi) / 2;
      const r = await encode(k, q);
      if (inRange(r)) {
        best = r;
        // Keep moving toward the starting quality, which is a sensible middle.
        if (big) lo = q; else hi = q;
      } else if (over(r)) hi = q; else lo = q;
    }
    return best ? 'done' : 'gap';
  };
  let state = await tryScale(1);
  if (state === 'done') return best;
  const step = state === 'small' ? 1.2 : 0.88;
  for (let i = 1, k = step; i <= 24 && state !== 'stop'; i++, k *= step) {
    state = await tryScale(k);
    if (state === 'done') return best;
    if (step > 1 && k > 4) break;
  }
  return null;
}

/** Converts CSV text. Values are compared before and after, and a mismatch stops the fix. */
export function fixCsv(bytes, rules, options = {}) {
  const guess = sniff(bytes).text;
  const c = readCsv(bytes, guess, rules, options);
  if (!c.ok) throw new FixError('Some characters do not fit this encoding. Choose another one.');
  const to = rules.csv.delimiter && c.delimiter ? rules.csv.delimiter : c.delimiter;
  const swap = to !== c.delimiter && !c.unterminated && !c.badQuotes.length;
  let source = c.text, rows = c.rows;
  const at = rows.findIndex((r) => !isBlank(r));
  const renamed = c.unterminated || c.badQuotes.length || at < 0 ? [] : matchColumns(rows[at].cells, rules.csv.columns, options.columns);
  if (renamed.length) {
    const old = rows[at], cells = [...old.cells];
    for (const { index, to: name } of renamed) cells[index] = name;
    const row = { ...old, cells };
    source = source.slice(0, old.start) + writeRow(row, c.delimiter || ',') + source.slice(old.end);
    rows = rows.with(at, row);
  }
  const text = swap ? writeCsv(rows, to) : source;
  const out = encodeUtf8(text, rules.csv.encoding === 'utf-8-bom' || (rules.csv.encoding === null && c.bom));
  // What the site would have seen, against what it will see now.
  const reader = rules.csv.encoding ? 'utf-8' : c.encoding;
  const seen = parseCsv(new TextDecoder(reader).decode(bytes), c.delimiter || ',').rows;
  const comparable = seen.length === c.rows.length;
  const after = parseCsv(text, (swap ? to : c.delimiter) || ',').rows;
  const seenText = comparable ? new TextDecoder(reader).decode(bytes) : '';
  const changed = [];
  let changedCount = 0;
  c.rows.forEach((r, i) => {
    if (isBlank(r)) return;
    const b = comparable ? seenText.slice(seen[i].start, seen[i].end) : 'Not readable as UTF-8';
    const a = text.slice(after[i].start, after[i].end);
    if (a === b) return;
    changedCount++;
    if (changed.length < 20) changed.push({ line: r.line, before: b, after: a });
  });
  return { bytes: out, renamed, delimiter: swap ? to : c.delimiter, changed, changedCount, rowCount: c.rows.filter((r) => !isBlank(r)).length };
}

// ---- Browser only from here ----

export async function decodeImage(file) {
  try {
    return await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    const bytes = new Uint8Array(await file.arrayBuffer());
    return sniff(bytes.subarray(0, 4096)).type === 'heic' ? decodeHeic(bytes) : null;
  }
}

/** Reads a file and diagnoses it, testing whether this browser can open the image. */
export async function inspect(file, rules, options = {}) {
  let bytes;
  try {
    bytes = new Uint8Array(await file.arrayBuffer());
  } catch {
    throw new FixError('The browser could not read this file. It may have moved, or still be downloading from cloud storage.');
  }
  let { decodable, width, height } = options;
  const type = sniff(bytes.subarray(0, 4096)).type;
  if (decodable === undefined && TYPES[type].image) {
    const bmp = await decodeImage(new Blob([bytes]));
    decodable = !!bmp;
    if (bmp) ({ width, height } = bmp);
    bmp?.close();
  }
  // PDFs can be made smaller only where the site has put the PDF part of this tool on the page, or said where it is.
  const pdfTool = !!(globalThis.UploadwhyPdf || options.pdfScript);
  let d = diagnose(bytes, file.name, rules, { ...options, decodable, width, height, pdfTool });
  if (['xlsx', 'xls'].includes(d.info.type) && d.problems.some((p) => p.fix === CONVERT)) {
    // Only offer the conversion if the workbook really opens here.
    try {
      d.info.sheets = (await openWorkbook(bytes)).sheets.map(({ name, hidden }) => ({ name, hidden }));
    } catch (e) {
      if (!(e instanceof XlsxError)) throw e;
      d = diagnose(bytes, file.name, rules, { ...options, pdfTool, convertible: false });
    }
  }
  return { ...d, decodable };
}

const CONVERT = 'Convert one sheet to CSV';

async function convertWorkbook(file, rules, options) {
  let sheet;
  try {
    sheet = await readSheet(await openWorkbook(new Uint8Array(await file.arrayBuffer())), options.sheet);
  } catch (e) {
    throw e instanceof XlsxError ? new FixError(e.message) : e;
  }
  if (!sheet.rows.length) throw new FixError(`The sheet "${sheet.name}" is empty. Choose another sheet.`);
  const delimiter = rules.csv.delimiter || ',';
  // A cell that starts or ends with a space is quoted, so the space is not trimmed away by the site.
  const rows = sheet.rows.map((cells) => ({ cells, quoted: cells.map((c) => /^\s|\s$/.test(c)), eol: '\r\n' }));
  const text = writeCsv(rows, delimiter);
  const plural = (n, one, many) => `${n.toLocaleString('en')} ${n === 1 ? one : many}`;
  const notes = ['Text cells are copied exactly, including leading zeros. Numbers are written as stored, without currency signs, percent signs or thousands separators.'];
  if (sheet.dates) notes.push(`${plural(sheet.dates, 'date or time was', 'dates and times were')} written as year-month-day, such as 2025-01-31, and 24-hour times.`);
  if (sheet.formulas) notes.push(`${plural(sheet.formulas, 'formula was', 'formulas were')} replaced by the value Excel last worked out.`);
  if (sheet.errors) notes.push(`${plural(sheet.errors, 'cell holds', 'cells hold')} an Excel error such as #N/A. Check them before you upload.`);
  if (sheet.merged) notes.push(`${plural(sheet.merged, 'group', 'groups')} of merged cells: the value is in the first cell and the others are empty.`);
  if (sheet.dropped) notes.push(`${plural(sheet.dropped, 'empty row was', 'empty rows were')} left out.`);
  return {
    bytes: encodeUtf8(text, rules.csv.encoding === 'utf-8-bom'), type: 'csv', notes, sheet: sheet.name, delimiter: sheet.rows[0].length > 1 ? delimiter : null,
    changes: [`Converted the sheet "${sheet.name}" to CSV: ${plural(sheet.rows.length, 'row', 'rows')}, ${plural(sheet.rows[0].length, 'column', 'columns')}`],
  };
}

let pdfTool = null;

function loadPdfTool(options) {
  if (globalThis.UploadwhyPdf) return Promise.resolve(globalThis.UploadwhyPdf);
  const src = options.pdfScript;
  const failed = new FixError('The part of this tool that shrinks PDFs could not be loaded. Check your connection and try again.');
  if (!src) return Promise.reject(failed);
  pdfTool ||= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = src;
    script.onload = () => (globalThis.UploadwhyPdf ? resolve(globalThis.UploadwhyPdf) : reject(failed));
    script.onerror = () => reject(failed);
    document.head.append(script);
  }).catch((e) => { pdfTool = null; throw e; });
  return pdfTool;
}

const PDF_FAILURES = {
  unreadable: 'This PDF could not be read well enough to shrink it safely. Export it again from the app that made it.',
  'no-pictures': 'The pictures in this PDF are stored in a way that cannot be compressed here. Export it again with a smaller file size setting, or split it into parts.',
  'not-enough': 'This PDF cannot be made small enough without making the pages hard to read. Split it into parts, or scan it again in black and white or at a lower resolution.',
};

async function shrinkPdf(file, info, rules, options) {
  const tool = await loadPdfTool(options);
  let r;
  try {
    r = await tool.shrinkPdf(new Uint8Array(await file.arrayBuffer()), { softMax: rules.maxKB * 1000, hardMax: rules.maxKB * 1024 });
  } catch (e) {
    if (PDF_FAILURES[e.reason]) throw new FixError(PDF_FAILURES[e.reason]);
    throw e;
  }
  const pages = `${r.pages.toLocaleString('en')} ${r.pages === 1 ? 'page' : 'pages'}`;
  const changes = [r.changed
    ? `Saved ${r.changed === r.pictures ? (r.changed === 1 ? 'the picture' : `all ${r.changed} pictures`) : `${r.changed} of the ${r.pictures} pictures`} inside it again at lower quality${r.scale < 1 ? `, at ${Math.round(r.scale * 100)}% of the pixel size` : ''}`
    : 'Packed the file more tightly. No picture was changed',
  `Now ${sizeText(r.bytes.length)}, was ${sizeText(info.size)}. Still ${pages}`];
  const notes = ['Text you can select, links and form fields were not changed.'];
  if (r.changed) notes.push('Open the copy and check that every page is still easy to read before you upload it.');
  return { bytes: r.bytes, type: 'pdf', changes, notes };
}

/** Looks only at the picture itself, not at the empty border around it. */
function hasTransparency(ctx, { width, height, dx, dy, dw, dh }) {
  const x = Math.max(0, dx), y = Math.max(0, dy);
  const d = ctx.getImageData(x, y, Math.min(width, dx + dw) - x, Math.min(height, dy + dh) - y).data;
  for (let i = 3; i < d.length; i += 4) if (d[i] < 250) return true;
  return false;
}

async function fixImage(file, d, options) {
  const codes = d.problems.map((p) => p.code);
  const { rules, info } = d;
  const type = outputType(info.type, rules, codes.includes('too-large'));
  const bmp = await decodeImage(file);
  if (!bmp || !type) throw new FixError('This browser could not open the image.');
  const mime = TYPES[type].mime;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  let transparent = false;
  let drawn = null;
  const encode = async (k, quality) => {
    const plan = planImage(bmp.width, bmp.height, rules.image, options.mode, k, options.at);
    if (!plan || plan.width < 8 || plan.height < 8) return null;
    if (plan.width * plan.height > 1e8) return { size: Infinity };
    if (drawn !== k) {
      canvas.width = plan.width; canvas.height = plan.height;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(bmp, plan.dx, plan.dy, plan.dw, plan.dh);
      if (type === 'jpg' || plan.reshaped) {
        if (info.type !== 'jpg') transparent ||= hasTransparency(ctx, plan);
        // JPG has no transparency, and a border needs a colour. White goes behind the picture.
        ctx.globalCompositeOperation = 'destination-over';
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, plan.width, plan.height);
        ctx.globalCompositeOperation = 'source-over';
      }
      drawn = k;
    }
    const blob = await new Promise((r) => canvas.toBlob(r, mime, quality));
    // Phones have a limit on the canvas size. A large picture that comes back empty is tried smaller.
    if (!blob && plan.width * plan.height > 1e6) return { size: Infinity };
    if (!blob || blob.type !== mime) throw new FixError(`This browser cannot save ${type.toUpperCase()} images.`);
    return { size: blob.size, blob, plan };
  };
  // Some sites count 1 KB as 1000 bytes, so aim below both readings of the limit.
  const max = rules.maxKB ? rules.maxKB * 1000 : Infinity;
  const min = rules.minKB ? rules.minKB * 1024 : 0;
  const lossy = type !== 'png';
  let r = await searchSize(encode, { min, max, lossy });
  if (!r && rules.maxKB && min > max * 0.9) r = await searchSize(encode, { min, max: rules.maxKB * 1024, lossy });
  const from = { width: bmp.width, height: bmp.height };
  bmp.close();
  if (!r) {
    throw new FixError(`This image could not be saved within the size limits${rules.image.minWidth || rules.image.maxWidth || rules.image.minHeight || rules.image.maxHeight ? ' at the pixel size the site asks for' : ''}. Try a different photo${min ? ', ideally a larger original' : ''}.`);
  }
  const { plan, blob } = r;
  const changes = [], notes = [];
  if (type !== info.type) changes.push(`Converted from ${info.label} to ${TYPES[type].label}`);
  if (info.orientation !== 1) changes.push('Turned the picture the right way up');
  if (plan.width !== from.width || plan.height !== from.height) changes.push(`Resized from ${from.width} × ${from.height} to ${plan.width} × ${plan.height} pixels`);
  if (plan.reshaped) changes.push(options.mode === 'crop' ? 'Trimmed the edges to fit the shape' : 'Added a white border to fit the shape');
  changes.push(`Saved again: ${sizeText(info.size)} is now ${sizeText(blob.size)}`);
  if (transparent) notes.push('See-through areas are now white.');
  if (plan.enlarged) notes.push('The picture was enlarged. This does not add detail, so it may look soft.');
  if (info.animated) notes.push('Only the first frame of the animation was kept.');
  notes.push('Hidden photo details such as the date and location were not copied.');
  return { bytes: blob, type, changes, notes };
}

/** Makes a fixed copy. The original File is never changed. */
export async function fixFile(file, diagnosis, options = {}) {
  const { info, problems, rules } = diagnosis;
  const codes = problems.filter((p) => p.fix).map((p) => p.code);
  if (!codes.length) throw new FixError('There is nothing here that can be fixed safely.');
  let out;
  if (TYPES[info.type].image && codes.some((c) => c !== 'wrong-extension')) out = await fixImage(file, diagnosis, options);
  else if (info.type === 'csv' && codes.some((c) => c !== 'wrong-extension')) {
    const r = fixCsv(new Uint8Array(await file.arrayBuffer()), rules, options);
    const changes = [];
    if (codes.includes('wrong-encoding')) changes.push('Saved the text as UTF-8');
    if (codes.includes('has-bom')) changes.push('Removed the hidden marker at the start');
    if (codes.includes('no-bom')) changes.push('Added the UTF-8 marker at the start');
    if (codes.includes('wrong-delimiter')) changes.push('Changed the column separator. Every value was compared and is the same');
    for (const { from, to } of r.renamed) changes.push(`Renamed the heading "${from}" to "${to}"`);
    out = { bytes: r.bytes, type: 'csv', delimiter: r.delimiter, changes, notes: [], csv: { changed: r.changed, changedCount: r.changedCount, rowCount: r.rowCount } };
  } else if (['xlsx', 'xls'].includes(info.type) && problems.some((p) => p.fix === CONVERT)) out = await convertWorkbook(file, rules, options);
  else if (info.type === 'pdf' && codes.includes('too-large')) out = await shrinkPdf(file, info, rules, options);
  else out = { bytes: file, type: info.type, changes: [], notes: ['Only the name changed. The content is the same.'] };
  const name = fixedName(file.name, out.type);
  if (codes.includes('wrong-extension')) out.changes.unshift(`Renamed to ${name}`);
  const fixed = new File([out.bytes], name, { type: TYPES[out.type].mime });
  // The separator of the copy is known here, so it is not guessed again.
  const after = await inspect(fixed, rules, out.delimiter ? { delimiter: out.delimiter } : {});
  return { file: fixed, original: file, changes: out.changes, notes: out.notes, csv: out.csv || null, sheet: out.sheet || null, diagnosis: after };
}
