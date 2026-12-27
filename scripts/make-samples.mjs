// Makes every file in samples/. Pictures are drawn in Chrome. The HEIC needs macOS (sips);
// elsewhere the committed copy is kept.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { pdf, png, utf16, win1252, withOrientation, workbook, xlsx } from './bytes.mjs';

const dir = new URL('../samples/', import.meta.url).pathname;
const save = (name, data) => { writeFileSync(join(dir, name), data); console.log(name, data.length); };

const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage();
const draw = async (w, h, kind, quality) => Buffer.from(await page.evaluate(async ([w, h, kind, quality]) => {
  const c = new OffscreenCanvas(w, h), x = c.getContext('2d');
  const sky = x.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, '#5b8fd9'); sky.addColorStop(1, '#f6cfa0');
  x.fillStyle = sky; x.fillRect(0, 0, w, h);
  if (kind === 'person') {
    x.fillStyle = '#dfe6f2'; x.fillRect(0, 0, w, h);
    x.fillStyle = '#33415c'; x.beginPath(); x.ellipse(w / 2, h * 1.02, w * 0.3, h * 0.36, 0, 0, 7); x.fill();
    x.fillStyle = '#c98f6b'; x.beginPath(); x.ellipse(w / 2, h * 0.42, h * 0.17, h * 0.23, 0, 0, 7); x.fill();
    x.fillStyle = '#2a211d'; x.beginPath(); x.ellipse(w / 2, h * 0.3, h * 0.185, h * 0.15, 0, Math.PI, 0); x.fill();
  } else {
    x.fillStyle = '#ffe9a8'; x.beginPath(); x.arc(w * 0.72, h * 0.3, h * 0.09, 0, 7); x.fill();
    ['#5a6f8f', '#3d5a5c', '#27413a'].forEach((f, k) => {
      x.fillStyle = f; x.beginPath(); x.moveTo(0, h);
      for (let i = 0; i <= 60; i++) x.lineTo((w * i) / 60, h * (0.55 + k * 0.13) + Math.sin(i / (3 + k) + k * 2) * h * 0.07);
      x.lineTo(w, h); x.fill();
    });
  }
  if (kind === 'grain') {
    let s = 7;
    const d = x.getImageData(0, 0, w, h);
    for (let i = 0; i < d.data.length; i += 4) {
      s = (s * 1103515245 + 12345) & 0x7fffffff;
      const n = ((s >> 16) % 25) - 12;
      for (let k = 0; k < 3; k++) d.data[i + k] += n;
    }
    x.putImageData(d, 0, 0);
  }
  return [...new Uint8Array(await (await c.convertToBlob({ type: 'image/jpeg', quality })).arrayBuffer())];
}, [w, h, kind, quality]));

const holiday = await draw(1800, 1200, 'grain', 0.94);
save('holiday.jpg', holiday);
save('passport.jpg', await draw(900, 700, 'person', 0.9));
// Stored on its side with a note that says "turn me clockwise".
const upright = await draw(480, 640, 'hills', 0.9);
const side = Buffer.from(await page.evaluate(async (bytes) => {
  const b = await createImageBitmap(new Blob([new Uint8Array(bytes)]));
  const c = new OffscreenCanvas(b.height, b.width), x = c.getContext('2d');
  x.translate(0, b.width); x.rotate(-Math.PI / 2); x.drawImage(b, 0, 0);
  return [...new Uint8Array(await (await c.convertToBlob({ type: 'image/jpeg', quality: 0.9 })).arrayBuffer())];
}, [...upright]));
save('sideways.jpg', withOrientation(side, 6));
save('cut-off.jpg', upright.subarray(0, Math.floor(upright.length * 0.6)));
// Two pages that look like a scanned letter: paper grain, a letterhead and lines of "writing".
const scanPage = async (seed) => Buffer.from(await page.evaluate(async (seed) => {
  const w = 1240, h = 1754, c = new OffscreenCanvas(w, h), x = c.getContext('2d');
  x.fillStyle = '#f4f1ea'; x.fillRect(0, 0, w, h);
  x.fillStyle = '#2f4bc7'; x.fillRect(120, 110, 90, 90);
  x.fillStyle = '#1d2433'; x.font = 'bold 44px sans-serif'; x.fillText('Example Housing Office', 240, 170);
  x.font = '30px serif';
  let s = seed;
  const rnd = (n) => (s = (s * 1103515245 + 12345) & 0x7fffffff) % n;
  for (let line = 0; line < 30; line++) {
    let at = 120;
    while (at < 1050 - (line % 7 === 6 ? 500 : 0)) { const len = 40 + rnd(120); x.fillRect(at, 330 + line * 44, len, 4 + rnd(2)); at += len + 18; }
  }
  x.fillText(`Page ${seed} of 2`, 560, 1680);
  const d = x.getImageData(0, 0, w, h);
  for (let i = 0; i < d.data.length; i += 4) { const n = rnd(31) - 15; for (let k = 0; k < 3; k++) d.data[i + k] += n; }
  x.putImageData(d, 0, 0);
  return [...new Uint8Array(await (await c.convertToBlob({ type: 'image/jpeg', quality: 0.9 })).arrayBuffer())];
}, seed));
const scan = await PDFDocument.create();
scan.setTitle('Sample scanned letter'); scan.setProducer('uploadwhy sample maker'); scan.setCreator('uploadwhy sample maker');
scan.setCreationDate(new Date(Date.UTC(2026, 0, 1))); scan.setModificationDate(new Date(Date.UTC(2026, 0, 1)));
const font = await scan.embedFont(StandardFonts.Helvetica);
for (const seed of [1, 2]) {
  const sheet = scan.addPage([595, 842]);
  sheet.drawImage(await scan.embedJpg(Uint8Array.from(await scanPage(seed))), { x: 0, y: 0, width: 595, height: 842 });
  sheet.drawText(`Reference EX-000${seed}`, { x: 60, y: 30, size: 9, font });
}
// The copies below start their own memory block, which pdf-lib needs when it reads a JPEG.
save('scan.pdf', Buffer.from(await scan.save({ useObjectStreams: false })));
await browser.close();

