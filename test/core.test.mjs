import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { diagnose, outputType } from '../src/diagnose.js';
import { sniff } from '../src/sniff.js';
import { normalizeRules } from '../src/rules.js';
import { decode, guessDelimiter, parseCsv, sameData, writeCsv } from '../src/csv.js';
import { fixCsv, fixedName, needsReshape, planImage, searchSize } from '../src/fix.js';
import { pdf, png, utf16, win1252, withOrientation, xlsx, zip } from '../scripts/bytes.mjs';

const sample = (n) => new Uint8Array(readFileSync(new URL(`../samples/${n}`, import.meta.url)));
const B = (s) => new Uint8Array(Buffer.from(s));
const codes = (d) => d.problems.map((p) => p.code);
const find = (d, c) => d.problems.find((p) => p.code === c);
const CSV = { types: ['csv'], csv: { delimiter: ',', encoding: 'utf-8' } };

/** Diagnose, check one problem is present, and check whether it can be fixed. */
function expectProblem(bytes, name, rules, code, fixable, options) {
  const d = diagnose(bytes, name, rules, options);
  const p = find(d, code);
  assert.ok(p, `${code} expected, got ${codes(d)}`);
  assert.equal(!!p.fix, fixable, `${code} fixable`);
  if (!fixable && p.level === 'error') assert.ok(p.advice, `${code} needs advice`);
  return d;
}

test('good files pass', () => {
  assert.deepEqual(codes(diagnose(sample('passport.jpg'), 'a.JPG', { types: ['jpg'] })), []);
  assert.deepEqual(codes(diagnose(pdf('hi'), 'a.pdf', { types: ['pdf'] })), []);
  assert.deepEqual(codes(diagnose(B('a,b\n1,2\n'), 'a.csv', CSV)), []);
  assert.deepEqual(codes(diagnose(xlsx([['a']]), 'a.xlsx', { types: ['xlsx'] })), []);
});

test('wrong extension, including no extension', () => {
  const d = expectProblem(sample('logo.jpg'), 'logo.jpg', { types: ['png'] }, 'wrong-extension', true);
  assert.equal(d.info.type, 'png');
  expectProblem(pdf('x'), 'scan', {}, 'wrong-extension', true);
  assert.equal(fixedName('logo.jpg', 'png'), 'logo.png');
  assert.equal(fixedName('scan', 'pdf'), 'scan.pdf');
  assert.equal(fixedName('report.v2', 'pdf'), 'report.v2.pdf');
  assert.equal(fixedName('a.JPEG', 'jpg'), 'a-fixed.jpeg');
});

test('empty and unknown files cannot be fixed', () => {
  assert.equal(expectProblem(new Uint8Array(), 'a.pdf', {}, 'empty', false).canFix, false);
  const noise = Uint8Array.from({ length: 400 }, (_, i) => (i * 73 + 5) & 255);
  assert.equal(expectProblem(noise, 'a.jpg', { types: ['jpg'] }, 'unknown-type', false).canFix, false);
});

test('cut-off files are found in each format and never offered a fix', () => {
  const cut = (b, n = 0.7) => new Uint8Array(b.subarray(0, Math.floor(b.length * n)));
  for (const [name, bytes] of [['a.jpg', sample('cut-off.jpg')], ['a.png', cut(png(40, 40))], ['a.pdf', cut(pdf('x'))],
    ['a.xlsx', cut(xlsx([['a', 'b']]))], ['a.heic', cut(sample('iphone-photo.jpg'))]]) {
    assert.equal(expectProblem(bytes, name, { maxKB: 0.1 }, 'damaged', false).canFix, false, name);
  }
});

test('an image the browser cannot open is damaged', () => {
  assert.equal(expectProblem(png(4, 4), 'a.png', {}, 'damaged', false, { decodable: false }).canFix, false);
});

