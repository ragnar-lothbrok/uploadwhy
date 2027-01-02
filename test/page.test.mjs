import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { base, buffer, open, opensHeic } from './helpers.mjs';

test('every sample gives the expected answer on the page, with no uploads or errors', async () => {
  const page = await open();
  // Some browsers can open HEIC and some cannot. Both answers are right, each in its own place.
  const heic = await opensHeic(page);
  const expected = {
    'holiday.jpg': 'fixed', 'passport.jpg': 'fixed', 'iphone-photo.jpg': heic ? 'fixed' : 'HEIC', 'sideways.jpg': 'fixed', 'signature.png': 'fixed', 'logo.jpg': 'fixed',
    'cut-off.jpg': 'end of the file is missing', 'locked.pdf': 'protected with a password', 'empty.pdf': 'is empty',
    'contacts-europe.csv': 'fixed', 'contacts-utf16.csv': 'fixed', 'contacts-uneven.csv': 'wrong number of columns', 'contacts-excel.csv': 'fixed',
    'contacts-workbook.xlsx': 'fixed', 'scan.pdf': 'fixed',
  };
  await page.click('#samples-box summary');
  assert.equal(await page.locator('#samples button').count(), Object.keys(expected).length);
  for (const [name, want] of Object.entries(expected)) {
    await page.locator('#samples button', { hasText: name }).click();
    await page.locator('#panel .meta b', { hasText: name }).waitFor();
    if (want === 'fixed') {
      await page.locator('#fix').click();
      const link = page.locator('#panel a[download]');
      await link.waitFor();
      assert.equal(await page.locator('.result h3').textContent(), 'The fixed copy meets the rules', name);
      const [download] = await Promise.all([page.waitForEvent('download'), link.click()]);
      assert.ok(readFileSync(await download.path()).length > 0);
    } else {
      assert.match(await page.locator('.problems').textContent(), new RegExp(want), name);
      assert.equal(await page.locator('#fix').count(), 0, `${name} must not offer a fix`);
    }
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    assert.ok(wide <= 0, `${name}: page scrolls sideways by ${wide}`);
  }
  assert.deepEqual(page.problems, []);
  for (const r of page.requests) {
    assert.equal(r.method(), 'GET');
    assert.equal(r.postData(), null);
    assert.ok(r.url().startsWith(base) || r.url().startsWith('blob:'), r.url());
  }
  await page.close();
});

test('choosing a file makes no request at all', async () => {
  const page = await open();
  await page.waitForLoadState('networkidle');
  const count = page.requests.filter((r) => !r.url().startsWith('blob:')).length;
  await page.setInputFiles('#file', { name: 'mine.jpg', mimeType: 'image/jpeg', buffer: buffer('passport.jpg') });
  await page.locator('#fix').click();
  await page.locator('#panel a[download]').waitFor();
  assert.equal(page.requests.filter((r) => !r.url().startsWith('blob:')).length, count);
  await page.close();
});

test('works by keyboard alone', async () => {
  const page = await open();
  const focusOn = async (check) => {
    for (let i = 0; i < 40; i++) {
      await page.keyboard.press('Tab');
      if (await page.evaluate(check)) return;
    }
    assert.fail(`never reached ${check}`);
  };
  await focusOn(() => document.activeElement.id === 'file');
  await focusOn(() => document.activeElement.matches('#samples-box summary'));
  await page.keyboard.press('Enter');
  await focusOn(() => document.activeElement.textContent.startsWith('contacts-europe.csv'));
  await page.keyboard.press('Enter');
  await page.locator('#fix').waitFor();
  await focusOn(() => document.activeElement.shadowRoot?.activeElement?.id === 'encoding');
  await page.keyboard.press('m');
  // The page now treats the encoding as chosen, not guessed, which shows the new check has finished.
  await page.getByText('Check that the words look right.').waitFor();
  assert.equal(await page.locator('#encoding').inputValue(), 'macintosh');
  await page.waitForFunction(() => document.querySelector('#panel').shadowRoot.activeElement?.id === 'encoding');
  await focusOn(() => document.activeElement.shadowRoot?.activeElement?.id === 'fix');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelector('#panel').shadowRoot.activeElement?.tagName === 'H3');
  await page.keyboard.press('Tab');
  await focusOn(() => document.activeElement.shadowRoot?.activeElement?.hasAttribute('download'));
  await page.close();
});

test('own rules, a rules link and a bad link', async () => {
  const page = await open(`#rules=${encodeURIComponent('{"types":["pdf"],"maxKB":300}')}`);
  assert.equal(await page.textContent('#summary'), 'PDF files, up to 300 KB.');
  await page.click('#edit summary');
  await page.fill('[name=minKB]', '400');
  await page.press('[name=minKB]', 'Tab');
  assert.match(await page.textContent('#rules-error'), /larger than the maximum/);
  await page.close();
  const bad = await open('#rules=%7Bnope');
  assert.match(await bad.textContent('#rules-error'), /could not be read/);
  await bad.close();
});

test('the docs pages load cleanly, link to each other and fit a phone', async () => {
  const page = await open('docs/');
  assert.match(await page.title(), /overview/);
  await page.getByRole('link', { name: 'Reference' }).first().click();
  await page.waitForURL(/reference\.html$/);
  assert.equal(await page.locator('#code-table tbody tr').count(), 21);
  for (const id of await page.locator('.toc a').evaluateAll((a) => a.map((x) => x.getAttribute('href')))) assert.equal(await page.locator(id).count(), 1, id);
  for (const path of ['docs/', 'docs/reference.html', '', 'widget.html']) {
    await page.goto(base + path);
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    assert.ok(wide <= 0, `${path}: page scrolls sideways by ${wide}`);
    for (const href of await page.locator('a[href]').evaluateAll((a) => a.map((x) => x.href))) {
      if (!href.startsWith(base)) continue;
      assert.equal((await page.request.get(href)).status(), 200, `${path} links to ${href}`);
    }
  }
  await page.getByRole('link', { name: 'Docs' }).click();
  await page.waitForURL(/docs\/$/);
  assert.deepEqual(page.problems, []);
  // blob: addresses are previews of the sample, made by the page itself.
  for (const r of page.requests) assert.ok(r.url().replace(/^blob:/, '').startsWith(base), r.url());
  await page.close();
});
