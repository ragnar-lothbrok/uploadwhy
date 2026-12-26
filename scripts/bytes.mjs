// Builders for the sample and test files. Everything here is made up.
import { createHash } from 'node:crypto';
import { crc32, deflateSync } from 'node:zlib';

export const utf16 = (text, { be = false, bom = true } = {}) => {
  const b = Buffer.from((bom ? '\ufeff' : '') + text, 'utf16le');
  return be ? b.swap16() : b;
};

/** Windows-1252, for the characters the samples use. */
export const win1252 = (text) => Buffer.from([...text].map((c) => {
  if (c === '€') return 0x80;
  if (c.charCodeAt(0) > 255) throw new Error(`No Windows-1252 byte for ${c}`);
  return c.charCodeAt(0);
}));

function chunk(kind, data) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length);
  out.write(kind, 4, 'latin1');
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}

/** RGBA PNG. paint(x, y) returns [r, g, b, a]. */
export function png(width, height, paint = () => [47, 75, 199, 255]) {
  const raw = Buffer.alloc(height * (width * 4 + 1));
  for (let y = 0, i = 0; y < height; y++) {
    raw[i++] = 0;
    for (let x = 0; x < width; x++) for (const v of paint(x, y)) raw[i++] = v;
  }
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width); head.writeUInt32BE(height, 4);
  head[8] = 8; head[9] = 6;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

/** Puts a camera rotation note (EXIF orientation) into a JPG. */
export function withOrientation(jpg, value) {
  const tiff = Buffer.from([0x4d, 0x4d, 0, 0x2a, 0, 0, 0, 8, 0, 1, 1, 0x12, 0, 3, 0, 0, 0, 1, 0, value, 0, 0, 0, 0, 0, 0]);
  const body = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiff]);
  const head = Buffer.from([0xff, 0xe1, 0, body.length + 2]);
  return Buffer.concat([jpg.subarray(0, 2), head, body, jpg.subarray(2)]);
}

/** ZIP without compression. */
export function zip(files) {
  const parts = [], central = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const data = Buffer.from(text), n = Buffer.from(name);
    const common = Buffer.alloc(26);
    common.writeUInt16LE(20); common.writeUInt16LE(0x21, 8);
    common.writeUInt32LE(crc32(data), 10); common.writeUInt32LE(data.length, 14); common.writeUInt32LE(data.length, 18);
    common.writeUInt16LE(n.length, 22);
    parts.push(Buffer.from('PK\x03\x04', 'latin1'), common, n, data);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE(offset, 10);
    central.push(Buffer.from('PK\x01\x02\x14\x00', 'latin1'), common, tail, n);
    offset += 30 + n.length + data.length;
  }
  const dir = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.write('PK\x05\x06', 'latin1');
  const n = Object.keys(files).length;
  end.writeUInt16LE(n, 8); end.writeUInt16LE(n, 10); end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, dir, end]);
}

export function xlsx(rows) {
  const xml = (s) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n${s}`;
  const cell = (v, r, c) => `<c r="${String.fromCharCode(65 + c)}${r + 1}" t="inlineStr"><is><t>${v}</t></is></c>`;
  return zip({
    '[Content_Types].xml': xml('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>'),
    '_rels/.rels': xml('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'),
    'xl/workbook.xml': xml('<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Contacts" sheetId="1" r:id="rId1"/></sheets></workbook>'),
    'xl/_rels/workbook.xml.rels': xml('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>'),
    'xl/worksheets/sheet1.xml': xml(`<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rows.map((r, i) => `<row r="${i + 1}">${r.map((v, c) => cell(v, i, c)).join('')}</row>`).join('')}</sheetData></worksheet>`),
  });
}

const md5 = (...b) => createHash('md5').update(Buffer.concat(b)).digest();
function rc4(key, data) {
  const s = Array.from({ length: 256 }, (_, i) => i);
  for (let i = 0, j = 0; i < 256; i++) { j = (j + s[i] + key[i % key.length]) & 255; [s[i], s[j]] = [s[j], s[i]]; }
  return Buffer.from(data.map(function (v) { this.i = (this.i + 1) & 255; this.j = (this.j + s[this.i]) & 255; [s[this.i], s[this.j]] = [s[this.j], s[this.i]]; return v ^ s[(s[this.i] + s[this.j]) & 255]; }, { i: 0, j: 0 }));
}
const PAD = Buffer.from('28bf4e5e4e758a4164004e56fffa01082e2e00b6d0683e802f0ca9fe6453697a', 'hex');

/** One page PDF. With a password it uses the standard 40-bit encryption from the PDF 1.4 spec. */
export function pdf(text, password) {
  let content = Buffer.from(`BT /F1 24 Tf 60 700 Td (${text}) Tj ET`);
  let extra = '';
  if (password) {
    const id = md5(Buffer.from('uploadwhy sample'));
    const pass = Buffer.concat([Buffer.from(password), PAD]).subarray(0, 32);
    const O = rc4(md5(pass).subarray(0, 5), pass);
    const P = Buffer.alloc(4); P.writeInt32LE(-4);
    const key = md5(pass, O, P, id).subarray(0, 5);
    const U = rc4(key, PAD);
    content = rc4(md5(key, Buffer.from([4, 0, 0, 0, 0])).subarray(0, 10), content);
    extra = ` /ID [<${id.toString('hex')}> <${id.toString('hex')}>] /Encrypt 6 0 R`;
    extra = [extra, `<< /Filter /Standard /V 1 /R 2 /O <${O.toString('hex')}> /U <${U.toString('hex')}> /P -4 >>`];
  }
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    Buffer.concat([Buffer.from(`<< /Length ${content.length} >>\nstream\n`), content, Buffer.from('\nendstream')]),
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>', ...(password ? [extra[1]] : [])];
  let out = Buffer.from('%PDF-1.4\n');
  const at = [];
  objects.forEach((o, i) => { at.push(out.length); out = Buffer.concat([out, Buffer.from(`${i + 1} 0 obj\n`), Buffer.from(o), Buffer.from('\nendobj\n')]); });
  const xref = out.length;
  const table = `xref\n0 ${at.length + 1}\n0000000000 65535 f \n${at.map((a) => `${String(a).padStart(10, '0')} 00000 n \n`).join('')}`;
  return Buffer.concat([out, Buffer.from(`${table}trailer\n<< /Size ${at.length + 1} /Root 1 0 R${password ? extra[0] : ''} >>\nstartxref\n${xref}\n%%EOF\n`)]);
}
