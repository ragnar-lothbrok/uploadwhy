// Choices the person makes in the panel: which part of a picture to keep, and which heading means which column.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buffer, open } from './helpers.mjs';
import { diagnose } from '../src/diagnose.js';
import { fixCsv, planImage } from '../src/fix.js';
import { readFileSync } from 'node:fs';
import { normalizeRules } from '../src/rules.js';
import { CODES, inWords } from '../src/wording.js';
import { parseCsv, scanCsv, tally } from '../src/csv.js';

const csv = (s) => new TextEncoder().encode(s);

test('a crop keeps the part that was asked for, and a border stays in the middle', () => {
  const rule = { minWidth: 100, maxWidth: 100, minHeight: 100, maxHeight: 100 };
  assert.deepEqual([0, 0.5, 1].map((at) => planImage(400, 200, rule, 'crop', 1, at).dx), [-0, -50, -100]);
  assert.deepEqual([0, 1, 7, -3].map((at) => Math.abs(planImage(200, 400, rule, 'crop', 1, at).dy)), [0, 100, 100, 0]);
  assert.equal(planImage(400, 200, rule, 'pad', 1, 0).dy, 25);
});

test('the slider moves the frame, and the copy holds that part of the picture', async () => {
  const page = await open();
  await page.locator('#panel a[download]').waitFor();
  const colours = Buffer.from(await page.evaluate(async () => {
    const c = new OffscreenCanvas(300, 100), x = c.getContext('2d');
    ['#f00', '#0f0', '#00f'].forEach((f, i) => { x.fillStyle = f; x.fillRect(i * 100, 0, 100, 100); });
    return [...new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer())];
  }));
  await page.goto(`${page.url()}#rules=${encodeURIComponent('{"types":["png"],"image":{"width":100,"height":100}}')}`);
  await page.setInputFiles('#file', { name: 'flag.png', mimeType: 'image/png', buffer: colours });
  await page.locator('#panel .meta b', { hasText: 'flag.png' }).waitFor();
  assert.equal(await page.locator('#crop-at').isVisible(), false, 'no slider for a border');
  await page.locator('input[value=crop]').check();
  const seen = [];
  for (const [at, left] of [['0', 0], ['50', 33], ['100', 67]]) {
    await page.locator('#crop-at').fill(at);
    assert.equal(Math.round(await page.evaluate(() => parseFloat(document.querySelector('#panel').shadowRoot.querySelector('.frame').style.left))), left);
    await page.locator('#fix').click();
    await page.locator('.arrive img').waitFor();
    seen.push(await page.evaluate(async () => {
      const img = document.querySelector('#panel').shadowRoot.querySelector('.arrive img');
      await img.decode();
      const x = new OffscreenCanvas(100, 100).getContext('2d');
      x.drawImage(img, 0, 0);
      return [...x.getImageData(50, 50, 1, 1).data.slice(0, 3)];
    }));
  }
  assert.deepEqual(seen, [[255, 0, 0], [0, 255, 0], [0, 0, 255]]);
  assert.deepEqual(page.problems, []);
  await page.close();
});

test('only the matched heading is renamed, and every other byte stays', () => {
  const rules = normalizeRules({ types: ['csv'], csv: { columns: ['name', 'email'] } });
  const text = '\nFull name ,"E-mail, work",city\r\n"Zoë ""Z""", zoe@example.com,007\r\n';
  const columns = { name: 'Full name', email: 'E-mail, work' };
  const d = diagnose(csv(text), 'a.csv', rules, { columns });
  assert.equal(d.canFix, true);
  assert.equal(d.problems.find((p) => p.code === 'missing-columns').fix, 'Rename "Full name" to "name", "E-mail, work" to "email"');
  const r = fixCsv(csv(text), rules, { columns });
  assert.equal(new TextDecoder().decode(r.bytes), '\nname,"email",city\r\n"Zoë ""Z""", zoe@example.com,007\r\n');
  // Together with another separator.
  const both = fixCsv(csv('Name;mail\nA;a@example.com\n'), normalizeRules({ csv: { columns: ['email'], delimiter: 'comma' } }), { columns: { email: 'mail' } });
  assert.equal(new TextDecoder().decode(both.bytes), 'Name,email\nA,a@example.com\n');
});

test('a match that makes no sense changes nothing', () => {
  const rules = { types: ['csv'], csv: { columns: ['name', 'email', 'phone'] } };
  const at = (columns, text = 'name,mail\nA,b\n') => diagnose(csv(text), 'a.csv', rules, { columns }).problems.find((p) => p.code === 'missing-columns');
  assert.equal(at({}).fix, null);
  assert.equal(at({ email: 'name' }).fix, null, 'a column the site wants is not taken away');
  assert.equal(at({ email: 'nowhere' }).fix, null);
  assert.equal(at({ email: 'mail', phone: 'mail' }).fix, 'Rename "mail" to "email"', 'one heading is used once');
  assert.match(at({ email: 'mail' }).advice, /Still missing: phone/);
  assert.equal(at({ email: 'mail' }, 'name,mail\n"A" x,b\n').fix, null, 'not with broken quotes');
});