test('locked files are reported and never unlocked', () => {
  const d = expectProblem(sample('locked.pdf'), 'locked.pdf', { types: ['pdf'], maxKB: 0.1 }, 'locked', false);
  assert.equal(d.canFix, false);
  assert.match(find(d, 'locked').advice, /does not remove or guess passwords/);
  assert.equal(sniff(pdf('talks about /Encrypt here')).locked, undefined);
  const ole = Buffer.concat([Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]), Buffer.alloc(100), Buffer.from('EncryptedPackage', 'utf16le')]);
  assert.equal(expectProblem(new Uint8Array(ole), 'a.xlsx', {}, 'locked', false).canFix, false);
});

test('size limits', () => {
  expectProblem(sample('holiday.jpg'), 'h.jpg', { maxKB: 100 }, 'too-large', true);
  expectProblem(sample('passport.jpg'), 'h.jpg', { minKB: 100 }, 'too-small', true);
  expectProblem(pdf('x'), 'a.pdf', { maxKB: 0.1 }, 'too-large', false);
  expectProblem(pdf('x'), 'a.pdf', { minKB: 50 }, 'too-small', false);
  expectProblem(B('a,b\n1,2\n'), 'a.csv', { maxKB: 0.001 }, 'too-large', false);
  assert.ok(diagnose(new Uint8Array(png(2, 2)), 'a.png', { maxKB: 1 }).ok);
});

test('image dimensions and rotation', () => {
  const d = expectProblem(sample('passport.jpg'), 'p.jpg', { image: { width: 413, height: 531 } }, 'wrong-dimensions', true);
  assert.deepEqual([d.info.width, d.info.height], [900, 700]);
  const s = expectProblem(sample('sideways.jpg'), 's.jpg', {}, 'rotation', true);
  assert.deepEqual([s.info.width, s.info.height], [480, 640]);
  assert.equal(s.ok, true, 'rotation alone is a warning');
  for (let o = 1; o <= 8; o++) assert.equal(sniff(withOrientation(Buffer.from(sample('passport.jpg')), o)).orientation, o);
});

test('HEIC named .jpg: convert where the browser can, explain where it cannot', () => {
  const heic = sample('iphone-photo.jpg');
  const no = expectProblem(heic, 'p.jpg', { types: ['jpg'] }, 'type-not-allowed', false, { decodable: false });
  assert.match(find(no, 'type-not-allowed').advice, /Safari/);
  assert.equal(no.canFix, false);
  expectProblem(heic, 'p.jpg', { types: ['jpg'] }, 'type-not-allowed', true, { decodable: true });
  expectProblem(heic, 'p.jpg', { types: ['jpg', 'heic'] }, 'wrong-extension', true, { decodable: false });
  assert.deepEqual([no.info.type, no.info.width, no.info.height], ['heic', 480, 640]);
});

test('a portrait HEIC stored on its side reports the size people see', () => {
  const heic = Buffer.from(sample('iphone-photo.jpg'));
  heic[heic.indexOf('irot') + 4] = 3; // three quarter turns
  assert.deepEqual([sniff(heic).width, sniff(heic).height], [640, 480]);
});

test('the pixel message names only the sides that have a rule', () => {
  const d = diagnose(sample('passport.jpg'), 'p.jpg', { image: { maxWidth: 600 } });
  assert.match(find(d, 'wrong-dimensions').detail, /wants a width of at most 600\.$/);
});

test('types the site refuses', () => {
  expectProblem(png(4, 4), 'a.png', { types: ['jpg'] }, 'type-not-allowed', true);
  expectProblem(png(4, 4), 'a.png', { types: ['pdf'] }, 'type-not-allowed', false);
  expectProblem(B('<!doctype html><title>Sign in</title>'), 'a.pdf', { types: ['pdf'] }, 'type-not-allowed', false);
  expectProblem(zip({ 'a.txt': 'x' }), 'a.zip', { types: ['pdf'] }, 'type-not-allowed', false);
  assert.equal(outputType('png', normalizeRules({ types: ['jpg', 'png'] }), true), 'jpg');
  assert.equal(outputType('png', normalizeRules({ types: ['png'] }), true), 'png');
});

