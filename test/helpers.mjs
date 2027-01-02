// Opens the real pages in Chrome for the browser tests.
import { after, before } from 'node:test';
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { serve } from '../scripts/serve.mjs';

let server, browser;
export let base;
before(async () => {
  server = await serve();
  base = `http://127.0.0.1:${server.address().port}/`;
  browser = await chromium.launch({ channel: 'chrome' });
});
after(async () => { await browser?.close(); server?.close(); });

export async function open(path = '', options = {}) {
  const page = await browser.newPage({ viewport: { width: 375, height: 812 }, ...options });
  page.problems = [];
  page.requests = [];
  page.on('console', (m) => m.type() === 'error' && page.problems.push(m.text()));
  page.on('pageerror', (e) => page.problems.push(e.message));
  page.on('request', (r) => page.requests.push(r));
  await page.goto(base + path);
  return page;
}
export const buffer = (n) => readFileSync(new URL(`../samples/${n}`, import.meta.url));

/** Whether this Chrome can decode the HEVC frames a HEIC photo is made of. It depends on the computer. */
export const opensHeic = (page) => page.evaluate(async () => {
  if (!globalThis.VideoDecoder) return false;
  return (await VideoDecoder.isConfigSupported({ codec: 'hvc1.3.e.L90.b0', codedWidth: 480, codedHeight: 640 })).supported;
});
