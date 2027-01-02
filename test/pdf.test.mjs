// Shrinking scanned PDFs, in Chrome. The test PDFs are built here from the sample pictures.
import test from 'node:test';
import assert from 'node:assert/strict';
import { inflateSync } from 'node:zlib';
import { PDFDocument, PDFName, PDFRawStream, StandardFonts } from 'pdf-lib';
import { base, buffer, open } from './helpers.mjs';
import { pdf } from '../scripts/bytes.mjs';
import { diagnose } from '../src/diagnose.js';

// pdf-lib reads a JPEG from the start of the memory block behind the bytes it is given. A Buffer from Node
// can sit anywhere inside a shared block, so each picture is handed over as a copy that starts its own block.
const jpeg = (name, extra = []) => Uint8Array.from([...buffer(name), ...extra]);

async function scanned({ pages = 3, objectStreams = false, sign = false, picture = 'holiday.jpg' } = {}) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const image = await doc.embedJpg(jpeg(picture));
  for (let i = 1; i <= pages; i++) {
    const page = doc.addPage([595, 842]);
    // Each page gets its own copy of the picture, as a scanner would make.
    page.drawImage(i === 1 ? image : await doc.embedJpg(jpeg(picture, [i])), { x: 0, y: 200, width: 595, height: 397 });
    page.drawText(`Invoice 00${i}`, { x: 50, y: 100, size: 12, font });
  }
  if (sign) doc.context.register(doc.context.obj({ Type: 'Sig', ByteRange: [0, 10, 20, 30] }));
  return Buffer.from(await doc.save({ useObjectStreams: objectStreams }));
}

/** What is inside a PDF: pages, pictures, and the text drawn on the pages. */
async function describe(bytes) {
  const doc = await PDFDocument.load(bytes);
  const pictures = [], drawn = [];
  for (const [, object] of doc.context.enumerateIndirectObjects()) {
    if (!(object instanceof PDFRawStream)) continue;
    if (object.dict.get(PDFName.of('Subtype')) === PDFName.of('Image')) {
      pictures.push({ width: object.dict.get(PDFName.of('Width')).asNumber(), height: object.dict.get(PDFName.of('Height')).asNumber(), size: object.contents.length, jpeg: object.contents[0] === 0xff && object.contents[1] === 0xd8, space: String(object.dict.get(PDFName.of('ColorSpace'))) });
    } else if (object.dict.get(PDFName.of('Filter')) === PDFName.of('FlateDecode') && !object.dict.has(PDFName.of('Type'))) {
      try { drawn.push(inflateSync(object.contents).toString('latin1')); } catch { /* not page content */ }
    }
  }
  const hex = (s) => Buffer.from(s).toString('hex').toUpperCase();
  return { pages: doc.getPageCount(), pictures, hasText: (s) => drawn.some((d) => d.includes(hex(s))), sizes: doc.getPages().map((p) => [p.getWidth(), p.getHeight()]) };
}

const shrink = (page, bytes, rules, options = { pdfScript: 'dist/uploadwhy-pdf.js' }) => page.evaluate(async ([bytes, rules, options]) => {
  const file = new File([new Uint8Array(bytes)], 'scan.pdf');
  const d = await Uploadwhy.inspect(file, rules, options);
  const first = d.problems.find((p) => p.code === 'too-large');
  if (!d.canFix) return { canFix: false, codes: d.problems.map((p) => p.code), advice: first?.advice };
  try {
    const r = await Uploadwhy.fixFile(file, d, options);
    const out = new Uint8Array(await r.file.arrayBuffer());
    const same = new Uint8Array(await file.arrayBuffer()).every((v, i) => v === bytes[i]);
    return { canFix: true, fix: first.fix, name: r.file.name, mime: r.file.type, bytes: [...out], left: r.diagnosis.problems.map((p) => p.code), changes: r.changes, notes: r.notes, same };
  } catch (e) { return { canFix: true, error: e.message }; }
}, [[...bytes], rules, options]);