test('Excel renamed to .csv can be converted, older and unreadable workbooks cannot', () => {
  const d = expectProblem(sample('contacts-excel.csv'), 'contacts.csv', CSV, 'excel-as-csv', true);
  assert.equal(find(d, 'excel-as-csv').fix, 'Convert one sheet to CSV');
  expectProblem(sample('contacts-excel.csv'), 'contacts.csv', CSV, 'excel-as-csv', false, { convertible: false });
  expectProblem(sample('contacts-excel.csv'), 'contacts.xlsx', { types: ['pdf'] }, 'type-not-allowed', false);
  const old = Buffer.concat([Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]), Buffer.alloc(100), Buffer.from('Workbook', 'utf16le')]);
  expectProblem(new Uint8Array(old), 'contacts.csv', CSV, 'excel-as-csv', true);
  expectProblem(new Uint8Array(old), 'contacts.csv', CSV, 'excel-as-csv', false, { convertible: false });
  expectProblem(sample('contacts-excel.csv'), 'contacts.csv', { types: ['csv', 'xlsx'] }, 'wrong-extension', true);
});

test('CSV encodings: detected, converted, and the data survives', () => {
  const text = 'name,city\r\nZoë,Köln\r\nJosé,"A ""big""\r\ntown"\r\n';
  const want = parseCsv(text, ',').rows;
  for (const [label, bytes, encoding] of [
    ['utf-16le bom', utf16(text), 'utf-16le'], ['utf-16be bom', utf16(text, { be: true }), 'utf-16be'],
    ['utf-16le', utf16(text, { bom: false }), 'utf-16le'], ['utf-16be', utf16(text, { be: true, bom: false }), 'utf-16be'],
    ['windows-1252', win1252(text), 'windows-1252']]) {
    const b = new Uint8Array(bytes);
    const before = b.slice();
    const d = expectProblem(b, 'a.csv', CSV, 'wrong-encoding', true);
    assert.equal(d.info.csv.encoding, encoding, label);
    const r = fixCsv(b, d.rules);
    assert.equal(Buffer.from(r.bytes).toString('utf8'), text, label);
    assert.ok(sameData(want, parseCsv(decode(r.bytes, 'utf-8').text, ',').rows));
    assert.deepEqual(codes(diagnose(r.bytes, 'a.csv', CSV)), []);
    assert.deepEqual(b, before, 'input bytes untouched');
  }
});

test('the encoding is a guess the person can change', () => {
  const b = new Uint8Array([...B('name,city\n'), 0xcf, 0xf0, 0xe8, 0xe2, 0xe5, 0xf2, ...B(',x\n')]);
  const d = diagnose(b, 'a.csv', CSV);
  assert.equal(d.info.csv.sure, false);
  assert.equal(diagnose(b, 'a.csv', CSV, { encoding: 'windows-1251' }).info.csv.preview[1][0], 'Привет');
  assert.match(Buffer.from(fixCsv(b, d.rules, { encoding: 'windows-1251' }).bytes).toString(), /Привет/);
  const bad = expectProblem(b, 'a.csv', CSV, 'encoding-unreadable', false, { encoding: 'utf-8' });
  assert.equal(bad.canFix, false);
  assert.throws(() => fixCsv(b, d.rules, { encoding: 'utf-8' }), /do not fit/);
});

test('byte order mark rules', () => {
  const plain = B('a,b\n1,2\n'), marked = B('\ufeffa,b\n1,2\n');
  expectProblem(marked, 'a.csv', CSV, 'has-bom', true);
  assert.deepEqual(fixCsv(marked, normalizeRules(CSV)).bytes, plain);
  const withBom = { types: ['csv'], csv: { encoding: 'utf-8-bom' } };
  expectProblem(plain, 'a.csv', withBom, 'no-bom', true);
  assert.deepEqual(fixCsv(plain, normalizeRules(withBom)).bytes, marked);
});

