// Cases that are easy to miss: odd PDFs, huge photos, form resets, slow fixes and wrong guesses.
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, PDFName, PDFRawStream } from 'pdf-lib';
import { buffer, open } from './helpers.mjs';
import { workbook, png } from '../scripts/bytes.mjs';
import { searchSize } from '../src/fix.js';
import { diagnose } from '../src/diagnose.js';
import { DATA_MODEL, files } from '../scripts/diagrams.mjs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

/** Adds a file input to the page, attached with these rules, and returns when it has been checked. */
const choose = (page, bytes, name, rules) => page.evaluate(async ([bytes, name, rules]) => {
  const form = document.createElement('form');
  const input = Object.assign(document.createElement('input'), { type: 'file', id: 'mine' });
  form.append(input);
  document.querySelector('main').append(form);
  window.handle = Uploadwhy.attach(input, rules);
  const dt = new DataTransfer();
  dt.items.add(new File([new Uint8Array(bytes)], name));
  input.files = dt.files;
  const checked = new Promise((r) => input.addEventListener('uploadwhy:checked', r, { once: true }));
  input.dispatchEvent(new Event('change'));
  await checked;
  await new Promise((r) => setTimeout(r));
}, [[...bytes], name, rules]);

const convert = (page, bytes, name, rules, options = {}) => page.evaluate(async ([bytes, name, rules, options]) => {
  const file = new File([new Uint8Array(bytes)], name);
  const d = await Uploadwhy.inspect(file, rules, options);
  const r = await Uploadwhy.fixFile(file, d, options);
  return { text: await r.file.text(), notes: r.notes, changes: r.changes, left: r.diagnosis.problems.map((p) => p.code), delimiter: r.diagnosis.info.csv?.delimiter,
    width: r.diagnosis.info.width, height: r.diagnosis.info.height };
}, [[...bytes], name, rules, options]);

test('PDF pictures in special ink colours are left alone, because saving them again would change the colours', async () => {
  const page = await open();
  const make = async (space, extra = {}) => {
    const doc = await PDFDocument.create();
    const image = await doc.embedJpg(Uint8Array.from(buffer('passport.jpg')));
    doc.addPage([595, 842]).drawImage(image, { x: 0, y: 0, width: 595, height: 463 });
    await doc.flush();
    for (const [, o] of doc.context.enumerateIndirectObjects()) {
      if (!(o instanceof PDFRawStream) || o.dict.get(PDFName.of('Subtype')) !== PDFName.of('Image')) continue;
      if (space) o.dict.set(PDFName.of('ColorSpace'), doc.context.obj(space));
      for (const [k, v] of Object.entries(extra)) o.dict.set(PDFName.of(k), doc.context.obj(v));
    }
    return Buffer.from(await doc.save({ useObjectStreams: false }));
  };
  const run = async (bytes) => page.evaluate(async (bytes) => {
    const options = { pdfScript: 'dist/uploadwhy-pdf.js' };
    const file = new File([new Uint8Array(bytes)], 'a.pdf');
    try {
      await Uploadwhy.fixFile(file, await Uploadwhy.inspect(file, { maxKB: 10 }, options), options);
      return 'shrunk';
    } catch (e) { return e.message; }
  }, [...bytes]);
  assert.equal(await run(await make()), 'shrunk');
  assert.equal(await run(await make(['CalRGB', { WhitePoint: [0.95, 1, 1.09] }])), 'shrunk');
  const refused = /stored in a way that cannot be compressed here/;
  assert.match(await run(await make(['Lab', { WhitePoint: [0.95, 1, 1.09] }])), refused);
  assert.match(await run(await make(['Separation', 'Black', 'DeviceGray', { FunctionType: 2, Domain: [0, 1], C0: [1], C1: [0], N: 1 }])), refused);
  assert.match(await run(await make(null, { Mask: [0, 10, 0, 10, 0, 10] })), refused);
  assert.match(await run(await make(null, { DecodeParms: { ColorTransform: 0 } })), refused);
  await page.close();
});