// One test for each case, so that a slow machine has the full time limit for each.
for (const objectStreams of [false, true]) {
  for (const maxKB of [1500, 600]) {
    test(`a scanned PDF is brought under ${maxKB} KB and keeps its pages and text${objectStreams ? ', with object streams' : ''}`, async () => {
      const page = await open();
      const original = await scanned({ objectStreams });
      const before = await describe(original);
      assert.ok(original.length > 2.4e6 && before.pictures.length === 3);
      const r = await shrink(page, original, { types: ['pdf'], maxKB });
      assert.equal(r.error, undefined);
      assert.deepEqual([r.fix, r.name, r.mime, r.left, r.same], ['Compress the pictures inside it', 'scan-fixed.pdf', 'application/pdf', [], true]);
      assert.ok(r.bytes.length <= maxKB * 1000, `${r.bytes.length} over ${maxKB} KB`);
      const after = await describe(Buffer.from(r.bytes));
      assert.deepEqual([after.pages, after.sizes], [3, before.sizes]);
      assert.equal(after.pictures.length, 3);
      for (const p of after.pictures) {
        assert.ok(p.jpeg && p.size < 848663 && p.space === '/DeviceRGB');
        assert.ok(Math.abs(p.width / p.height - 1.5) < 0.01 && p.width <= 1800 && p.width >= 900, `${p.width} x ${p.height}`);
      }
      for (const n of [1, 2, 3]) assert.ok(after.hasText(`Invoice 00${n}`), 'the text on the page is still there');
      assert.match(r.changes.join(' '), /Saved all 3 pictures inside it again at lower quality.*Still 3 pages/);
      // The pictures still open, and still show the same scene.
      const ok = await page.evaluate(async (bytes) => {
        const b = new Uint8Array(bytes);
        let at = -1, n = 0;
        for (let i = 0; i < b.length - 2; i++) if (b[i] === 0xff && b[i + 1] === 0xd8 && b[i + 2] === 0xff) { at = i; n++; }
        const bmp = await createImageBitmap(new Blob([b.subarray(at)], { type: 'image/jpeg' }));
        const x = new OffscreenCanvas(bmp.width, bmp.height).getContext('2d');
        x.drawImage(bmp, 0, 0);
        const sky = x.getImageData(5, 5, 1, 1).data, hill = x.getImageData(5, bmp.height - 5, 1, 1).data;
        return [n, sky[2] > 150, hill[2] < 110];
      }, r.bytes);
      assert.deepEqual(ok, [3, true, true]);
      assert.deepEqual(page.problems, []);
      await page.close();
    });
  }
}

test('quality is lowered before pixel size, and only as far as needed', async () => {
  const page = await open();
  const original = await scanned({ pages: 1 });
  const gentle = await describe(Buffer.from((await shrink(page, original, { maxKB: 700 })).bytes));
  assert.equal(gentle.pictures[0].width, 1800, 'a gentle limit keeps every pixel');
  const hard = await shrink(page, original, { maxKB: 40 });
  const small = await describe(Buffer.from(hard.bytes));
  assert.ok(small.pictures[0].width < 1800 && hard.bytes.length <= 40 * 1024);
  assert.match(hard.changes[0], /at \d+% of the pixel size/);
  await page.close();
});

test('a PDF that is only loosely packed is made smaller without touching a picture', async () => {
  const page = await open();
  const doc = await PDFDocument.create();
  doc.addPage([595, 842]).drawImage(await doc.embedJpg(jpeg('passport.jpg')), { x: 0, y: 0, width: 300, height: 233 });
  for (let i = 0; i < 4000; i++) doc.context.register(doc.context.obj({ Kind: 'Filler', Text: 'the same words again and again', At: i }));
  const original = Buffer.from(await doc.save({ useObjectStreams: false }));
  const r = await shrink(page, original, { maxKB: Math.round(original.length / 1024 / 2) });
  assert.match(r.changes[0], /Packed the file more tightly\. No picture was changed/);
  assert.deepEqual((await describe(Buffer.from(r.bytes))).pictures.map((p) => p.size), [buffer('passport.jpg').length]);
  await page.close();
});