test('delimiter change keeps every value, quoted line breaks and odd line endings', () => {
  const text = 'id;note;amount\r\n007;"line one\r\nline; two";1,5\n"008";"say ""hi""";\r\n\r\n12345678901234567890;03/04/2025;2,5';
  const d = expectProblem(B(text), 'a.csv', CSV, 'wrong-delimiter', true);
  assert.equal(d.info.csv.delimiter, ';');
  assert.ok(!codes(d).includes('uneven-rows'));
  const out = decode(fixCsv(B(text), d.rules).bytes, 'utf-8').text;
  assert.equal(out, 'id,note,amount\r\n007,"line one\r\nline; two","1,5"\n"008","say ""hi""",\r\n\r\n12345678901234567890,03/04/2025,"2,5"');
  assert.ok(sameData(parseCsv(text, ';').rows, parseCsv(out, ',').rows));
  assert.deepEqual(Object.keys(d.info.csv.fragile).sort(), ['dates', 'leadingZeros', 'longNumbers']);
});

test('random data survives every delimiter change', () => {
  let s = 42;
  const rnd = (n) => (s = (s * 1103515245 + 12345) & 0x7fffffff) % n;
  const bits = [',', ';', '\t', '|', '"', '\n', '\r\n', '\r', ' ', '0', '7', 'é', '漢', '🙂', 'a', '='];
  for (let round = 0; round < 400; round++) {
    const width = 2 + rnd(4);
    const cells = Array.from({ length: 1 + rnd(6) }, () => Array.from({ length: width }, () => Array.from({ length: rnd(6) }, () => bits[rnd(bits.length)]).join('')));
    const [from, to] = [bits[rnd(4)], bits[rnd(4)]];
    const text = cells.map((r) => r.map((c) => `"${c.replaceAll('"', '""')}"`).join(from)).join('\n');
    const again = parseCsv(writeCsv(parseCsv(text, from).rows, to), to).rows;
    assert.deepEqual(again.map((r) => r.cells), cells);
  }
});

test('the rows that change are listed', () => {
  const r = fixCsv(new Uint8Array(win1252('name,city\nAnna,Lund\nZoë,Köln\n')), normalizeRules(CSV));
  assert.equal(r.changedCount, 1);
  assert.deepEqual(r.changed[0], { line: 3, before: 'Zo\ufffd,K\ufffdln', after: 'Zoë,Köln' });
});

test('uneven rows and missing columns are reported, not guessed', () => {
  const d = expectProblem(sample('contacts-uneven.csv'), 'c.csv', { types: ['csv'], csv: { columns: ['name', 'phone'] } }, 'uneven-rows', false);
  assert.deepEqual(d.info.csv.uneven, [{ line: 3, cells: 2 }, { line: 4, cells: 4 }]);
  assert.match(find(d, 'missing-columns').detail, /phone/);
  assert.equal(d.canFix, false);
  const near = diagnose(B('Full Name,Email\na,b\n'), 'a.csv', { csv: { columns: ['full_name', 'Email'] } });
  assert.match(find(near, 'missing-columns').advice, /Rename "Full Name" to "full_name"/);
});

test('broken quotes stop a separator change', () => {
  for (const t of ['a;b\n"x;1\ny;2\n', 'a;b\n"x"y;1\n', 'a;b\nz; "x"\n']) {
    const d = expectProblem(B(t), 'a.csv', CSV, 'bad-quotes', false);
    assert.equal(find(d, 'wrong-delimiter')?.fix ?? null, null);
  }
});

test('shortened numbers and separators', () => {
  assert.ok(diagnose(B('id,n\n1,1.23E+12\n'), 'a.csv', CSV).info.csv.fragile.shortened);
  assert.equal(guessDelimiter('a;b\n1,5;2,5\n'), ';');
  assert.equal(guessDelimiter('a|b,c\n1|2\n', ['a']), '|');
  assert.equal(guessDelimiter('just one\nline\n'), null);
});

