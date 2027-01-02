// HEIC photos, opened with the video decoder of the browser. The last test needs a computer that can decode HEVC.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buffer, open, opensHeic } from './helpers.mjs';
import { codecName, readHeic } from '../src/heic.js';

// A drawn landscape, 1280 by 960, stored as tiles on its side with a note to turn it. Made on a Mac.
const tiled = readFileSync(new URL('files/tiles.heic', import.meta.url));

test('the boxes of a small and of a tiled, turned photo are read', () => {
  const small = readHeic(new Uint8Array(buffer('iphone-photo.jpg')));
  assert.deepEqual([small.width, small.height, small.tiles.length, small.turns, codecName(small.config)], [480, 640, 1, 0, 'hvc1.3.e.L90.b0']);
  const big = readHeic(new Uint8Array(tiled));
  assert.deepEqual([big.width, big.height, big.columns, big.rows, big.tileWidth, big.tileHeight, big.turns], [1280, 960, 3, 2, 512, 512, 3]);
  assert.equal(big.data.length, 6);
  assert.ok(big.data.every((d) => d.length > 100));
});

test('a HEIC that is cut off or nonsense gives no picture and no crash', () => {
  for (const n of [12, 40, 200, 400, 600]) {
    const r = (() => { try { return readHeic(new Uint8Array(tiled).subarray(0, n)); } catch (e) { return e; } })();
    assert.ok(r === null || r instanceof RangeError || r instanceof TypeError, `${n}: ${r}`);
  }
  assert.equal(readHeic(new Uint8Array(500)), null);
});

test('a HEIC photo becomes a JPG, the right way up and in the right colours', async (t) => {
  const page = await open();
  if (!await opensHeic(page)) { await page.close(); return t.skip('this computer cannot decode HEVC'); }
  const r = await page.evaluate(async (bytes) => {
    const file = new File([new Uint8Array(bytes)], 'IMG_0001.HEIC');
    const d = await Uploadwhy.inspect(file, { types: ['jpg'], maxKB: 300 });
    const out = await Uploadwhy.fixFile(file, d);
    const bmp = await createImageBitmap(out.file);
    const x = new OffscreenCanvas(bmp.width, bmp.height).getContext('2d');
    x.drawImage(bmp, 0, 0);
    const at = (px, py) => [...x.getImageData(px, py, 1, 1).data.slice(0, 3)];
    return { name: out.file.name, ok: out.diagnosis.ok, size: [bmp.width, bmp.height], sky: at(20, 20), sun: at(691, 384), ground: at(480, 1270), changes: out.changes };
  }, [...tiled]);
  assert.deepEqual([r.name, r.ok, r.size], ['IMG_0001.jpg', true, [960, 1280]]);
  const near = (a, b) => a.every((v, i) => Math.abs(v - b[i]) < 14);
  assert.ok(near(r.sky, [93, 144, 217]), `sky ${r.sky}`);
  assert.ok(near(r.sun, [255, 233, 168]), `sun ${r.sun}`);
  assert.ok(near(r.ground, [39, 65, 58]), `ground ${r.ground}`);
  assert.match(r.changes[0], /Converted from HEIC/);
  assert.deepEqual(page.problems, []);
  await page.close();
});
