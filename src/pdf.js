// Makes a PDF smaller by saving the JPEG pictures inside it again. Text, links and forms are left alone.
// This is a separate script, loaded only when someone asks to shrink a PDF, because it carries the pdf-lib library.
import { PDFArray, PDFDocument, PDFName, PDFNumber, PDFRawStream } from 'pdf-lib';
import { sniff } from './sniff.js';

// Tried in order. Quality drops before pixel size does. It never goes below half the pixel size,
// so that a normal scan stays readable.
const LEVELS = [[1, 0.82], [1, 0.68], [1, 0.55], [0.8, 0.6], [0.65, 0.55], [0.5, 0.5]];
const N = (name) => PDFName.of(name);

function fail(reason) {
  return Object.assign(new Error(reason), { reason });
}

/** Finds the pictures that can safely be saved again: plain grey or colour JPEGs. */
function findPictures(doc) {
  const found = [];
  for (const [ref, object] of doc.context.enumerateIndirectObjects()) {
    if (!(object instanceof PDFRawStream)) continue;
    const { dict } = object;
    if (dict.lookup(N('Subtype')) !== N('Image') || dict.has(N('Decode')) || dict.has(N('ImageMask'))) continue;
    const filter = dict.lookup(N('Filter'));
    const only = filter instanceof PDFArray ? (filter.size() === 1 ? filter.lookup(0) : null) : filter;
    if (only !== N('DCTDecode')) continue;
    if (!plainColours(dict)) continue;
    const jpeg = object.contents;
    const info = sniff(jpeg);
    // Four-colour print pictures and pictures with a rotation note are left as they are.
    if (info.type !== 'jpg' || info.truncated || ![1, 3].includes(info.components) || info.orientation !== 1) continue;
    if (info.width < 64 || info.height < 64 || jpeg.length < 4096) continue;
    found.push({ ref, object, jpeg });
  }
  return found;
}

/**
 * True when the browser shows the colours of this picture as the PDF does. Ink colours such as Separation,
 * palettes and Lab would come out wrong, because the copy is always saved as plain red, green and blue.
 */
function plainColours(dict) {
  const space = dict.lookup(N('ColorSpace'));
  const kind = space instanceof PDFArray ? space.lookup(0) : space;
  return ['DeviceGray', 'DeviceRGB', 'CalGray', 'CalRGB', 'ICCBased'].some((k) => kind === N(k))
    // A list of see-through colours, and a note on how the JPEG stores colour, only fit the original picture.
    && !(dict.lookup(N('Mask')) instanceof PDFArray) && !dict.has(N('DecodeParms'));
}

async function saveAgain(jpeg, scale, quality) {
  const bitmap = await createImageBitmap(new Blob([jpeg], { type: 'image/jpeg' }));
  const width = Math.max(1, Math.round(bitmap.width * scale)), height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = Object.assign(document.createElement('canvas'), { width, height });
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
  canvas.width = canvas.height = 0;
  if (!blob || blob.type !== 'image/jpeg') throw fail('unreadable');
  return { bytes: new Uint8Array(await blob.arrayBuffer()), width, height };
}

const save = (doc) => doc.save({ useObjectStreams: true, addDefaultPage: false, updateFieldAppearances: false });

/**
 * softMax is the size to aim for and hardMax the size that must not be passed, both in bytes.
 * Resolves to { bytes, pages, pictures, changed, scale, quality }.
 * Rejects with an Error whose reason is "unreadable", "no-pictures" or "not-enough".
 */
export async function shrinkPdf(bytes, { softMax, hardMax = softMax }) {
  let doc, pages, pictures, packed;
  try {
    doc = await PDFDocument.load(bytes, { updateMetadata: false });
    pages = doc.getPageCount();
    pictures = findPictures(doc);
    packed = await save(doc);
  } catch {
    throw fail('unreadable');
  }
  const done = async (out, changed, scale, quality) => {
    // The copy must open again and have every page.
    try {
      if ((await PDFDocument.load(out, { updateMetadata: false })).getPageCount() !== pages) throw new Error();
    } catch {
      throw fail('unreadable');
    }
    return { bytes: out, pages, pictures: pictures.length, changed, scale, quality };
  };
  if (packed.length <= softMax) return done(packed, 0, 1, 1);
  if (!pictures.length) throw fail('no-pictures');
  const rest = packed.length - pictures.reduce((sum, p) => sum + p.jpeg.length, 0);
  let last = null;
  for (const [scale, quality] of LEVELS) {
    let total = rest, changed = 0;
    const made = [];
    for (const p of pictures) {
      let next = null;
      try {
        next = await saveAgain(p.jpeg, scale, quality);
      } catch { /* a picture the browser cannot open stays as it is */ }
      if (next && next.bytes.length < p.jpeg.length) { made.push(next); total += next.bytes.length; changed++; } else { made.push(null); total += p.jpeg.length; }
    }
    if (!changed) continue;
    const final = scale === LEVELS.at(-1)[0] && quality === LEVELS.at(-1)[1];
    if (total > softMax && !(final && total <= hardMax)) continue;
    pictures.forEach((p, i) => {
      if (!made[i]) { doc.context.assign(p.ref, p.object); return; }
      const dict = p.object.dict.clone(doc.context);
      dict.set(N('Width'), PDFNumber.of(made[i].width));
      dict.set(N('Height'), PDFNumber.of(made[i].height));
      dict.set(N('ColorSpace'), N('DeviceRGB')); // the browser always writes three-colour JPEGs
      dict.set(N('BitsPerComponent'), PDFNumber.of(8));
      dict.set(N('Filter'), N('DCTDecode'));
      doc.context.assign(p.ref, PDFRawStream.of(dict, made[i].bytes));
    });
    const out = await save(doc);
    last = { out, changed, scale, quality };
    if (out.length <= softMax) return done(out, changed, scale, quality);
  }
  if (last && last.out.length <= hardMax) return done(last.out, last.changed, last.scale, last.quality);
  throw fail(pictures.length ? 'not-enough' : 'no-pictures');
}