test('rules are checked', () => {
  assert.throws(() => normalizeRules({ minKB: 9, maxKB: 2 }), /larger/);
  assert.throws(() => normalizeRules({ types: ['exe'] }), /Unknown file type/);
  assert.throws(() => normalizeRules({ maxkb: 2 }), /Unknown rule/);
  assert.throws(() => normalizeRules({ csv: { encoding: 'latin1' } }), /encoding/);
  assert.throws(() => normalizeRules({ image: { width: -1 } }), /above zero/);
  assert.deepEqual(normalizeRules({ types: '.jpeg, PNG' }).types, ['jpg', 'png']);
});

test('misspelt names and wrong shapes inside image and csv are errors', () => {
  assert.throws(() => normalizeRules({ image: { widht: 1 } }), /Unknown rule "image\.widht"\. Use width, height/);
  assert.throws(() => normalizeRules({ csv: { cols: 1 } }), /Unknown rule "csv\.cols"\. Use columns, delimiter, encoding/);
  for (const bad of [5, 'x', [], false]) {
    assert.throws(() => normalizeRules({ image: bad }), /"image" must be an object/);
    assert.throws(() => normalizeRules({ csv: bad }), /"csv" must be an object/);
  }
  assert.throws(() => normalizeRules({ types: 5 }), /"types" must be a list/);
  assert.throws(() => normalizeRules({ csv: { columns: 5 } }), /"csv\.columns" must be a list/);
  assert.throws(() => diagnose(B('a,b'), 'a.csv', { csv: { cols: 1 } }), /Unknown rule/);
  const full = { types: ['csv'], minKB: 1, maxKB: 2, image: { minWidth: 1, maxWidth: 2, minHeight: 1, maxHeight: 2 }, csv: { columns: ['a'], delimiter: 'tab', encoding: 'utf-8' } };
  assert.deepEqual(normalizeRules(normalizeRules(full)), normalizeRules(full), 'checked rules can be checked again');
  assert.doesNotThrow(() => normalizeRules({ image: undefined, csv: null }));
});

