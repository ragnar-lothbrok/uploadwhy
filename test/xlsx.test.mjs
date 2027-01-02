// Excel workbook to CSV, in Chrome.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buffer, open } from './helpers.mjs';
import { workbook, xlsx, zip } from '../scripts/bytes.mjs';
import { parseCsv } from '../src/csv.js';
import { dateKind, numberText, serialToText } from '../src/xlsx.js';

const CSV = { types: ['csv'] };

/** Converts a workbook with the built script and returns the CSV text and the result. */
const convert = (page, bytes, name, rules = CSV, options = {}) => page.evaluate(async ([bytes, name, rules, options]) => {
  const file = new File([new Uint8Array(bytes)], name);
  const d = await Uploadwhy.inspect(file, rules);
  const out = { codes: d.problems.map((p) => p.code), canFix: d.canFix, sheets: d.info.sheets, advice: d.problems[0]?.advice };
  if (!d.canFix) return out;
  try {
    const r = await Uploadwhy.fixFile(file, d, options);
    const raw = new Uint8Array(await r.file.arrayBuffer());
    return { ...out, name: r.file.name, mime: r.file.type, text: new TextDecoder('utf-8', { ignoreBOM: true }).decode(raw), sheet: r.sheet, changes: r.changes, notes: r.notes,
      left: r.diagnosis.problems.map((p) => p.code), type: r.diagnosis.info.type, same: raw.length > 0 && new Uint8Array(await file.arrayBuffer()).every((v, i) => v === bytes[i]) };
  } catch (e) { return { ...out, error: e.message }; }
}, [[...bytes], name, rules, options]);
const cells = (text, d = ',') => parseCsv(text, d).rows.map((r) => r.cells);

test('every kind of cell comes out as the right text', async () => {
  const page = await open();
  const rows = [
    ['id', 'note', 'amount', 'when', 'flag'],
    ['007', 'plain', 12.5, { n: 45658, style: 'date' }, { b: 1 }],
    ['0042', 'comma, "quote" and\nnew line', { n: '0.30000000000000004' }, { n: 45658.75, style: 'both' }, { b: 0 }],
    [{ inline: ' padded ' }, 'Zoë & <Søren> 漢字 🙂', { n: '1.2345678901234567E+20' }, { n: 0.5, style: 'time' }, { e: '#N/A' }],
    ['=SUM(A1)', { rich: ['two ', 'runs'] }, { f: 'C2*2', v: '25' }, { n: 45658, style: 'isoDate' }, { f: 'B2&"x"', v: 'plainx' }],
    [null, 'gap before', { n: 3.5, style: 'weight' }, { n: 0.25, style: 'percent' }, { n: 1.5, style: 'elapsed' }],
    ['12345678901234567890', '', { n: 1, style: 'date' }, { n: 61, style: 'date' }, { n: 59, style: 'date' }],
  ];
  const r = await convert(page, workbook([{ name: 'Data', rows, merged: ['A1:B1'] }], { skipRows: { 5: 2 } }), 'book.xlsx');
  assert.deepEqual(r.codes, ['type-not-allowed']);
  assert.deepEqual([r.name, r.mime, r.type, r.sheet, r.same], ['book.csv', 'text/csv', 'csv', 'Data', true]);
  assert.deepEqual(cells(r.text), [
    ['id', 'note', 'amount', 'when', 'flag'],
    ['007', 'plain', '12.5', '2025-01-01', 'TRUE'],
    ['0042', 'comma, "quote" and\nnew line', '0.3', '2025-01-01 18:00:00', 'FALSE'],
    [' padded ', 'Zoë & <Søren> 漢字 🙂', '123456789012346000000', '12:00:00', '#N/A'],
    ['=SUM(A1)', 'two runs', '25', '2025-01-01', 'plainx'],
    ['', 'gap before', '3.5', '0.25', '36:00:00'],
    ['12345678901234567890', '', '1900-01-01', '1900-03-01', '1900-02-28'],
  ]);
  assert.ok(r.text.endsWith('\r\n') && r.text.includes('" padded "'));
  assert.deepEqual(r.left, []);
  assert.match(r.changes[0], /Converted the sheet "Data" to CSV: 7 rows, 5 columns/);
  const notes = r.notes.join(' ');
  for (const part of [/8 dates and times were written as year-month-day/, /2 formulas were replaced/, /1 cell holds an Excel error/, /1 group of merged cells/, /2 empty rows were left out/]) assert.match(notes, part);
  await page.close();
});