test('it says no when the limit cannot be reached, and when there is nothing to compress', async () => {
  const page = await open();
  const impossible = await shrink(page, await scanned({ pages: 2 }), { maxKB: 8 });
  assert.match(impossible.error, /cannot be made small enough without making the pages hard to read/);

  const textOnly = await PDFDocument.create();
  const font = await textOnly.embedFont(StandardFonts.Helvetica);
  for (let i = 0; i < 40; i++) textOnly.addPage([595, 842]).drawText(`Page ${i} `.repeat(300), { x: 10, y: 800, size: 6, font, maxWidth: 570 });
  const words = await shrink(page, Buffer.from(await textOnly.save({ useObjectStreams: false })), { maxKB: 5 });
  assert.deepEqual([words.canFix, words.codes], [false, ['too-large']]);
  assert.match(words.advice, /no scanned pages or photos to compress/);

  const signed = await shrink(page, await scanned({ pages: 1, sign: true }), { maxKB: 300 });
  assert.equal(signed.canFix, false);
  assert.match(signed.advice, /digitally signed.*would break the signature/);

  const mention = Buffer.concat([buffer('locked.pdf'), Buffer.from('\n% /DCTDecode\n'), Buffer.alloc(4096, 32), Buffer.from('\n%%EOF\n')]);
  const locked = await shrink(page, mention, { maxKB: 1 });
  assert.deepEqual([locked.canFix, locked.codes], [false, ['locked', 'too-large']]);

  // Says it holds a JPEG, but the file is not a real PDF inside.
  const fake = Buffer.concat([Buffer.from('%PDF-1.4\n1 0 obj << /Filter /DCTDecode >> endobj\n'), Buffer.alloc(9000, 65), Buffer.from('\n%%EOF\n')]);
  const unreadable = await shrink(page, fake, { maxKB: 1 });
  assert.match(unreadable.error, /could not be read well enough|stored in a way that cannot be compressed/);
  assert.deepEqual(page.problems, []);
  await page.close();
});

test('the diagnosis alone decides what is offered', () => {
  const body = pdf('x');
  const make = (extra) => new Uint8Array(Buffer.concat([body.subarray(0, body.length - 6), Buffer.alloc(3000, 32), Buffer.from(`\n% ${extra}\n%%EOF\n`)]));
  const offer = (extra, options = { pdfTool: true }) => diagnose(make(extra), 'a.pdf', { maxKB: 1 }, options).problems.find((p) => p.code === 'too-large');
  assert.equal(offer('').fix, null);
  assert.match(offer('').advice, /no scanned pages or photos/);
  assert.equal(offer('/Filter /DCTDecode').fix, 'Compress the pictures inside it');
  assert.equal(offer('/Filter /DCTDecode /ByteRange [0 1 2 3]').fix, null);
  assert.equal(offer('/Filter /DCTDecode', {}).fix, null, 'not offered unless the PDF part is there');
  assert.match(offer('/Filter /DCTDecode', {}).advice, /^Export the PDF again/);
  assert.ok(diagnose(make('/Filter /DCTDecode'), 'a.pdf', { maxKB: 100 }, { pdfTool: true }).ok);
});

