// Older Excel workbooks. The test files were written by another program, xlwt, from invented data.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { open } from './helpers.mjs';
import { openWorkbook, readSheet } from '../src/xlsx.js';
import { readStrings } from '../src/xls.js';

const file = (name) => new Uint8Array(readFileSync(new URL(`files/${name}`, import.meta.url)));

test('every kind of cell is read, with dates, hidden sheets and empty rows', async () => {
  const book = await openWorkbook(file('book.xls'));
  assert.deepEqual(book.sheets.map((s) => [s.name, s.hidden]), [['Contacts', false], ['Numbers', false], ['Hidden', true]]);
  const s = await readSheet(book);
  assert.deepEqual(s.rows, [
    ['name', 'email', 'phone', 'joined', 'called', 'at', 'share', 'active', 'total'],
    ['Zoë Müller', 'zoe@example.com', '0301234567', '2025-05-10', '2025-01-31 13:05:00', '07:08:09', '0.125', 'TRUE', ''],
    ['Łukasz 東京', 'lukasz@example.com', '007', '2025-12-01', '', '', '1234567.891', 'FALSE', '-42'],
    ['merged, "quoted"', '', '', '', '', '', '', '', ''],
  ]);
  assert.deepEqual([s.dropped, s.formulas, s.errors, s.dates, s.merged], [2, 1, 0, 4, 1]);
  assert.deepEqual((await readSheet(book, 'Numbers')).rows, [['0', '1', '-1', '1.5', '0.01', '123456789', '536870911', '536870912', '-536870912', '10000000000', '0.3', '12345678901234600', '0.0000001']]);
  assert.deepEqual((await readSheet(book, 'Hidden')).rows, [['secret plan']]);
});

test('text that runs over many records arrives whole', async () => {
  const { rows } = await readSheet(await openWorkbook(file('long.xls')));
  assert.equal(rows.length, 900);
  rows.forEach((r, i) => assert.deepEqual(r, [`row ${i} ${'abcdefghij'.repeat(i % 40)}`, `東${i} ${'ąęłńó'.repeat(i % 50)}`]));
});

test('one text can change between one and two bytes a letter where a record ends', () => {
  const wide = (t) => [...Buffer.from(t, 'utf16le')];
  const first = Uint8Array.from([2, 0, 0, 0, 2, 0, 0, 0, 6, 0, 0, ...Buffer.from('abc')]);
  const second = Uint8Array.from([1, ...wide('東京x'), 2, 0, 1, ...wide('é')]);
  const third = Uint8Array.from([0, 0x79]);
  assert.deepEqual(readStrings([first, second, third]), ['abc東京x', 'éy']);
});

test('a cut, scrambled or password protected file is refused with a clear message, and never hangs', async () => {
  const good = file('book.xls');
  const why = (b) => openWorkbook(b).then((x) => readSheet(x)).then(() => 'read', (e) => `${e.constructor.name}: ${e.message}`);
  for (const n of [9, 100, 512, 1024, 2048]) assert.match(await why(good.slice(0, n)), /^XlsxError: The workbook could not be opened/, String(n));
  // Every block points at itself.
  const loop = good.slice();
  for (let i = 512; i + 4 <= loop.length; i += 4) new DataView(loop.buffer).setUint32(i, 0, true);
  assert.match(await why(loop), /^XlsxError/);
  for (let seed = 1; seed <= 150; seed++) {
    const b = good.slice();
    for (let k = 0, x = seed * 7919; k < 12; k++) { x = (x * 1103515245 + 12345) & 0x7fffffff; b[x % b.length] = x >> 16; }
    assert.match(await why(b), /^(read$|XlsxError: )/, `seed ${seed}`);
  }
  // The record that says a workbook is encrypted, in place of the first one after the start.
  const locked = good.slice();
  const at = 512 + locked.subarray(512).findIndex((v, i, a) => v === 0x09 && a[i + 1] === 0x08 && a[i + 5] === 0x06);
  assert.ok(at > 512 - 1);
  const next = at + 4 + locked[at + 2];
  locked[next] = 0x2f; locked[next + 1] = 0;
  assert.match(await why(locked), /protected with a password/);
});

test('on the page an .xls becomes a CSV that passes', async () => {
  const page = await open();
  await page.selectOption('#preset', 'csv');
  await page.setInputFiles('#file', { name: 'people.xls', mimeType: 'application/vnd.ms-excel', buffer: Buffer.from(file('book.xls')) });
  await page.locator('#panel .meta b', { hasText: 'people.xls' }).waitFor();
  assert.deepEqual(await page.locator('#sheet option').allTextContents(), ['Contacts', 'Numbers', 'Hidden (hidden)']);
  await page.locator('#fix').click();
  const link = page.locator('#panel a[download]');
  await link.waitFor();
  assert.equal(await page.locator('.result h3').textContent(), 'The fixed copy meets the rules');
  const [download] = await Promise.all([page.waitForEvent('download'), link.click()]);
  assert.equal(download.suggestedFilename(), 'people.csv');
  assert.match(readFileSync(await download.path(), 'utf8'), /^name,email,phone,.*\r\nZoë Müller,zoe@example\.com,0301234567,2025-05-10,/);
  assert.deepEqual(page.problems, []);
  await page.close();
});
