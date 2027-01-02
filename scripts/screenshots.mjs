// Takes the pictures of the page for the README, the docs and link previews, using the sample files.
// Needs Google Chrome.
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { serve } from './serve.mjs';

const path = (name) => {
  const url = new URL(`../docs/${name}`, import.meta.url);
  mkdirSync(new URL('.', url), { recursive: true });
  return fileURLToPath(url);
};
const server = await serve();
const browser = await chromium.launch({ channel: 'chrome' });

/** Opens the page with a sample on the bench and its fixed copy beside it. */
async function open(width, height, colorScheme = 'light', sample = '') {
  const page = await browser.newPage({ viewport: { width, height }, colorScheme, reducedMotion: 'reduce' });
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  await page.locator('#panel a[download]').waitFor();
  if (sample) {
    await page.click('#samples-box summary');
    await page.locator('#samples button', { hasText: sample }).click();
    await page.locator('#panel .meta b', { hasText: sample }).waitFor();
    await page.locator('#fix').click();
    await page.locator('#panel a[download]').waitFor();
  }
  await page.waitForFunction(() => [...document.querySelector('#panel').shadowRoot.querySelectorAll('img')].every((i) => i.complete && i.naturalWidth));
  return page;
}

await Promise.all([
  ['desktop-light.png', 1440, 900, 'light'], ['desktop-dark.png', 1440, 900, 'dark'], ['phone.png', 390, 844, 'light', true],
].map(async ([name, w, h, scheme, fullPage = false]) => {
  const page = await open(w, h, scheme);
  await page.screenshot({ path: path(`screenshots/${name}`), fullPage });
  await page.close();
}));

await Promise.all([['passport.jpg', 'photo.png'], ['contacts-workbook.xlsx', 'workbook.png']].map(async ([sample, name]) => {
  const page = await open(1240, 900, 'light', sample);
  await page.locator('#bench').screenshot({ path: path(`images/${name}`) });
  await page.close();
}));

// Several files at once.
const many = await open(1240, 1000);
await many.selectOption('#preset', 'picture');
await many.setInputFiles('#file', ['holiday.jpg', 'passport.jpg', 'iphone-photo.jpg', 'cut-off.jpg'].map((n) => fileURLToPath(new URL(`../samples/${n}`, import.meta.url))));
await many.getByText('1 problem, needs you').waitFor();
await many.locator('#fix').waitFor();
await many.locator('#tray').screenshot({ path: path('images/several.png') });
await many.close();

// The picture shown when someone shares a link: the heading and the bench, 1200 by 630.
const page = await open(1200, 630);
await page.evaluate(() => {
  const css = new CSSStyleSheet();
  css.replaceSync(`.set-up .step,nav,.about,footer,.sample-note{display:none!important}body{overflow:hidden}
    header{padding:1.6rem 2.4rem .4rem!important}main{padding:0 2.4rem!important}.brand{font-size:2rem;min-height:3.4rem}
    .work{grid-template-columns:23rem 1fr!important}h1{font-size:4.6rem;margin-top:2.2rem}.lead{font-size:1.35rem;margin-top:1.4rem}.on-bench{margin-top:-3.6rem;padding:0 1.5rem;background:none}`);
  document.adoptedStyleSheets = [css];
  const inner = new CSSStyleSheet();
  inner.replaceSync('.panel{background:none}.panel>:not(.mat){display:none}');
  const root = document.querySelector('#panel').shadowRoot;
  root.adoptedStyleSheets = [...root.adoptedStyleSheets, inner];
  document.querySelector('.lead').textContent = 'See what is wrong with your photo, PDF or CSV, and get a fixed copy. Nothing is uploaded.';
});
await page.screenshot({ path: path('images/preview.png') });
await browser.close();
server.close();
