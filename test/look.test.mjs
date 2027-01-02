// The bench, the two colour themes, and the details search engines and link previews read.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buffer, open } from './helpers.mjs';
import panelCss from '../src/panel-css.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const SITE = 'https://ragnar-lothbrok.github.io/uploadwhy/';
const PAGES = { '': 'index.html', 'widget.html': 'widget.html', 'docs/': 'docs/index.html', 'docs/reference.html': 'docs/reference.html' };

test('the page opens with a sample and its fixed copy, and a chosen file takes their place', async () => {
  const page = await open();
  await page.locator('#panel a[download]').waitFor();
  assert.equal(await page.locator('.sample-note').isVisible(), true);
  assert.deepEqual(await page.locator('.tags .tab b').allTextContents(), ['1', '2']);
  assert.equal(await page.locator('.cleared .tab').count(), 2);
  assert.match(await page.textContent('.sizes'), /Allowed 20 KB to 100 KB.*Your file 15 KB.*Fixed copy 22 KB/);
  assert.equal(await page.evaluate(() => document.activeElement === document.body), true, 'the sample does not take the focus');
  await page.selectOption('#preset', 'csv');
  await page.locator('#panel .meta b', { hasText: 'contacts-europe.csv' }).waitFor();
  await page.selectOption('#preset', 'own');
  await page.getByText('The bench is empty').waitFor();
  await page.selectOption('#preset', 'photo');
  await page.setInputFiles('#file', { name: 'mine.jpg', mimeType: 'image/jpeg', buffer: buffer('passport.jpg') });
  await page.locator('#panel .meta b', { hasText: 'mine.jpg' }).waitFor();
  assert.equal(await page.locator('.sample-note').isVisible(), false);
  // Other rules now keep the person's own file on the bench.
  await page.selectOption('#preset', 'csv');
  await page.getByText('The site does not accept').first().waitFor();
  assert.equal(await page.locator('#panel .meta b').first().textContent(), 'mine.jpg');
  assert.deepEqual(page.problems, []);
  await page.close();
});

test('tags say which faults are fixed here and which need the person, and a changed choice clears the copy', async () => {
  const page = await open();
  await page.locator('#panel a[download]').waitFor();
  await page.locator('input[value=crop]').check();
  assert.equal(await page.locator('.cleared').count(), 0);
  assert.equal(await page.getByText('The fixed copy goes here').isVisible(), true);
  await page.click('#samples-box summary');
  await page.locator('#samples button', { hasText: 'locked.pdf' }).click();
  await page.locator('#panel .meta b', { hasText: 'locked.pdf' }).waitFor();
  assert.equal(await page.locator('.tab.hand').count(), 1);
  assert.equal(await page.locator('.space').count(), 0, 'no place for a copy that cannot be made');
  await page.close();
});

test('light and dark follow the system, the switch turns them round, and nothing is stored', async () => {
  for (const colorScheme of ['light', 'dark']) {
    const page = await open('', { colorScheme });
    await page.locator('#panel a[download]').waitFor();
    for (const path of Object.keys(PAGES)) {
      if (path) await page.goto(new URL(path, page.url().replace(/(docs\/.*|[\w-]+\.html)$/, '')).href);
      const light = () => page.evaluate(() => {
        const sum = (el) => getComputedStyle(el).backgroundColor.match(/\d+/g).slice(0, 3).reduce((a, b) => a + +b, 0) > 380;
        const panel = document.querySelector('#panel')?.shadowRoot.querySelector('.panel');
        return [sum(document.body), panel ? sum(panel) : sum(document.body)];
      });
      const expected = colorScheme === 'light';
      assert.deepEqual(await light(), [expected, expected], `${path} ${colorScheme}`);
      await page.getByRole('switch', { name: 'Switch light and dark' }).click();
      assert.deepEqual(await light(), [!expected, !expected], `${path} ${colorScheme}, switched`);
    }
    assert.deepEqual(await page.evaluate(() => [localStorage.length, sessionStorage.length, document.cookie]), [0, 0, '']);
    assert.deepEqual(page.problems, []);
    await page.close();
  }
});

test('the widget is light on a page without a colour scheme, follows one that has it, and keeps the colours a site sets', async () => {
  const page = await open('widget.html', { colorScheme: 'dark' });
  const seen = await page.evaluate(async (bytes) => {
    const look = async (style) => {
      const box = document.createElement('div');
      for (const [k, v] of Object.entries(style)) box.style.setProperty(k, v);
      document.body.append(box);
      const host = box.appendChild(document.createElement('div'));
      const panel = new Uploadwhy.Panel(host, { rules: { types: ['png'] } });
      await panel.check(new File([new Uint8Array(bytes)], 'a.jpg'));
      const css = (s) => getComputedStyle(host.shadowRoot.querySelector(s)).backgroundColor;
      return [css('.panel'), css('.main'), css('.tab')];
    };
    return [await look({ 'color-scheme': 'normal' }), await look({ 'color-scheme': 'dark' }), await look({ 'color-scheme': 'normal', '--uploadwhy-accent': 'rgb(1, 2, 3)', '--uploadwhy-tag': 'rgb(4, 5, 6)' })];
  }, [...buffer('logo.jpg')]);
  assert.equal(seen[0][0], 'rgb(251, 252, 251)');
  assert.equal(seen[1][0], 'rgb(22, 32, 29)');
  assert.deepEqual(seen[2], ['rgb(251, 252, 251)', 'rgb(1, 2, 3)', 'rgb(4, 5, 6)']);
  await page.close();
});