test('number, date and time rules', () => {
  assert.deepEqual(['yyyy-mm-dd', 'h:mm AM/PM', 'm/d/yy h:mm', '0.00', '#,##0', '0%', 'General', '[h]:mm:ss', '"day" 0', 'mm:ss.0', '[$-409]d-mmm-yy;@', '[Red]0.0'].map(dateKind),
    ['date', 'time', 'both', null, null, null, null, 'time', null, 'time', 'date', null]);
  assert.equal(serialToText('45658', 'date', false), '2025-01-01');
  assert.equal(serialToText('44196', 'date', true), '2025-01-01');
  assert.equal(serialToText('45658.999999', 'both', false), '2025-01-02 00:00:00');
  assert.equal(serialToText('60', 'date', false), '1900-02-28', 'the day that never was');
  assert.equal(serialToText('-1', 'date', false), null);
  assert.equal(serialToText('abc', 'date', false), null);
  assert.deepEqual(['100', '0012', '1.50', '1E-7', '0.1', '-2.5000000000000004', '123456789012345678', 'x'].map(numberText),
    ['100', '0012', '1.50', '0.0000001', '0.1', '-2.5', '123456789012346000', 'x']);
});

test('choosing a sheet', async () => {
  const page = await open();
  const book = workbook([
    { name: 'Hidden first', hidden: true, rows: [['secret']] },
    { name: 'Sales', rows: [['item', 'qty'], ['Pen', 3]] },
    { name: 'Chart', chart: true, rows: [] },
    { name: 'Q&A <2>', rows: [['q'], ['why']] },
    { name: 'Empty', rows: [] },
  ]);
  const first = await convert(page, book, 'b.xlsx');
  assert.deepEqual(first.sheets, [{ name: 'Hidden first', hidden: true }, { name: 'Sales', hidden: false }, { name: 'Q&A <2>', hidden: false }, { name: 'Empty', hidden: false }]);
  assert.deepEqual([first.sheet, first.text], ['Sales', 'item,qty\r\nPen,3\r\n']);
  assert.equal((await convert(page, book, 'b.xlsx', CSV, { sheet: 'Q&A <2>' })).text, 'q\r\nwhy\r\n');
  assert.equal((await convert(page, book, 'b.xlsx', CSV, { sheet: 'Hidden first' })).text, 'secret\r\n');
  assert.match((await convert(page, book, 'b.xlsx', CSV, { sheet: 'Nope' })).error, /no sheet called "Nope"/);
  assert.match((await convert(page, book, 'b.xlsx', CSV, { sheet: 'Empty' })).error, /sheet "Empty" is empty/);
  await page.close();
});

test('the rules of the site apply to the new CSV', async () => {
  const page = await open();
  const book = workbook([{ name: 'S', rows: [['name', 'city'], ['Zoë; Ann', 'Köln']] }]);
  const semi = await convert(page, book, 'list.csv', { types: ['csv'], csv: { delimiter: 'semicolon', encoding: 'utf-8-bom', columns: ['name', 'email'] } });
  assert.deepEqual(semi.codes, ['excel-as-csv']);
  assert.equal(semi.name, 'list-fixed.csv');
  assert.equal(semi.text, '\ufeffname;city\r\n"Zoë; Ann";Köln\r\n');
  assert.deepEqual(semi.left, ['missing-columns'], 'the missing column is still reported');
  const small = await convert(page, book, 'list.xlsx', { types: ['csv'], minKB: 1 });
  assert.deepEqual(small.left, ['too-small']);
  await page.close();
});

test('other writers: prefixed tags, no cell addresses, 1904 dates, inline text, stored entries', async () => {
  const page = await open();
  const rows = [['a', 'b'], [{ n: 44196, style: 'date' }, { inline: 'x' }]];
  for (const options of [{ prefix: 'x' }, { noRefs: true }, { prefix: 'x', noRefs: true }]) {
    const r = await convert(page, workbook([{ name: 'S', rows }], { ...options, date1904: true }), 'b.xlsx');
    assert.equal(r.text, 'a,b\r\n2025-01-01,x\r\n', JSON.stringify(options));
  }
  assert.equal((await convert(page, xlsx([['a', 'b'], ['1', '2']]), 'b.xlsx')).text, 'a,b\r\n1,2\r\n');
  await page.close();
});

