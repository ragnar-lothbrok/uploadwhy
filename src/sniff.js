// Works out what a file really is from its bytes. The name is never trusted here.

export const TYPES = {
  jpg: { label: 'JPG image', exts: ['jpg', 'jpeg', 'jfif', 'jpe'], mime: 'image/jpeg', image: true },
  png: { label: 'PNG image', exts: ['png'], mime: 'image/png', image: true },
  webp: { label: 'WebP image', exts: ['webp'], mime: 'image/webp', image: true },
  gif: { label: 'GIF image', exts: ['gif'], mime: 'image/gif', image: true },
  bmp: { label: 'BMP image', exts: ['bmp', 'dib'], mime: 'image/bmp', image: true },
  tiff: { label: 'TIFF image', exts: ['tif', 'tiff'], mime: 'image/tiff', image: true },
  heic: { label: 'HEIC photo', exts: ['heic', 'heif', 'hif'], mime: 'image/heic', image: true },
  avif: { label: 'AVIF image', exts: ['avif'], mime: 'image/avif', image: true },
  svg: { label: 'SVG drawing', exts: ['svg'], mime: 'image/svg+xml' },
  pdf: { label: 'PDF', exts: ['pdf'], mime: 'application/pdf' },
  csv: { label: 'CSV file', exts: ['csv', 'tsv'], mime: 'text/csv' },
  txt: { label: 'text file', exts: ['txt', 'text', 'md', 'log'], mime: 'text/plain' },
  json: { label: 'JSON file', exts: ['json'], mime: 'application/json' },
  html: { label: 'web page', exts: ['html', 'htm'], mime: 'text/html' },
  xlsx: { label: 'Excel workbook', exts: ['xlsx', 'xlsm', 'xltx'], mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' },
  xls: { label: 'older Excel workbook', exts: ['xls'], mime: 'application/vnd.ms-excel' },
  docx: { label: 'Word document', exts: ['docx', 'docm', 'dotx'], mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' },
  doc: { label: 'older Word document', exts: ['doc'], mime: 'application/msword' },
  pptx: { label: 'PowerPoint file', exts: ['pptx', 'pptm', 'ppsx'], mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' },
  ppt: { label: 'older PowerPoint file', exts: ['ppt', 'pps'], mime: 'application/vnd.ms-powerpoint' },
  zip: { label: 'ZIP archive', exts: ['zip'], mime: 'application/zip' },
  mp4: { label: 'video', exts: ['mp4', 'mov', 'm4v', 'm4a', '3gp'], mime: 'video/mp4' },
  unknown: { label: 'file of an unknown kind', exts: [], mime: 'application/octet-stream' },
};

export function extensionOf(name) {
  const m = /\.([^.\/\\]+)$/.exec(name || '');
  return m ? m[1].toLowerCase() : '';
}

export function typeForExtension(ext) {
  const e = String(ext).toLowerCase().replace(/^\./, '');
  for (const [type, t] of Object.entries(TYPES)) if (t.exts.includes(e)) return type;
  return null;
}

const ascii = (b, from, to) => {
  let s = '';
  for (let i = Math.max(0, from); i < Math.min(to, b.length); i++) s += String.fromCharCode(b[i]);
  return s;
};
const u16be = (b, i) => (b[i] << 8) | b[i + 1];
const u32be = (b, i) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
const u16le = (b, i) => b[i] | (b[i + 1] << 8);
const u32le = (b, i) => (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24)) >>> 0;
const starts = (b, sig) => sig.every((v, i) => b[i] === v);

function indexOfAscii(b, text, from = 0, to = b.length) {
  const first = text.charCodeAt(0);
  outer: for (let i = b.indexOf(first, from); i !== -1 && i + text.length <= to; i = b.indexOf(first, i + 1)) {
    for (let j = 1; j < text.length; j++) if (b[i + j] !== text.charCodeAt(j)) continue outer;
    return i;
  }
  return -1;
}

function exifOrientation(b, start, end) {
  // start points at "Exif\0\0"
  const t = start + 6;
  const le = ascii(b, t, t + 2) === 'II';
  const r16 = le ? u16le : u16be;
  const r32 = le ? u32le : u32be;
  const ifd = t + r32(b, t + 4);
  if (ifd + 2 > end) return 1;
  const n = r16(b, ifd);
  for (let k = 0; k < n; k++) {
    const e = ifd + 2 + k * 12;
    if (e + 12 > end) break;
    if (r16(b, e) === 0x0112) {
      const v = r16(b, e + 8);
      return v >= 1 && v <= 8 ? v : 1;
    }
  }
  return 1;
}

function readJpg(b) {
  const out = { type: 'jpg', orientation: 1, truncated: true };
  let i = 2;
  while (i + 4 <= b.length) {
    if (b[i] !== 0xff) break;
    const m = b[i + 1];
    if (m === 0xff) { i++; continue; }
    if (m === 0xd9) { out.truncated = !out.width; break; }
    if (m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { i += 2; continue; }
    const len = u16be(b, i + 2);
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc && i + 9 <= b.length) {
      out.components = b[i + 9];
      out.height = u16be(b, i + 5);
      out.width = u16be(b, i + 7);
    }
    if (m === 0xe1 && ascii(b, i + 4, i + 8) === 'Exif') out.orientation = exifOrientation(b, i + 4, Math.min(b.length, i + 2 + len));
    if (m === 0xda) {
      // Picture data. A complete file has an end marker after this point.
      for (let j = b.indexOf(0xff, i + 2 + len); j !== -1; j = b.indexOf(0xff, j + 1)) {
        if (b[j + 1] === 0xd9) { out.truncated = false; break; }
      }
      break;
    }
    i += 2 + len;
  }
  return out;
}

function readPng(b) {
  const out = { type: 'png', truncated: true };
  if (b.length >= 24) { out.width = u32be(b, 16); out.height = u32be(b, 20); }
  for (let i = 8; i + 12 <= b.length;) {
    const len = u32be(b, i);
    const kind = ascii(b, i + 4, i + 8);
    if (kind === 'acTL') out.animated = true;
    if (i + 12 + len > b.length) break;
    if (kind === 'IEND') { out.truncated = false; break; }
    i += 12 + len;
  }
  return out;
}

function readGif(b) {
  const out = { type: 'gif', width: u16le(b, 6), height: u16le(b, 8), truncated: true };
  let i = 13 + (b[10] & 0x80 ? 3 * (2 << (b[10] & 7)) : 0);
  let frames = 0;
  const skipBlocks = () => { while (i < b.length && b[i]) i += b[i] + 1; i++; };
  while (i < b.length) {
    if (b[i] === 0x3b) { out.truncated = false; break; }
    if (b[i] === 0x21) { i += 2; skipBlocks(); }
    else if (b[i] === 0x2c) {
      frames++;
      i += 10 + (b[i + 9] & 0x80 ? 3 * (2 << (b[i + 9] & 7)) : 0) + 1;
      skipBlocks();
    } else break;
  }
  out.animated = frames > 1;
  return out;
}

function readWebp(b) {
  const out = { type: 'webp', truncated: u32le(b, 4) + 8 > b.length };
  const kind = ascii(b, 12, 16);
  if (kind === 'VP8 ') { out.width = u16le(b, 26) & 0x3fff; out.height = u16le(b, 28) & 0x3fff; }
  else if (kind === 'VP8L') {
    const v = u32le(b, 21);
    out.width = (v & 0x3fff) + 1; out.height = ((v >>> 14) & 0x3fff) + 1;
  } else if (kind === 'VP8X') {
    out.width = (b[24] | (b[25] << 8) | (b[26] << 16)) + 1;
    out.height = (b[27] | (b[28] << 8) | (b[29] << 16)) + 1;
    out.animated = !!(b[20] & 2);
  }
  return out;
}

function readFtyp(b) {
  const size = Math.min(u32be(b, 0), b.length);
  const brands = [ascii(b, 8, 12)];
  for (let i = 16; i + 4 <= size; i += 4) brands.push(ascii(b, i, i + 4));
  const type = brands.some((x) => x === 'avif' || x === 'avis') ? 'avif'
    : brands.some((x) => /^(hei[cxms]|hev[cxms]|mif1|msf1)$/.test(x)) ? 'heic' : 'mp4';
  const out = { type, truncated: false };
  for (let i = 0; i < b.length;) {
    if (i + 8 > b.length) { out.truncated = true; break; }
    let len = u32be(b, i);
    if (len === 0) break;
    if (len === 1) len = i + 16 <= b.length ? u32be(b, i + 8) * 2 ** 32 + u32be(b, i + 12) : Infinity;
    if (len < 8) break;
    if (i + len > b.length) { out.truncated = true; break; }
    i += len;
  }
  if (type !== 'mp4') {
    // The largest "ispe" box is the full picture; smaller ones are tiles or thumbnails.
    const limit = Math.min(b.length, 1 << 20);
    for (let i = indexOfAscii(b, 'ispe', 0, limit); i !== -1; i = indexOfAscii(b, 'ispe', i + 4, limit)) {
      const w = u32be(b, i + 8), h = u32be(b, i + 12);
      if (w * h > (out.width || 0) * (out.height || 0)) { out.width = w; out.height = h; }
    }
    // Phones store portrait photos on their side, with an "irot" box that holds quarter turns.
    const turn = indexOfAscii(b, 'irot', 0, limit);
    if (turn !== -1 && b[turn + 4] & 1) [out.width, out.height] = [out.height, out.width];
  }
  return out;
}

function readZip(b) {
  const out = { type: 'zip', truncated: true };
  const names = [];
  for (let i = b.length - 22; i >= Math.max(0, b.length - 65557); i--) {
    if (b[i] !== 0x50 || u32le(b, i) !== 0x06054b50) continue;
    out.truncated = false;
    let p = u32le(b, i + 16);
    for (let k = u16le(b, i + 10); k > 0 && names.length < 5000 && p + 46 <= b.length && u32le(b, p) === 0x02014b50; k--) {
      const nameLen = u16le(b, p + 28);
      if (u16le(b, p + 8) & 1) out.locked = true;
      names.push(ascii(b, p + 46, p + 46 + nameLen));
      p += 46 + nameLen + u16le(b, p + 30) + u16le(b, p + 32);
    }
    break;
  }
  const has = (dir) => (names.length ? names.some((n) => n.startsWith(dir)) : indexOfAscii(b, dir) !== -1);
  if (names.includes('[Content_Types].xml') || indexOfAscii(b, '[Content_Types].xml', 0, 1 << 16) !== -1) {
    out.type = has('xl/') ? 'xlsx' : has('word/') ? 'docx' : has('ppt/') ? 'pptx' : 'zip';
  }
  return out;
}

function readOle(b) {
  const wide = (s) => [...s].map((c) => c + '\0').join('');
  const has = (s) => indexOfAscii(b, wide(s)) !== -1;
  if (has('EncryptedPackage')) return { type: 'xlsx', officeLocked: true, locked: true };
  if (has('WordDocument')) return { type: 'doc' };
  if (has('PowerPoint Document')) return { type: 'ppt' };
  if (has('Workbook') || has('Book')) return { type: 'xls' };
  return { type: 'unknown' };
}

function readPdf(b) {
  const tail = ascii(b, b.length - 2048, b.length);
  const out = { type: 'pdf', truncated: !tail.includes('%%EOF') };
  // Encryption is declared in the trailer, which is always readable.
  for (let i = indexOfAscii(b, '/Encrypt'); i !== -1; i = indexOfAscii(b, '/Encrypt', i + 8)) {
    if (/^\/Encrypt\s*(\d+\s+\d+\s+R|<<)/.test(ascii(b, i, i + 40))) { out.locked = true; break; }
  }
  // Scanned pages are stored as JPEG pictures. A signature covers exact bytes, so a signed file must not be rewritten.
  out.pictures = indexOfAscii(b, '/DCTDecode') !== -1;
  out.signed = indexOfAscii(b, '/ByteRange') !== -1;
  return out;
}

/** Text encoding guess. Only a byte order mark or valid UTF-8 is firm evidence. */
export function guessEncoding(b) {
  if (starts(b, [0xef, 0xbb, 0xbf])) return { encoding: 'utf-8', bom: true, sure: true };
  if (starts(b, [0xff, 0xfe])) return { encoding: 'utf-16le', bom: true, sure: true };
  if (starts(b, [0xfe, 0xff])) return { encoding: 'utf-16be', bom: true, sure: true };
  const n = Math.min(b.length, 8192) & ~1;
  let even = 0, odd = 0;
  for (let i = 0; i < n; i += 2) { if (!b[i]) even++; if (!b[i + 1]) odd++; }
  const half = n / 2;
  if (half && odd / half > 0.4 && even / half < 0.05) return { encoding: 'utf-16le', bom: false, sure: false };
  if (half && even / half > 0.4 && odd / half < 0.05) return { encoding: 'utf-16be', bom: false, sure: false };
  if (even + odd) return null;
  let controls = 0;
  for (let i = 0; i < n; i++) if (b[i] < 32 && b[i] !== 9 && b[i] !== 10 && b[i] !== 13 && b[i] !== 12 && b[i] !== 27) controls++;
  if (n && controls / n > 0.01) return null;
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(b);
    return { encoding: 'utf-8', bom: false, sure: true };
  } catch {
    return { encoding: 'windows-1252', bom: false, sure: false };
  }
}

/** Returns { type, truncated, locked, width, height, orientation, animated, text } */
export function sniff(b) {
  if (!b.length) return { type: 'unknown', empty: true };
  if (starts(b, [0xff, 0xd8, 0xff])) return readJpg(b);
  if (starts(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return readPng(b);
  if (/^GIF8[79]a/.test(ascii(b, 0, 6))) return readGif(b);
  if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 12) === 'WEBP') return readWebp(b);
  if (ascii(b, 0, 2) === 'BM' && b.length > 26 && u32le(b, 6) === 0 && u32le(b, 10) < b.length) {
    return { type: 'bmp', width: u32le(b, 18), height: Math.abs(u32le(b, 22) | 0) };
  }
  if (starts(b, [0x49, 0x49, 0x2a, 0]) || starts(b, [0x4d, 0x4d, 0, 0x2a])) return { type: 'tiff' };
  if (ascii(b, 4, 8) === 'ftyp') return readFtyp(b);
  if (indexOfAscii(b, '%PDF-', 0, 1024) !== -1) return readPdf(b);
  if (starts(b, [0x50, 0x4b, 3, 4]) || starts(b, [0x50, 0x4b, 5, 6])) return readZip(b);
  if (starts(b, [0xd0, 0xcf, 0x11, 0xe0])) return readOle(b);
  const text = guessEncoding(b);
  if (!text) return { type: 'unknown' };
  const head = new TextDecoder(text.encoding).decode(b.subarray(0, 4096)).trimStart();
  if (/^(<!doctype html|<html)/i.test(head)) return { type: 'html', text };
  if (/^(<\?xml[^]*?)?(<!--[^]*?-->\s*)?(<!doctype svg[^>]*>\s*)?<svg[\s>]/i.test(head)) return { type: 'svg', text };
  if (/^[{[]/.test(head) && b.length < 5e6) {
    try { JSON.parse(new TextDecoder(text.encoding).decode(b)); return { type: 'json', text }; } catch { /* plain text */ }
  }
  return { type: 'txt', text };
}