test('columns are matched in the panel and the copy passes', async () => {
  const page = await open();
  await page.selectOption('#preset', 'csv');
  await page.setInputFiles('#file', { name: 'people.csv', mimeType: 'text/csv', buffer: Buffer.from('name,E-mail,Mobile\nAna,ana@example.com,0301234567\n') });
  await page.locator('#panel .meta b', { hasText: 'people.csv' }).waitFor();
  assert.equal(await page.locator('#fix').count(), 0);
  await page.locator('#column-0').selectOption('E-mail');
  await page.locator('#fix').waitFor();
  assert.deepEqual(await page.locator('#column-1 option').allTextContents(), ['Not in this file', 'Mobile'], 'a used heading is not offered again');
  await page.locator('#column-1').selectOption('Mobile');
  await page.getByText('"Mobile" to "phone"').waitFor();
  await page.locator('#fix').click();
  await page.locator('#panel a[download]').waitFor();
  assert.equal(await page.locator('.result h3').textContent(), 'The fixed copy meets the rules');
  assert.match(await page.locator('.changes').textContent(), /Renamed the heading "E-mail" to "email"/);
  await page.close();
});

test('a large CSV read in pieces gives the same answer as one read whole', () => {
  let text = '\uFEFFname,"note, long",n\r\n';
  for (let i = 0; i < 400; i++) text += i % 97 === 5 ? `só${i},x\r\n` : i % 50 === 7 ? '\r\n' : `"Zoë ""${i}""","line one\nline two, 東京",0${i}\r\n`;
  for (const [encoding, bytes] of [['utf-8', csv(text)], ['utf-16le', new Uint8Array(Uint16Array.from(text, (c) => c.charCodeAt(0)).buffer)]]) {
    const whole = tally().add(parseCsv(text.slice(1), ',').rows);
    for (const piece of [64, 101, 1000, 1e6]) {
      const r = scanCsv(bytes, encoding, ',', piece);
      for (const k of ['header', 'lines', 'preview', 'uneven', 'unevenCount', 'fragile']) assert.deepEqual(r[k], whole[k], `${encoding} ${piece} ${k}`);
      assert.deepEqual([r.ok, r.badQuotes, r.unterminated], [true, [], 0]);
    }
  }
  const open = scanCsv(csv(`a,b\n1,2\n"never closed,${'x'.repeat(900)}\n`), 'utf-8', ',', 100);
  assert.equal(open.unterminated, 3);
  const bad = scanCsv(csv(`a,b\n${'1,2\n'.repeat(60)}"x" y,2\n${'1,2\n'.repeat(60)}`), 'utf-8', ',', 50);
  assert.deepEqual(bad.badQuotes, [62]);
  assert.equal(scanCsv(new Uint8Array([97, 44, 98, 10, 0xff, 0x41, 10]), 'utf-8', ',', 3).ok, false);
});

test('a CSV over 25 MB is checked to the last row, and not changed', () => {
  const row = 'Ana,ana@example.com,0301234567,some words to fill the line\n';
  const n = Math.ceil((26 * 1024 * 1024) / row.length);
  const d = diagnose(csv(`name;email;phone;note\n${row.repeat(n).replaceAll(',', ';')}Ben;short\n`), 'big.csv', { types: ['csv'], csv: { delimiter: 'comma' } });
  assert.equal(d.info.csv.rowCount, n + 1);
  assert.deepEqual(d.info.csv.uneven, [{ line: n + 2, cells: 2 }]);
  assert.equal(d.canFix, false);
  assert.match(d.problems.find((p) => p.code === 'wrong-delimiter').advice, /too big to change here/);
});

test('the codes that can be reworded are the codes the README lists', () => {
  const part = readFileSync(new URL('../README.md', import.meta.url), 'utf8').split('### Problem codes')[1].split('When a file is empty')[0];
  assert.deepEqual([...part.matchAll(/^\| `([\w-]+)` \|/gm)].map((m) => m[1]).sort(), [...CODES].sort());
});

test('own wording never promises a fix that is not offered', () => {
  const d = { info: { name: 'a.jpg', size: 2048 }, rules: { maxKB: 1 } };
  const words = { 'too-large': { fix: 'We shrink it', advice: '{text} {size}' } };
  assert.deepEqual(inWords({ code: 'too-large', title: 'T', fix: null, advice: 'Ask.' }, d, words), { code: 'too-large', title: 'T', fix: null, advice: 'Ask. 2.0 KB' });
  assert.equal(inWords({ code: 'too-large', title: 'T', fix: 'Compress' }, d, words).fix, 'We shrink it');
});
