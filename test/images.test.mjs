import test from 'node:test';
import assert from 'node:assert/strict';
import { buffer, open } from './helpers.mjs';
import { png } from '../scripts/bytes.mjs';

/** Fixes a file with the bundled script and reports what came out. */
const fix = (page, bytes, name, rules, options = {}) => page.evaluate(async ([bytes, name, rules, options]) => {
  const file = new File([new Uint8Array(bytes)], name);
  const d = await Uploadwhy.inspect(file, rules);
  if (!d.canFix) return { canFix: false, codes: d.problems.map((p) => p.code) };
  try {
    const r = await Uploadwhy.fixFile(file, d, options);
    const same = new Uint8Array(await file.arrayBuffer()).every((v, i) => v === bytes[i]);
    const out = { canFix: true, name: r.file.name, mime: r.file.type, size: r.file.size, info: r.diagnosis.info, left: r.diagnosis.problems.map((p) => p.code), changes: r.changes, notes: r.notes, same };
    if (r.diagnosis.info.width) {
      const b = await createImageBitmap(r.file);
      const x = new OffscreenCanvas(b.width, b.height).getContext('2d');
      x.drawImage(b, 0, 0);
      const px = (a, c) => [...x.getImageData(Math.floor(a * (b.width - 1)), Math.floor(c * (b.height - 1)), 1, 1).data];
      out.corners = [px(0, 0), px(1, 0), px(0, 1), px(1, 1)];
      out.centre = px(0.5, 0.5);
    }
    return out;
  } catch (e) { return { error: e.message }; }
}, [[...bytes], name, rules, options]);
const near = (a, b, t = 40) => a.slice(0, 3).every((v, i) => Math.abs(v - b[i]) < t);

test('images land inside the size and pixel rules', async () => {
  const page = await open();
  for (const [name, rules] of [
    ['holiday.jpg', { types: ['jpg'], maxKB: 500 }], ['holiday.jpg', { types: ['jpg'], minKB: 20, maxKB: 50 }],
    ['holiday.jpg', { types: ['jpg'], minKB: 80, maxKB: 100, image: { width: 600, height: 400 } }],
    ['passport.jpg', { types: ['jpg'], minKB: 20, maxKB: 100, image: { width: 413, height: 531 } }],
    ['passport.jpg', { types: ['jpg'], minKB: 60, maxKB: 90 }],
    ['signature.png', { types: ['png'], maxKB: 2 }], ['holiday.jpg', { types: ['webp'], maxKB: 80 }]]) {
    const r = await fix(page, buffer(name), name, rules);
    assert.deepEqual(r.left, [], `${name} ${JSON.stringify(rules)} ${JSON.stringify(r)}`);
    assert.ok(r.same, 'original unchanged');
    if (rules.maxKB) assert.ok(r.size <= rules.maxKB * 1024);
    if (rules.minKB) assert.ok(r.size >= rules.minKB * 1024);
  }
  const impossible = await fix(page, buffer('holiday.jpg'), 'h.jpg', { types: ['jpg'], maxKB: 5, image: { minWidth: 1800 } });
  assert.match(impossible.error, /could not be saved within the size limits/);
  assert.deepEqual(page.problems, []);
  await page.close();
});

test('convert, rotate, border, crop and rename', async () => {
  const page = await open();
  const conv = await fix(page, png(60, 40, (x) => (x < 30 ? [200, 0, 0, 255] : [0, 0, 0, 0])), 'a.png', { types: ['jpg'] });
  assert.deepEqual([conv.name, conv.mime, conv.info.type], ['a.jpg', 'image/jpeg', 'jpg']);
  assert.ok(near(conv.corners[1], [255, 255, 255]), 'transparent becomes white');
  assert.ok(conv.notes.some((n) => /white/.test(n)));

  const turned = await fix(page, buffer('sideways.jpg'), 's.jpg', { types: ['jpg'] });
  assert.deepEqual([turned.info.width, turned.info.height, turned.info.orientation, turned.left], [480, 640, 1, []]);
  assert.ok(turned.corners[0][2] > 150 && turned.corners[2][2] < 100, 'sky on top, hill at the bottom');

  const exact = { types: ['png'], image: { width: 100, height: 200 } };
  const pic = png(100, 100, (x) => (x < 20 || x >= 80 ? [255, 0, 0, 255] : [0, 0, 255, 255]));
  const pad = await fix(page, pic, 'a.png', exact, { mode: 'pad' });
  assert.ok(near(pad.corners[0], [255, 255, 255]) && near(pad.centre, [0, 0, 255]));
  const crop = await fix(page, pic, 'a.png', exact, { mode: 'crop' });
  assert.ok(near(crop.corners[0], [0, 0, 255]), 'edges trimmed');

  const renamed = await fix(page, buffer('logo.jpg'), 'logo.jpg', { types: ['jpg', 'png'] });
  assert.deepEqual([renamed.name, renamed.size, renamed.left], ['logo.png', buffer('logo.jpg').length, []]);
  await page.close();
});
