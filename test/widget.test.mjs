import test from 'node:test';
import assert from 'node:assert/strict';
import { buffer, open } from './helpers.mjs';

test('widget explains, replaces the file and fires events', async () => {
  const page = await open('widget.html');
  await page.evaluate(() => {
    window.seen = [];
    const input = document.querySelector('#photo');
    for (const n of ['change', 'uploadwhy:checked', 'uploadwhy:fixed']) input.addEventListener(n, (e) => window.seen.push([n, input.files[0]?.name, e.detail?.file?.size ?? null, input.files[0]?.size]));
  });
  await page.setInputFiles('#photo', { name: 'big.jpg', mimeType: 'image/jpeg', buffer: buffer('holiday.jpg') });
  await page.locator('#fix').click();
  await page.getByRole('button', { name: 'Use the fixed copy' }).click();
  const seen = await page.evaluate(() => window.seen);
  assert.deepEqual(seen.map((s) => s.slice(0, 2)), [['change', 'big.jpg'], ['uploadwhy:checked', 'big.jpg'], ['uploadwhy:fixed', 'big-fixed.jpg'], ['change', 'big-fixed.jpg']]);
  assert.ok(seen[2][2] <= 100 * 1024 && seen[2][2] === seen[2][3]);

  await page.setInputFiles('#photo', { name: 'ok.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(await page.evaluate(async () => {
    const c = new OffscreenCanvas(300, 300); c.getContext('2d').fillRect(0, 0, 300, 300);
    return [...new Uint8Array(await (await c.convertToBlob({ type: 'image/jpeg' })).arrayBuffer())];
  })) });
  await page.waitForFunction(() => window.seen.at(-1)[0] === 'uploadwhy:checked' && window.seen.at(-1)[1] === 'ok.jpg');
  assert.equal(await page.locator('.uploadwhy .panel').isVisible(), false, 'quiet for a good file');
  assert.deepEqual(page.problems, []);
  await page.close();
});

test('widget handles several files, no replacing, and detach', async () => {
  const page = await open('widget.html');
  const result = await page.evaluate(async (bytes) => {
    const input = Object.assign(document.createElement('input'), { type: 'file', multiple: true });
    document.querySelector('main').append(input);
    const handle = Uploadwhy.attach(input, { types: ['png'] });
    const dt = new DataTransfer();
    for (const n of ['a.jpg', 'b.jpg']) dt.items.add(new File([new Uint8Array(bytes)], n));
    input.files = dt.files;
    const wait = (n) => new Promise((r) => { let left = n; input.addEventListener('uploadwhy:checked', () => --left || r()); });
    const ready = wait(2);
    input.dispatchEvent(new Event('change'));
    await ready;
    await new Promise((r) => setTimeout(r));
    for (const host of input.nextSibling.children) {
      host.shadowRoot.querySelector('#fix').click();
      while (!host.shadowRoot.querySelector('.actions')) await new Promise((r) => setTimeout(r, 10));
      host.shadowRoot.querySelector('.actions button').click();
    }
    const names = [...input.files].map((f) => f.name);
    handle.detach();
    return { names, gone: !document.querySelector('main > input + .uploadwhy') };
  }, [...buffer('logo.jpg')]);
  assert.deepEqual(result, { names: ['a.png', 'b.png'], gone: true });
  await page.close();
});

test('a mistake in data-uploadwhy is reported in the console, and attach throws', async () => {
  const page = await open('widget.html');
  const r = await page.evaluate(() => {
    const input = Object.assign(document.createElement('input'), { type: 'file' });
    input.dataset.uploadwhy = '{"image":{"widht":300}}';
    document.querySelector('main').append(input);
    Uploadwhy.attachAll();
    let thrown = '';
    try { Uploadwhy.attach(input, { csv: { cols: 1 } }); } catch (e) { thrown = e.message; }
    const watched = !!input.nextSibling;
    input.dataset.uploadwhy = '{"image":{"width":300}}';
    Uploadwhy.attachAll();
    return { thrown, watched, fixed: input.nextSibling?.className };
  });
  assert.match(r.thrown, /Unknown rule "csv\.cols"/);
  assert.deepEqual([r.watched, r.fixed], [false, 'uploadwhy']);
  assert.equal(page.problems.length, 1);
  assert.match(page.problems[0], /not being checked.*Unknown rule "image\.widht"/);
  await page.close();
});