test('the README lists every problem code and every export', async () => {
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
  const source = readFileSync(new URL('../src/diagnose.js', import.meta.url), 'utf8');
  const used = new Set([...source.matchAll(/add\((?:[^?\n]*\? )??'([a-z-]+)'(?: : '([a-z-]+)')?/g)].flatMap((m) => [m[1], m[2]]).filter(Boolean));
  const section = readme.split('### Problem codes')[1].split('\n## ')[0];
  const listed = new Set([...section.matchAll(/^\| `([a-z-]+)`/gm)].map((m) => m[1]));
  assert.deepEqual([...listed].sort(), [...used].sort());
  const api = await import('../src/index.js');
  const functions = readme.split('### Functions')[1].split('\n| Option')[0];
  assert.deepEqual([...functions.matchAll(/^\| `(\w+)/gm)].map((m) => m[1]).sort(), Object.keys(api).sort());
});

test('the docs reference lists every problem code, function and rule', async () => {
  const page = readFileSync(new URL('../docs/reference.html', import.meta.url), 'utf8');
  const table = (id) => page.split(`<table id="${id}">`)[1].split('</table>')[0];
  const firstCells = (id) => [...table(id).matchAll(/<tr><td><code>([\w.-]+)/g)].map((m) => m[1]).sort();
  const source = readFileSync(new URL('../src/diagnose.js', import.meta.url), 'utf8');
  const codes = new Set([...source.matchAll(/add\((?:[^?\n]*\? )??'([a-z-]+)'(?: : '([a-z-]+)')?/g)].flatMap((m) => [m[1], m[2]]).filter(Boolean));
  assert.deepEqual(firstCells('code-table'), [...codes].sort());
  assert.deepEqual(firstCells('function-table'), Object.keys(await import('../src/index.js')).sort());
  const rules = readFileSync(new URL('../src/rules.js', import.meta.url), 'utf8');
  const names = [...rules.matchAll(/checkNames\(\w+, \[([^\]]+)\], '(\w*)'\)/g)].flatMap((m) => m[1].split(', ').map((n) => (m[2] ? `${m[2]}.` : '') + n.slice(1, -1)));
  assert.equal(names.length, 14);
  assert.deepEqual(firstCells('rule-table'), names.filter((n) => n !== 'image' && n !== 'csv').sort());
  for (const type of Object.keys((await import('../src/sniff.js')).TYPES)) if (type !== 'unknown') assert.ok(table('rule-table').includes(`<code>${type}</code>`), type);
});

test('the README and the docs give the same steps to run it locally', () => {
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8').split('\n## Run it locally\n')[1].split('\n## ')[0];
  const docs = readFileSync(new URL('../docs/index.html', import.meta.url), 'utf8').split('<h2 id="run">Run it locally</h2>')[1].split('</section>')[0];
  const fromReadme = [...readme.matchAll(/```bash\n([^]*?)```/g)].flatMap((m) => m[1].trim().split('\n').map((l) => l.trim()));
  const fromDocs = [...docs.matchAll(/<pre[^>]*><code>([^]*?)<\/code>/g)].flatMap((m) => m[1].trim().split('\n'));
  assert.deepEqual(fromDocs, fromReadme);
  assert.deepEqual(fromReadme, ['git clone https://github.com/ragnar-lothbrok/uploadwhy.git', 'cd uploadwhy', 'npm start', 'PORT=4900 npm start', 'npm ci', 'npm test']);
  const scripts = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).scripts;
  assert.ok(scripts.start && scripts.test);
  const text = (s) => s.replace(/<[^>]+>/g, '').replace(/[`*]|\[|\]\([^)]*\)/g, '').replace(/\s+/g, ' ');
  for (const phrase of ['Node 22 or later and git', 'http://127.0.0.1:4817/widget.html', 'Why was my file rejected?', 'Google Chrome', 'fail 0', 'press Ctrl+C']) {
    assert.ok(text(readme).includes(phrase) && text(docs).includes(phrase), phrase);
  }
  assert.match(readFileSync(new URL('../scripts/serve.mjs', import.meta.url), 'utf8'), /process\.env\.PORT\) \|\| 4817/);
  assert.match(readFileSync(new URL('../index.html', import.meta.url), 'utf8'), /<h1>Why was my file rejected\?<\/h1>/);
});

test('the written pages keep to the wording rules', () => {
  for (const f of ['README.md', 'CONTRIBUTING.md', 'docs/index.html', 'docs/reference.html']) {
    const text = readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
    assert.doesNotMatch(text, /\/Users\/|\/home\/|[\w.+-]+@[\w-]+\.[a-z]{2,}/i, f);
  }
});

test('image plan never stretches', () => {
  const exact = { minWidth: 413, maxWidth: 413, minHeight: 531, maxHeight: 531 };
  assert.ok(needsReshape(900, 700, exact));
  for (const mode of ['pad', 'crop']) {
    const p = planImage(900, 700, exact, mode);
    assert.deepEqual([p.width, p.height], [413, 531]);
    assert.ok(Math.abs(p.dw / p.dh - 900 / 700) < 0.01);
    assert.ok(mode === 'pad' ? p.dw <= 413 && p.dh <= 531 : p.dw >= 413 && p.dh >= 531);
  }
  assert.deepEqual([planImage(4000, 3000, { maxWidth: 1000 }).width, planImage(4000, 3000, { maxWidth: 1000 }).height], [1000, 750]);
  assert.equal(planImage(100, 100, { minWidth: 200 }).enlarged, true);
  assert.equal(planImage(100, 100, { minWidth: 100 }, 'pad', 0.9), null);
});

