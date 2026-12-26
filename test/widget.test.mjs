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