test('the PDF script is fetched only when a PDF is shrunk, and never with file data', async () => {
  const page = await open();
  const pdfRequests = () => page.requests.filter((r) => r.url().endsWith('uploadwhy-pdf.js'));
  await page.click('#samples-box summary');
  await page.locator('#samples button', { hasText: 'locked.pdf' }).click();
  await page.locator('#panel .meta b', { hasText: 'locked.pdf' }).waitFor();
  await page.locator('#samples button', { hasText: 'scan.pdf' }).click();
  await page.locator('#fix').waitFor();
  assert.equal(pdfRequests().length, 0, 'looking at a PDF loads nothing');
  await page.locator('#fix').click();
  await page.locator('#panel a[download]').waitFor();
  assert.equal(await page.locator('.result h3').textContent(), 'The fixed copy meets the rules');
  assert.match(await page.locator('.result').textContent(), /Saved all 2 pictures inside it again.*Still 2 pages.*check that every page is still easy to read/);
  const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#panel a[download]').click()]);
  assert.equal(download.suggestedFilename(), 'scan-fixed.pdf');
  await page.locator('#fix').click();
  await page.locator('#fix:not([disabled])').waitFor();
  assert.equal(pdfRequests().length, 1, 'the script is loaded once');
  for (const r of page.requests) {
    assert.equal(r.method(), 'GET');
    assert.equal(r.postData(), null);
    assert.ok(r.url().startsWith(base) || r.url().startsWith('blob:'), r.url());
  }
  assert.deepEqual(page.problems, []);
  await page.close();
});

test('nothing is offered or loaded unless the site names the PDF script', async () => {
  const page = await open('widget.html');
  const original = await scanned({ pages: 1, picture: 'passport.jpg' });
  const rules = { maxKB: 10 };
  const off = await shrink(page, original, rules, {});
  assert.deepEqual([off.canFix, off.codes], [false, ['too-large']]);
  assert.match(off.advice, /^Export the PDF again/);
  const missing = await shrink(page, original, rules, { pdfScript: 'dist/not-here.js' });
  assert.match(missing.error, /part of this tool that shrinks PDFs could not be loaded/);
  assert.equal(page.requests.filter((r) => r.url().endsWith('uploadwhy-pdf.js')).length, 0);
  const retry = await shrink(page, original, rules);
  assert.equal(retry.error, undefined, 'a later try with the right address works');
  assert.ok(retry.bytes.length <= 10 * 1024);
  // Once the PDF part is on the page, no address is needed.
  assert.equal((await shrink(page, original, rules, {})).canFix, true);
  assert.equal(page.problems.filter((p) => !/404|Failed to load resource/.test(p)).length, 0);
  await page.close();
});

test('in the widget the smaller PDF replaces the big one in the form', async () => {
  const page = await open('widget.html');
  const original = await scanned({ pages: 1, picture: 'passport.jpg' });
  const r = await page.evaluate(async (bytes) => {
    const input = Object.assign(document.createElement('input'), { type: 'file' });
    input.dataset.uploadwhy = '{"types":["pdf"],"maxKB":10}';
    input.dataset.uploadwhyPdf = 'dist/uploadwhy-pdf.js';
    document.querySelector('main').append(input);
    Uploadwhy.attachAll();
    const dt = new DataTransfer();
    dt.items.add(new File([new Uint8Array(bytes)], 'form.pdf'));
    input.files = dt.files;
    const checked = new Promise((r) => input.addEventListener('uploadwhy:checked', r, { once: true }));
    input.dispatchEvent(new Event('change'));
    await checked;
    await new Promise((r) => setTimeout(r));
    const root = input.nextSibling.firstChild.shadowRoot;
    root.querySelector('#fix').click();
    while (!root.querySelector('.actions')) await new Promise((r) => setTimeout(r, 10));
    root.querySelector('.actions button').click();
    return [input.files[0].name, input.files[0].size, bytes.length];
  }, [...original]);
  assert.equal(r[0], 'form-fixed.pdf');
  assert.ok(r[1] <= 10 * 1024 && r[2] > 10 * 1024);
  assert.equal(page.requests.filter((q) => q.url().endsWith('dist/uploadwhy-pdf.js')).length, 1);
  await page.close();
});