if (process.platform === 'darwin') {
  const tmp = mkdtempSync(join(tmpdir(), 'uploadwhy-'));
  writeFileSync(join(tmp, 'a.jpg'), upright);
  execFileSync('sips', ['-s', 'format', 'heic', join(tmp, 'a.jpg'), '--out', join(dir, 'iphone-photo.jpg')], { stdio: 'ignore' });
  rmSync(tmp, { recursive: true });
}

save('signature.png', png(900, 220, (x, y) => {
  const t = x / 900;
  const line = 110 + Math.sin(t * 38) * 60 * (1 - t * 0.6) + Math.sin(t * 9) * 20;
  const near = Math.abs(y - line) < 7 && x > 60 && x < 840;
  return near ? [25, 35, 80, 255] : [0, 0, 0, 0];
}));
save('logo.jpg', png(240, 240, (x, y) => (Math.hypot(x - 120, y - 120) < 90 ? [47, 75, 199, 255] : [255, 255, 255, 255])));
save('locked.pdf', pdf('This sample is locked', 'sample'));
save('empty.pdf', Buffer.alloc(0));

const contacts = [['name', 'email', 'phone', 'city', 'joined'],
  ['Zoë Müller', 'zoe@example.com', '0301234567', 'Köln', '03/04/2025'],
  ['José Peña', 'jose@example.com', '0912345678', 'A Coruña', '11/02/2025'],
  ['Anna Berg', 'anna@example.com', '0701234567', 'Lund', '25/12/2024'],
  ['Chloé Roux', 'chloe@example.com', '0145678901', 'Orléans', '07/08/2025']];
const join2 = (rows, d) => rows.map((r) => r.join(d)).join('\r\n') + '\r\n';
const euro = contacts.map((r) => [...r]);
euro[2][3] = '"Rúa Real 5; bajo\r\nA Coruña"';
save('contacts-europe.csv', win1252(join2(euro, ';')));
save('contacts-utf16.csv', utf16(join2(contacts, '\t')));
save('contacts-uneven.csv', Buffer.from('name,email,city\nZoë Müller,zoe@example.com,Köln\nJosé Peña,jose@example.com\nAnna Berg,anna@example.com,Lund,Sweden\nChloé Roux,chloe@example.com,Orléans\n'));
save('contacts-excel.csv', xlsx(contacts));
// 45750 is 3 April 2025 in Excel's day count.
const dated = (rows) => rows.map((r, i) => (i ? [...r.slice(0, 4), { n: 45750 + i * 37, style: 'date' }] : r));
save('contacts-workbook.xlsx', workbook([
  { name: 'Contacts', rows: dated(contacts) },
  { name: 'Old list', rows: [['name', 'city'], ['Anna Berg', 'Lund'], ['Jon Aas', 'Oslo']] },
  { name: 'Working', hidden: true, rows: [['note'], ['Not for import']] },
]));