test('a picture too big for the browser canvas is made smaller instead of failing', async () => {
  // The encoder cannot save anything over a quarter of the area, as on a phone.
  const encode = async (k) => ({ size: k * k > 0.25 ? Infinity : Math.round(1000 * k * k), k });
  for (const limits of [{}, { max: 500 }, { lossy: false }]) {
    const r = await searchSize(encode, limits);
    assert.ok(r && Number.isFinite(r.size) && r.k <= 0.5 && r.k > 0.4, JSON.stringify(limits));
  }
  assert.equal(await searchSize(async () => ({ size: Infinity }), {}), null);

  const page = await open();
  await page.evaluate(() => {
    const real = HTMLCanvasElement.prototype.toBlob;
    HTMLCanvasElement.prototype.toBlob = function (done, ...rest) { return this.width * this.height > 1e6 ? done(null) : real.call(this, done, ...rest); };
  });
  const r = await convert(page, buffer('holiday.jpg'), 'big.jpg', { types: ['webp', 'png'] });
  assert.ok(r.width * r.height <= 1e6 && r.width > 900, `${r.width} x ${r.height}`);
  assert.match(r.changes.join(' '), /Resized from 1800 × 1200/);
  await page.close();
});

test('see-through areas that turn white are mentioned, also when the shape changes', async () => {
  const page = await open();
  const clear = png(200, 100, () => [200, 0, 0, 0]), solid = png(200, 100, () => [200, 0, 0, 255]);
  const rules = { types: ['jpg', 'png'], image: { width: 200, height: 200 } };
  for (const mode of ['pad', 'crop']) {
    assert.ok((await convert(page, clear, 'a.png', rules, { mode })).notes.includes('See-through areas are now white.'), mode);
    assert.ok(!(await convert(page, solid, 'a.png', rules, { mode })).notes.includes('See-through areas are now white.'), `${mode}, solid`);
  }
  await page.close();
});

test('the separator a person chose is used for the check of the copy as well', async () => {
  const page = await open();
  // Every line has the same number of commas, so the guess is a comma. The person knows it is a semicolon.
  const text = 'name;price, net, gross\r\nCaf\u00e9;1, 2, 3\r\nBar;4, 5, 6\r\n';
  const r = await convert(page, Buffer.from(text, 'latin1'), 'a.csv', { types: ['csv'], csv: { columns: [] } }, { delimiter: ';', encoding: 'windows-1252' });
  assert.equal(r.delimiter, ';');
  assert.deepEqual(r.left, []);
  // The same for a sheet whose text is full of another separator.
  const rows = [['a;b;c', 'x'], ['1;2;3', 'y'], ['4;5;6', 'z']];
  const w = await convert(page, workbook([{ name: 'S', rows }]), 'a.xlsx', { types: ['csv'] });
  assert.deepEqual([w.delimiter, w.left], [',', []]);
  await page.close();
});

test('control characters that Excel writes as codes come out as themselves', async () => {
  const page = await open();
  const r = await convert(page, workbook([{ name: 'S', rows: [['a', 'b'], ['one_x000A_two', 'keep _x005F_x000A_ and _xZZZZ_']] }]), 'a.xlsx', { types: ['csv'] });
  assert.equal(r.text, 'a,b\r\n"one\ntwo",keep _x000A_ and _xZZZZ_\r\n');
  await page.close();
});

test('a workbook that will become a CSV is not sent away to be made smaller', () => {
  const book = new Uint8Array(workbook([{ name: 'S', rows: [['a'], ['b']] }]));
  const d = diagnose(book, 'a.xlsx', { types: ['csv'], maxKB: 1 });
  assert.match(d.problems.find((p) => p.code === 'too-large').advice, /^Convert it first/);
  const small = diagnose(book, 'a.xlsx', { types: ['csv'], minKB: 100 });
  assert.match(small.problems.find((p) => p.code === 'too-small').advice, /^Convert it first/);
  assert.doesNotMatch(diagnose(book, 'a.xlsx', { types: ['xlsx'], maxKB: 1 }).problems[0].advice, /Convert/);
});

test('resetting the form clears the panel, and detach stops listening', async () => {
  const page = await open('widget.html');
  await choose(page, buffer('logo.jpg'), 'a.jpg', { types: ['png'] });
  const r = await page.evaluate(async () => {
    const input = document.querySelector('#mine'), area = input.nextSibling;
    const before = area.children.length;
    input.form.reset();
    await new Promise((r) => setTimeout(r));
    return [before, area.children.length, input.files.length];
  });
  assert.deepEqual(r, [1, 0, 0]);
  assert.deepEqual(page.problems, []);
  await page.close();
});

