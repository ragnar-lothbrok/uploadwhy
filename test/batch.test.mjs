// Several files at once on the page.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { buffer, open } from './helpers.mjs';

const file = (name, sample = name) => ({ name, mimeType: 'application/octet-stream', buffer: buffer(sample) });
const states = (page) => page.locator('#tray-files button').evaluateAll((all) => all.map((b) => [b.querySelector('b').textContent, b.querySelector('span').textContent]));
const settled = (page) => page.waitForFunction(() => { const all = [...document.querySelectorAll('#tray-files span')]; return all.length && !all.some((s) => s.textContent === 'Waiting'); });

test('each file shows its state, keeps its own choices, and follows a change of the rules', async () => {
  const page = await open();
  await page.setInputFiles('#file', [file('a.jpg', 'passport.jpg'), file('b.jpg', 'passport.jpg'), file('locked.pdf')]);
  await settled(page);
  assert.deepEqual(await states(page), [['a.jpg', '2 problems'], ['b.jpg', '2 problems'], ['locked.pdf', '3 problems, needs you']]);
  await page.locator('input[value=crop]').check();
  await page.locator('#tray-files button', { hasText: 'b.jpg' }).click();
  await page.locator('#panel .meta b', { hasText: 'b.jpg' }).waitFor();
  assert.equal(await page.locator('input[value=pad]').isChecked(), true);
  await page.locator('#tray-files button', { hasText: 'a.jpg' }).click();
  await page.locator('#panel .meta b', { hasText: 'a.jpg' }).waitFor();
  assert.equal(await page.locator('input[value=crop]').isChecked(), true);
  await page.selectOption('#preset', 'picture');
  await page.getByText('3 files, 2 meet the rules').waitFor();
  // One file needs no tray.
  await page.setInputFiles('#file', file('scan.pdf'));
  await page.locator('#panel .meta b', { hasText: 'scan.pdf' }).waitFor();
  assert.equal(await page.locator('#tray').isVisible(), false);
  assert.deepEqual(page.problems, []);
  await page.close();
});

test('the ZIP holds good files as they are, fixed copies, and nothing that still breaks a rule', async () => {
  const page = await open();
  await page.selectOption('#preset', 'picture');
  const before = page.requests.length;
  await page.setInputFiles('#file', [file('Zoë.jpg', 'passport.jpg'), file('big.jpg', 'holiday.jpg'), file('zoë.jpg', 'passport.jpg'), file('cut-off.jpg')]);
  await settled(page);
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('#all')]);
  await page.getByText('3 of 4 files are in the ZIP. Left out, because they still break a rule: cut-off.jpg.').waitFor();
  const path = await download.path();
  assert.equal(download.suggestedFilename(), 'uploadwhy-files.zip');
  // Another program has to agree that it is a sound ZIP.
  const read = (code) => execFileSync('python3', ['-I', '-c', `import zipfile,sys,json,hashlib\nz=zipfile.ZipFile(sys.argv[1])\n${code}`, path]).toString().trim();
  assert.equal(read('print(z.testzip())'), 'None');
  assert.deepEqual(JSON.parse(read('print(json.dumps([i.filename for i in z.infolist()]))')), ['Zoë.jpg', 'big-fixed.jpg', 'zoë (2).jpg']);
  assert.equal(Number(read('print(z.infolist()[0].file_size)')), buffer('passport.jpg').length);
  assert.ok(Number(read('print(z.infolist()[1].file_size)')) <= 500000);
  assert.deepEqual(page.requests.slice(before).filter((r) => !r.url().startsWith('blob:') && !r.url().includes('/samples/')).map((r) => r.url()), []);
  await page.close();
});

test('when nothing can be made good, the page says so and downloads nothing', async () => {
  const page = await open();
  await page.setInputFiles('#file', [file('locked.pdf'), file('empty.pdf')]);
  await settled(page);
  await page.click('#all');
  await page.getByText('None of these files can be made to meet the rules here.').waitFor();
  assert.equal(await page.locator('#all').isEnabled(), true);
  await page.close();
});