test('text and controls have enough contrast in both themes, and the panel uses the colours of the page', () => {
  const css = read('theme.css');
  const pairs = {};
  for (const [, name, light, dark] of css.matchAll(/--([\w-]+):light-dark\((#\w+),(#\w+)\)/g)) pairs[name] = [light, dark];
  for (const [, name, both] of css.matchAll(/--(on-mat|on-tag):(#\w+)/g)) pairs[name] = [both, both];
  const plain = css.split('@supports')[0];
  for (const [name, [light]] of Object.entries(pairs)) assert.ok(plain.includes(`--${name}:${light};`), `${name} has the same light colour for older browsers`);
  for (const [, name, light, dark] of panelCss.matchAll(/--uploadwhy-([\w-]+),light-dark\((#\w+),(#\w+)\)/g)) {
    assert.deepEqual(pairs[name === 'bg' ? 'card' : name], [light, dark], name);
  }
  const full = (c) => (c.length === 4 ? [...c.slice(1)].map((x) => x + x) : c.slice(1).match(/../g)).map((x) => parseInt(x, 16) / 255);
  const light = (c) => full(c).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((t, v, i) => t + v * [0.2126, 0.7152, 0.0722][i], 0);
  const ratio = (a, b) => { const [x, y] = [light(a), light(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
  for (const [ink, grounds] of Object.entries({ ink: ['bench', 'card', 'tint'], soft: ['bench', 'card', 'tint'], accent: ['bench', 'card', 'tint'], bad: ['bench', 'card', 'tint'], good: ['card'], 'on-accent': ['accent'], 'on-tag': ['tag'], 'on-mat': ['mat', 'mat-line'] })) {
    for (const ground of grounds) for (const i of [0, 1]) {
      const r = ratio(pairs[ink][i], pairs[ground][i]);
      assert.ok(r >= 4.5, `${ink} on ${ground}, ${i ? 'dark' : 'light'}: ${r.toFixed(2)}`);
    }
  }
  for (const [ink, ground] of [['#ffffff', '#a92a1c'], ['#12221e', '#dce6e2'], ['#0b3319', '#a9f0c1']]) assert.ok(ratio(ink, ground) >= 4.5);
});

test('no page scrolls sideways at any common width', async () => {
  const page = await open();
  await page.locator('#panel a[download]').waitFor();
  const base = page.url();
  for (const path of Object.keys(PAGES)) {
    if (path) await page.goto(base + path);
    for (const width of [360, 768, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      assert.ok(over <= 0, `${path} at ${width}: ${over}`);
    }
  }
  await page.close();
});

test('every page has its own title, description, address and preview picture', () => {
  const seen = new Set();
  for (const [path, file] of Object.entries(PAGES)) {
    const html = read(file);
    const meta = (name) => new RegExp(`<meta (?:name|property)="${name}" content="([^"]*)">`).exec(html)?.[1];
    const title = /<title>([^<]+)<\/title>/.exec(html)[1];
    assert.ok(title.length <= 60, title);
    assert.ok(meta('description').length >= 120 && meta('description').length <= 155, `${file}: ${meta('description').length}`);
    for (const text of [title, meta('description')]) { assert.ok(!seen.has(text), text); seen.add(text); }
    assert.ok(html.includes(`<link rel="canonical" href="${SITE}${path}">`));
    assert.equal(meta('og:url'), SITE + path);
    for (const kind of ['og', 'twitter']) {
      assert.equal(meta(`${kind}:title`), title);
      assert.equal(meta(`${kind}:description`), meta('description'));
      assert.equal(meta(`${kind}:image`), `${SITE}docs/images/preview.png`);
    }
    assert.match(html, /<html lang="en">/);
    const levels = [...html.matchAll(/<h([1-6])[ >]/g)].map((m) => +m[1]);
    assert.equal(levels.filter((l) => l === 1).length, 1, file);
    levels.reduce((a, b) => { assert.ok(b - a <= 1, `${file}: a heading level is skipped`); return b; }, 0);
    for (const [img] of html.matchAll(/<img [^>]*>/g)) assert.match(img, /alt="[^"]{10,}"/);
  }
  const png = readFileSync(new URL('../docs/images/preview.png', import.meta.url));
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1200, 630]);
  const listed = [...read('sitemap.xml').matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  assert.deepEqual(listed, Object.keys(PAGES).map((p) => SITE + p));
  assert.ok(read('robots.txt').includes(`${SITE}sitemap.xml`));
});

test('the structured data is valid and claims nothing that is not so', () => {
  const html = read('index.html');
  const blocks = [...html.matchAll(/<script type="application\/ld\+json">([^]*?)<\/script>/g)];
  assert.equal(blocks.length, 1);
  const data = JSON.parse(blocks[0][1]);
  assert.deepEqual([data['@type'], data.name, data.url, data.isAccessibleForFree], ['WebApplication', 'uploadwhy', SITE, true]);
  assert.ok(html.includes(`<meta name="description" content="${data.description}">`));
  for (const key of ['aggregateRating', 'review', 'offers', 'interactionStatistic']) assert.ok(!(key in data), key);
});