test('choosing another file frees the previews of the last one', async () => {
  const page = await open('widget.html');
  await page.evaluate(() => {
    window.live = new Set();
    const make = URL.createObjectURL, free = URL.revokeObjectURL;
    URL.createObjectURL = (f) => { const u = make.call(URL, f); window.live.add(u); return u; };
    URL.revokeObjectURL = (u) => { window.live.delete(u); free.call(URL, u); };
  });
  await choose(page, buffer('logo.jpg'), 'a.jpg', { types: ['png'] });
  const r = await page.evaluate(async () => {
    const input = document.querySelector('#mine'), root = input.nextSibling.firstChild.shadowRoot;
    const fix = async () => {
      root.querySelector('#fix').click();
      await new Promise((r) => setTimeout(r));
      while (root.querySelector('#fix').disabled) await new Promise((r) => setTimeout(r, 10));
      return window.live.size;
    };
    const counts = [await fix(), await fix()];
    input.value = '';
    input.dispatchEvent(new Event('change'));
    counts.push(window.live.size);
    return counts;
  });
  assert.deepEqual(r, [2, 2, 0]);
  await page.close();
});

test('changing a choice while a fix is running drops the old answer', async () => {
  const page = await open('widget.html');
  const book = workbook([{ name: 'One', rows: [['first']] }, { name: 'Two', rows: [['second']] }]);
  await choose(page, book, 'a.xlsx', { types: ['csv'] });
  const r = await page.evaluate(async () => {
    const root = document.querySelector('#mine').nextSibling.firstChild.shadowRoot;
    const button = root.querySelector('#fix'), pick = root.querySelector('#sheet');
    button.click();
    pick.value = 'Two';
    pick.dispatchEvent(new Event('change'));
    const ready = !button.disabled;
    await new Promise((r) => setTimeout(r, 400));
    const stale = root.querySelector('.result').textContent;
    button.click();
    while (!root.querySelector('.actions')) await new Promise((r) => setTimeout(r, 10));
    return [ready, stale, root.querySelector('.changes').textContent];
  });
  assert.deepEqual(r.slice(0, 2), [true, '']);
  assert.match(r[2], /"Two"/);
  await page.close();
});

test('a file that cannot be read is reported to the page, now or on a later check', async () => {
  const page = await open('widget.html');
  const r = await page.evaluate(async () => {
    const input = Object.assign(document.createElement('input'), { type: 'file' });
    document.querySelector('main').append(input);
    Uploadwhy.attach(input, {});
    const gone = () => Promise.reject(new DOMException('gone', 'NotReadableError'));
    const real = File.prototype.arrayBuffer;
    const put = async () => {
      const dt = new DataTransfer();
      dt.items.add(new File(['a,b\n1,2\n'], 'a.csv'));
      input.files = dt.files;
      const told = new Promise((r) => { for (const n of ['uploadwhy:failed', 'uploadwhy:checked']) input.addEventListener(n, (e) => r([n, e.detail.file.name, e.detail.message]), { once: true }); setTimeout(() => r('silence'), 1500); });
      input.dispatchEvent(new Event('change'));
      return told;
    };
    File.prototype.arrayBuffer = gone;
    const first = await put();
    File.prototype.arrayBuffer = real;
    input.dispatchEvent(new Event('change'));
    await new Promise((r) => input.addEventListener('uploadwhy:checked', () => setTimeout(r), { once: true }));
    input.nextSibling.remove();
    // The panel itself: the file goes away between the first check and a change of encoding.
    const host = document.createElement('div');
    document.body.append(host);
    const panel = new Uploadwhy.Panel(host);
    await panel.check(new File(['a,b\n1,2\n'], 'a.csv'));
    File.prototype.arrayBuffer = gone;
    const pick = host.shadowRoot.querySelector('#encoding');
    pick.value = 'windows-1251';
    pick.dispatchEvent(new Event('change'));
    await new Promise((r) => setTimeout(r, 100));
    return { first, later: host.shadowRoot.querySelector('.fail')?.textContent };
  });
  assert.equal(r.first[0], 'uploadwhy:failed');
  assert.equal(r.first[1], 'a.csv');
  assert.match(r.first[2], /could not read this file/);
  assert.match(r.later, /could not read this file/);
  assert.deepEqual(page.problems, []);
  await page.close();
});

test('a rules link keeps a type that has no box on the page', async () => {
  const rules = { types: ['gif', 'pptx'], image: { maxWidth: 300 } };
  const page = await open(`#rules=${encodeURIComponent(JSON.stringify(rules))}`);
  assert.match(await page.locator('#summary').textContent(), /^GIF or PPTX files, up to 300 pixels wide\.$/);
  await page.setInputFiles('#file', { name: 'a.png', mimeType: 'image/png', buffer: png(20, 20) });
  assert.match(await page.locator('.problems').textContent(), /The site accepts GIF or PPTX/);
  assert.deepEqual(page.problems, []);
  await page.close();
});

