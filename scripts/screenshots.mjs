// Takes the pictures of the page for the README, using the sample files. Needs Google Chrome.
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { serve } from './serve.mjs';

const dir = new URL('../docs/images/', import.meta.url);
mkdirSync(dir, { recursive: true });
const server = await serve();
const browser = await chromium.launch({ channel: 'chrome' });
await Promise.all([['passport.jpg', 'photo.png'], ['contacts-workbook.xlsx', 'workbook.png']].map(async ([sample, out]) => {
  const page = await browser.newPage({ viewport: { width: 900, height: 900 } });
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  await page.click('#samples-box summary');
  await page.locator('#samples button', { hasText: sample }).click();
  await page.locator('#fix').click();
  await page.locator('#panel a[download]').waitFor();
  await page.waitForFunction(() => [...document.querySelector('#panel').shadowRoot.querySelectorAll('img')].every((i) => i.complete));
  await page.evaluate(() => { document.querySelector('#panel').style.padding = '20px'; });
  await page.locator('#panel').screenshot({ path: fileURLToPath(new URL(out, dir)) });
}));
await browser.close();
server.close();