test('workbooks that cannot be converted are explained, not guessed', async () => {
  const page = await open();
  const good = workbook([{ name: 'S', rows: [['a'], ['b']] }]);
  const broken = await convert(page, workbook([{ name: 'S', rows: [], xml: '<worksheet><sheetData><row>' }]), 'b.xlsx');
  assert.match(broken.error, /could not be opened/);
  const noBook = await convert(page, zip({ '[Content_Types].xml': 'x', 'xl/styles.xml': '<a/>' }), 'b.xlsx');
  assert.deepEqual([noBook.canFix, noBook.codes], [false, ['type-not-allowed']]);
  assert.match(noBook.advice, /save or download it as "CSV UTF-8"/);
  const cut = await convert(page, good.subarray(0, good.length - 40), 'b.xlsx');
  assert.deepEqual([cut.canFix, cut.codes.includes('damaged')], [false, true]);
  const old = Buffer.concat([Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]), Buffer.alloc(100), Buffer.from('Workbook', 'utf16le')]);
  assert.deepEqual((await convert(page, old, 'b.xls')).canFix, false, 'the older .xls format');
  const locked = Buffer.concat([old.subarray(0, 108), Buffer.from('EncryptedPackage', 'utf16le')]);
  assert.deepEqual((await convert(page, locked, 'b.xlsx')).codes, ['locked', 'type-not-allowed']);
  assert.equal((await convert(page, locked, 'b.xlsx')).canFix, false);
  assert.equal((await convert(page, good, 'b.xlsx', { types: ['pdf'] })).canFix, false, 'the site does not take CSV');
  assert.deepEqual((await convert(page, good, 'b.xlsx', { types: ['csv', 'xlsx'] })).codes, [], 'the site takes workbooks as they are');
  assert.deepEqual(page.problems, []);
  await page.close();
});

test('on the page: pick a sheet, see the first rows, download the CSV', async () => {
  const page = await open();
  await page.click('#samples-box summary');
  await page.locator('#samples button', { hasText: 'contacts-workbook.xlsx' }).click();
  await page.locator('#panel .meta b', { hasText: 'contacts-workbook.xlsx' }).waitFor();
  assert.deepEqual(await page.locator('#sheet option').allTextContents(), ['Contacts', 'Old list', 'Working (hidden)']);
  await page.locator('#fix').click();
  await page.locator('#panel a[download]').waitFor();
  assert.equal(await page.locator('.result h3').textContent(), 'The fixed copy meets the rules');
  assert.match(await page.locator('.result table').textContent(), /Zoë Müller.*0301234567.*2025-05-10/);
  await page.locator('#sheet').selectOption('Old list');
  assert.equal(await page.locator('.result').textContent(), '', 'an old result is cleared when the sheet changes');
  await page.locator('#fix').click();
  await page.locator('#panel a[download]').waitFor();
  assert.equal(await page.locator('.result h3').textContent(), 'Fixed what could be fixed');
  assert.match(await page.locator('.result').textContent(), /2 columns are missing/);
  const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#panel a[download]').click()]);
  assert.equal(download.suggestedFilename(), 'contacts-workbook.csv');
  assert.deepEqual(page.problems, []);
  for (const r of page.requests) assert.equal(r.method(), 'GET');
  await page.close();
});

test('in the widget the CSV replaces the workbook in the form', async () => {
  const page = await open('widget.html');
  const names = await page.evaluate(async (bytes) => {
    const input = Object.assign(document.createElement('input'), { type: 'file' });
    document.querySelector('main').append(input);
    Uploadwhy.attach(input, { types: ['csv'] });
    const dt = new DataTransfer();
    dt.items.add(new File([new Uint8Array(bytes)], 'people.xlsx'));
    input.files = dt.files;
    const checked = new Promise((r) => input.addEventListener('uploadwhy:checked', r, { once: true }));
    input.dispatchEvent(new Event('change'));
    await checked;
    await new Promise((r) => setTimeout(r));
    const root = input.nextSibling.firstChild.shadowRoot;
    root.querySelector('#fix').click();
    while (!root.querySelector('.actions')) await new Promise((r) => setTimeout(r, 10));
    root.querySelector('.actions button').click();
    return [input.files[0].name, input.files[0].type, await input.files[0].text()];
  }, [...buffer('contacts-workbook.xlsx')]);
  assert.deepEqual(names.slice(0, 2), ['people.csv', 'text/csv']);
  assert.match(names[2], /^name,email,phone,city,joined\r\nZoë Müller,zoe@example.com,0301234567,Köln,2025-05-10\r\n/);
  await page.close();
});