test('size search lands inside the range or says no', async () => {
  const encoder = (area, limit = () => true) => async (k, q) => (limit(k) ? { size: Math.round(area * k * k * (0.05 + q ** 4)), k, q } : null);
  for (const [min, max] of [[0, 1e5], [2e4, 5e4], [9e4, 1e5], [2e6, 3e6], [4.9e4, 5e4]]) {
    const r = await searchSize(encoder(1e6), { min, max });
    assert.ok(r && r.size >= min && r.size <= max, `${min} to ${max}: ${r?.size}`);
  }
  assert.equal((await searchSize(encoder(1e6), {})).q, 0.92);
  assert.equal(await searchSize(encoder(1e6, (k) => k === 1), { max: 100 }), null);
  assert.equal(await searchSize(encoder(1e6, (k) => k === 1), { min: 9e9 }), null);
});

test('the README and the docs describe workbook conversion and PDF shrinking as built', () => {
  const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
  const readme = read('README.md'), reference = read('docs/reference.html'), overview = read('docs/index.html');
  // The options and the attribute that switch the features on.
  for (const name of ['pdfScript', 'data-uploadwhy-pdf', 'sheet', 'uploadwhy-pdf.LICENSES.txt']) {
    assert.ok(readme.includes(name), `README: ${name}`);
    assert.ok(reference.includes(name), `reference: ${name}`);
  }
  assert.ok(read('src/index.js').includes('dataset.uploadwhyPdf') && read('src/fix.js').includes('options.pdfScript') && read('src/fix.js').includes('options.sheet'));
  // The sizes in the text are within a tenth of the built files.
  const kb = (path) => readFileSync(new URL(`../${path}`, import.meta.url)).length / 1024;
  for (const [text, where] of [[readme, 'README'], [overview, 'overview']]) {
    const [main, pdfPart] = [...text.matchAll(/about (\d+) KB/g)].map((m) => Number(m[1]));
    assert.ok(Math.abs(main - kb('dist/uploadwhy.js')) < kb('dist/uploadwhy.js') / 10, `${where}: main script size ${main}`);
    assert.ok(Math.abs(pdfPart - kb('dist/uploadwhy-pdf.js')) < kb('dist/uploadwhy-pdf.js') / 10, `${where}: PDF script size ${pdfPart}`);
  }
  // Every library inside the PDF script has its licence next to it, and is named in the README.
  const lock = JSON.parse(read('package-lock.json')).packages;
  const inside = ['pdf-lib', ...Object.keys(lock['node_modules/pdf-lib'].dependencies)];
  const licences = read('dist/uploadwhy-pdf.LICENSES.txt');
  for (const name of inside) {
    assert.ok(licences.includes(`${name} ${lock[`node_modules/${name}`].version} (`), `licence text for ${name}`);
    assert.ok(readme.includes(name), `README names ${name}`);
    assert.match(lock[`node_modules/${name}`].license, /^(MIT|0BSD|\(MIT AND Zlib\))$/);
  }
  // The main script stays free of libraries: nothing it is built from imports one.
  for (const file of ['index', 'panel', 'panel-css', 'fix', 'diagnose', 'csv', 'rules', 'sniff', 'xlsx']) {
    for (const [, from] of read(`src/${file}.js`).matchAll(/from '([^']+)'/g)) assert.ok(from.startsWith('./'), `src/${file}.js imports ${from}`);
  }
  assert.ok(!read('dist/uploadwhy.js').includes('PDFDocument'));
  assert.ok(!read('dist/uploadwhy-pdf.js').includes('CMapName'), 'the font code of pdf-lib is left out of the build');
  assert.match(readme, /## Decisions made for the owner to confirm/);
  // Sample files: the count in the README, the list on the page, and the folder agree.
  const samples = readdirSync(new URL('../samples/', import.meta.url)).filter((f) => !f.startsWith('.'));
  const words = ['Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen'];
  assert.ok(readme.includes(`${words[samples.length - 13]} invented files`), `${samples.length} sample files`);
  for (const name of samples) assert.ok(read('site.js').includes(`'${name}'`), `site.js lists ${name}`);
});