test('results have the shape the README describes', async () => {
  const page = await open('widget.html');
  const keys = await page.evaluate(async (bytes) => {
    const file = new File([new Uint8Array(bytes)], 'c.csv');
    const d = await Uploadwhy.inspect(file, { types: ['csv'], csv: { delimiter: 'comma' } });
    const r = await Uploadwhy.fixFile(file, d);
    let refused = '';
    const empty = new File([], 'a.pdf');
    try { await Uploadwhy.fixFile(empty, await Uploadwhy.inspect(empty, {})); } catch (e) { refused = e.message; }
    const k = (o) => Object.keys(o).sort();
    return { d: k(d), p: k(d.problems[0]), info: k(d.info), csv: k(d.info.csv), r: k(r), rcsv: k(r.csv), row: k(r.csv.changed[0]), refused };
  }, [...buffer('contacts-europe.csv')]);
  assert.deepEqual(keys, {
    d: ['canFix', 'decodable', 'info', 'ok', 'problems', 'rules'],
    p: ['advice', 'code', 'detail', 'fix', 'level', 'title'],
    info: ['animated', 'csv', 'height', 'label', 'name', 'orientation', 'size', 'type', 'width'],
    csv: ['delimiter', 'doubtful', 'encoding', 'fragile', 'header', 'preview', 'rowCount', 'sure'],
    r: ['changes', 'csv', 'diagnosis', 'file', 'notes', 'original', 'sheet'],
    rcsv: ['changed', 'changedCount', 'rowCount'],
    row: ['after', 'before', 'line'],
    refused: 'There is nothing here that can be fixed safely.',
  });
  await page.close();
});

test('a site can use its own words, as plain text, and a misspelt code is an error', async () => {
  const page = await open('widget.html');
  const r = await page.evaluate(async (bytes) => {
    const make = (wording) => {
      const input = Object.assign(document.createElement('input'), { type: 'file' });
      input.dataset.uploadwhy = '{"types":["jpg"],"maxKB":1}';
      input.dataset.uploadwhyWording = wording;
      document.querySelector('main').append(input);
      return input;
    };
    const input = make('{"too-large":{"title":"<b>Too big</b>","detail":"{name} is {size}, we take {maxKB} KB.","fix":"Squeeze. {text}"},"rotation":{"advice":"never shown"}}');
    const wrong = make('{"to-large":{"title":"x"}}');
    Uploadwhy.attachAll();
    const dt = new DataTransfer();
    dt.items.add(new File([new Uint8Array(bytes)], 'me.jpg'));
    input.files = dt.files;
    const told = new Promise((r) => input.addEventListener('uploadwhy:checked', (e) => r(e.detail.diagnosis.problems[0].title), { once: true }));
    input.dispatchEvent(new Event('change'));
    const event = await told;
    const root = input.nextSibling.firstChild.shadowRoot;
    const errors = [];
    for (const w of [{ 'too-large': { titel: 'x' } }, { 'too-large': { title: '{nmae}' } }, { 'too-large': 'x' }]) {
      try { Uploadwhy.attach(wrong, {}, { wording: w }); errors.push('none'); } catch (e) { errors.push(e.message); }
    }
    return { event, tag: root.querySelector('.tab').textContent, item: root.querySelector('.problems li > div').innerText.split('\n').filter(Boolean), errors };
  }, [...buffer('passport.jpg')]);
  assert.equal(r.event, 'The file is too large');
  assert.equal(r.tag, '1<b>Too big</b>');
  assert.deepEqual(r.item, ['<b>Too big</b>', 'me.jpg is 15 KB, we take 1 KB.', 'Fix: Squeeze. Compress it, and make it smaller only if needed']);
  assert.match(r.errors[0], /Unknown part "titel"/);
  assert.match(r.errors[1], /Unknown mark "nmae"/);
  assert.match(r.errors[2], /must be an object/);
  assert.equal(page.problems.length, 1);
  assert.match(page.problems[0], /Unknown problem code "to-large"/);
  await page.close();
});