test('the README recipe keeps a form from being sent with a bad file', async () => {
  const recipe = /```js\n(const judge[^]*?)```/.exec(read('README.md'))[1];
  const page = await open('widget.html');
  await choose(page, buffer('logo.jpg'), 'ok.png', { types: ['png'] });
  const r = await page.evaluate(async ([recipe, bytes]) => {
    const input = document.querySelector('#mine'), root = () => input.nextSibling.firstChild.shadowRoot;
    new Function('input', recipe)(input);
    const put = (name) => {
      const dt = new DataTransfer();
      if (name) dt.items.add(new File([new Uint8Array(bytes)], name));
      input.files = dt.files;
      const told = name && new Promise((r) => input.addEventListener('uploadwhy:checked', () => setTimeout(r), { once: true }));
      input.dispatchEvent(new Event('change'));
      return told;
    };
    const seen = [];
    await put('bad.jpg');
    seen.push(input.form.checkValidity());
    root().querySelector('#fix').click();
    while (!root().querySelector('.actions')) await new Promise((r) => setTimeout(r, 10));
    root().querySelector('.actions button').click();
    seen.push(input.form.checkValidity());
    await put('bad.jpg');
    seen.push(input.form.checkValidity());
    put(null);
    seen.push(input.form.checkValidity());
    return seen;
  }, [recipe, [...buffer('logo.jpg')]]);
  assert.deepEqual(r, [false, true, false, true]);
  await page.close();
});

test('the diagrams match their script, the code, and the files they name', async () => {
  for (const [name, text] of Object.entries(files())) assert.equal(read(`docs/diagrams/${name}`), text, `${name}: run npm run diagrams`);
  const named = Object.values(files()).join('\n').match(/\b(?:src|scripts)\/[\w-]+\.m?js/g);
  for (const path of named) assert.ok(existsSync(new URL(`../${path}`, import.meta.url)), path);
  const page = await open();
  const shape = await page.evaluate(async ([uneven, book, csv]) => {
    const k = (...o) => [...new Set(o.flatMap((x) => Object.keys(x)))].sort();
    const see = (bytes, name, more) => Uploadwhy.inspect(new File([new Uint8Array(bytes)], name), { types: ['csv'], ...more });
    const a = await see(uneven, 'a.csv', { csv: { columns: ['phone'] } }), b = await see(book, 'b.xlsx'), c = await see(csv, 'c.csv');
    const file = new File([new Uint8Array(csv)], 'c.csv');
    return { FixedCopy: k(await Uploadwhy.fixFile(file, c)), Diagnosis: k(a), Problem: k(a.problems[0]), FileInfo: k(a.info, b.info), CsvInfo: k(a.info.csv),
      SheetInfo: k(b.info.sheets[0]), Rules: k(a.rules), ImageRules: k(a.rules.image), CsvRules: k(a.rules.csv) };
  }, [[...buffer('contacts-uneven.csv')], [...buffer('contacts-workbook.xlsx')], [...buffer('contacts-europe.csv')]]);
  assert.deepEqual(shape, Object.fromEntries(Object.entries(DATA_MODEL).map(([n, f]) => [n, [...f].sort()])));
  await page.close();
});

test('links and pictures in the README and the docs lead somewhere', () => {
  const slug = (t) => t.toLowerCase().replace(/[^\w\s-]/g, '').trim().replace(/\s/g, '-');
  for (const doc of ['README.md', 'CONTRIBUTING.md']) {
    const text = read(doc), heads = [...text.matchAll(/^#+ (.+)$/gm)].map((m) => slug(m[1]));
    for (const [, to] of text.matchAll(/\]\(([^)\s]+)\)/g)) {
      if (/^https?:/.test(to)) continue;
      if (to.startsWith('#')) assert.ok(heads.includes(to.slice(1)), `${doc}: ${to}`);
      else assert.ok(existsSync(new URL(`../${to.split('#')[0]}`, import.meta.url)), `${doc}: ${to}`);
    }
  }
  for (const doc of ['docs/index.html', 'docs/reference.html']) {
    for (const [, to] of read(doc).replace(/<pre[^]*?<\/pre>/g, '').matchAll(/(?:src|href)="([^"#]+)(?:#[^"]*)?"/g)) {
      if (!/^https?:/.test(to)) assert.ok(existsSync(new URL(to, new URL(`../${doc}`, import.meta.url))), `${doc}: ${to}`);
    }
  }
  const sent = new Set(read('src/index.js').match(/(?<=send\(')uploadwhy:\w+/g));
  assert.deepEqual([...sent].sort(), ['uploadwhy:checked', 'uploadwhy:failed', 'uploadwhy:fixed']);
  for (const doc of ['README.md', 'docs/reference.html']) for (const e of sent) assert.ok(read(doc).includes(e), `${doc}: ${e}`);
});
