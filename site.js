/* global Uploadwhy */
const $ = (id) => document.getElementById(id);
const PRESETS = {
  photo: ['Passport style photo', { types: ['jpg'], minKB: 20, maxKB: 100, image: { width: 413, height: 531 } }],
  signature: ['Signature image', { types: ['jpg', 'png'], minKB: 2, maxKB: 50, image: { minWidth: 200, maxWidth: 600, minHeight: 80, maxHeight: 300 } }],
  picture: ['Any picture up to 500 KB', { types: ['jpg', 'png'], maxKB: 500 }],
  csv: ['Contact list (CSV)', { types: ['csv'], maxKB: 2048, csv: { columns: ['name', 'email', 'phone'], delimiter: 'comma', encoding: 'utf-8' } }],
  pdf: ['PDF document up to 2 MB', { types: ['pdf'], maxKB: 2048 }],
  pdfsmall: ['PDF document up to 500 KB', { types: ['pdf'], maxKB: 500 }],
  own: ['My own rules', {}],
};
const SAMPLES = [
  ['holiday.jpg', 'picture', 'A photo that is over the size limit'],
  ['passport.jpg', 'photo', 'A photo with the wrong shape'],
  ['iphone-photo.jpg', 'picture', 'A HEIC photo with a .jpg name'],
  ['sideways.jpg', 'picture', 'A photo that relies on a rotation note'],
  ['signature.png', 'signature', 'A signature that is too wide'],
  ['logo.jpg', 'picture', 'A PNG with a .jpg name'],
  ['cut-off.jpg', 'picture', 'A download that stopped early'],
  ['locked.pdf', 'pdf', 'A PDF with a password'],
  ['scan.pdf', 'pdfsmall', 'A scanned letter that is over the size limit'],
  ['empty.pdf', 'pdf', 'A file with nothing in it'],
  ['contacts-europe.csv', 'csv', 'Semicolons and the wrong encoding'],
  ['contacts-utf16.csv', 'csv', 'Tabs and UTF-16 text'],
  ['contacts-uneven.csv', 'csv', 'Uneven rows and a missing column'],
  ['contacts-excel.csv', 'csv', 'An Excel workbook with a .csv name'],
  ['contacts-workbook.xlsx', 'csv', 'An Excel workbook with three sheets'],
];
const TYPE_CHOICES = ['jpg', 'png', 'webp', 'heic', 'pdf', 'csv', 'xlsx', 'docx', 'txt'];
const IMAGES = ['jpg', 'png', 'webp', 'heic', 'gif', 'bmp', 'tiff', 'avif'];
const form = $('rules');
// The PDF part is fetched from this site the first time someone shrinks a PDF.
const panel = new Uploadwhy.Panel($('panel'), { pdfScript: 'dist/uploadwhy-pdf.js' });
let current = null;
let sample = false; // true while the file on the bench is one of ours, not the person's
// What lies on the bench for each choice until the person brings a file.
const SHOWN = { photo: 'passport.jpg', signature: 'signature.png', picture: 'holiday.jpg', csv: 'contacts-europe.csv', pdf: 'locked.pdf', pdfsmall: 'scan.pdf' };
function state(name) {
  sample = name === 'sample';
  $('bench').dataset.state = name;
}

for (const [key, [label]] of Object.entries(PRESETS)) $('preset').add(new Option(label, key));
function addType(t) {
  const label = document.createElement('label');
  const box = Object.assign(document.createElement('input'), { type: 'checkbox', name: 'types', value: t });
  label.append(box, t.toUpperCase());
  $('types').append(label);
}
TYPE_CHOICES.forEach(addType);

function fill(input) {
  const r = Uploadwhy.normalizeRules(input);
  // A link can name a type that has no box yet, such as GIF.
  for (const t of r.types) if (![...form.querySelectorAll('[name=types]')].some((b) => b.value === t)) addType(t);
  for (const box of form.querySelectorAll('[name=types]')) box.checked = r.types.includes(box.value);
  for (const k of ['minKB', 'maxKB']) form.elements[k].value = r[k] ?? '';
  for (const k of ['minWidth', 'maxWidth', 'minHeight', 'maxHeight']) form.elements[k].value = r.image[k] ?? '';
  form.elements.columns.value = r.csv.columns.join(', ');
  form.elements.delimiter.value = { ',': 'comma', ';': 'semicolon', '\t': 'tab', '|': 'pipe' }[r.csv.delimiter] || '';
  form.elements.encoding.value = r.csv.encoding || 'any';
}

function read() {
  const f = form.elements;
  const v = (k) => f[k].value.trim() || undefined;
  const types = [...form.querySelectorAll('[name=types]:checked')].map((b) => b.value);
  const rules = { types, minKB: v('minKB'), maxKB: v('maxKB') };
  if (!types.length || types.some((t) => IMAGES.includes(t))) {
    rules.image = { minWidth: v('minWidth'), maxWidth: v('maxWidth'), minHeight: v('minHeight'), maxHeight: v('maxHeight') };
  }
  if (!types.length || types.includes('csv')) {
    rules.csv = { columns: v('columns'), delimiter: v('delimiter'), encoding: f.encoding.value === 'any' ? null : f.encoding.value };
  }
  return rules;
}

function describe(rules) {
  const r = Uploadwhy.normalizeRules(rules);
  const parts = [r.types.length ? `${r.types.map((t) => t.toUpperCase()).join(' or ')} files` : 'Any type of file'];
  const span = (a, b, unit) => (a && a === b ? `exactly ${a} ${unit}` : a && b ? `${a} to ${b} ${unit}` : a ? `at least ${a} ${unit}` : `up to ${b} ${unit}`);
  if (r.minKB || r.maxKB) parts.push(span(r.minKB, r.maxKB, 'KB'));
  if (r.image.minWidth || r.image.maxWidth) parts.push(`${span(r.image.minWidth, r.image.maxWidth, 'pixels')} wide`);
  if (r.image.minHeight || r.image.maxHeight) parts.push(`${span(r.image.minHeight, r.image.maxHeight, 'pixels')} high`);
  if (r.csv.columns.length) parts.push(`with the columns ${r.csv.columns.join(', ')}`);
  return `${parts.join(', ')}.`;
}

function apply() {
  const rules = read();
  $('image-rules').hidden = !rules.image;
  $('csv-rules').hidden = !rules.csv;
  try {
    $('summary').textContent = describe(rules);
    $('rules-error').textContent = '';
    panel.rules = rules;
    return true;
  } catch (e) {
    $('rules-error').textContent = e.message;
    return false;
  }
}

let items = []; // the files the person brought, as { file, choices, d, failed }

async function check(file, ours = false) {
  if (!file) return;
  const before = items.find((x) => x.file === current);
  if (before && current !== file && panel.file === current) before.choices = panel.options;
  current = file;
  state(ours ? 'sample' : 'file');
  if (!apply()) { $('edit').open = true; return; }
  $('panel').hidden = false;
  const item = items.find((x) => x.file === file);
  const d = await panel.check(file, item?.choices);
  if (item && current === file) { item.d = d; item.failed = !d; tray(); }
  if (!ours) $('bench').scrollIntoView({ block: 'nearest' });
}

/** Takes the files the person chose. The first goes on the bench, the others wait in the tray. */
async function bring(files) {
  files = [...files];
  if (!files.length) return;
  items = files.map((file) => ({ file }));
  $('all-told').textContent = '';
  tray();
  await check(files[0]);
  await look();
}

let round = 0;
/** Checks the files that are not on the bench, one after the other. */
async function look() {
  const mine = ++round;
  for (const item of items.filter((x) => x.file !== current)) {
    const d = await Uploadwhy.inspect(item.file, panel.rules, { ...item.choices, pdfScript: panel.pdfScript }).catch(() => null);
    if (mine !== round) return;
    item.d = d;
    item.failed = !d;
    tray();
  }
}

const faults = (d) => d.problems.filter((p) => p.level === 'error').length;

function tray() {
  $('tray').hidden = items.length < 2;
  if (items.length < 2) return;
  const good = items.filter((x) => x.d?.ok).length;
  $('tray-title').textContent = `${items.length} files, ${good} ${good === 1 ? 'meets' : 'meet'} the rules`;
  const focus = [...$('tray-files').querySelectorAll('button')].indexOf(document.activeElement);
  $('tray-files').replaceChildren(...items.map(({ file, d, failed }) => {
    const button = Object.assign(document.createElement('button'), { type: 'button' });
    button.setAttribute('aria-pressed', file === current);
    const [look, text] = failed ? ['hand', 'Could not be read'] : !d ? ['wait', 'Waiting'] : d.ok ? ['good', 'Meets the rules']
      : [d.canFix ? 'fix' : 'hand', `${faults(d)} ${faults(d) === 1 ? 'problem' : 'problems'}${d.canFix ? '' : ', needs you'}`];
    button.dataset.look = look;
    button.append(Object.assign(document.createElement('b'), { textContent: file.name }), Object.assign(document.createElement('span'), { textContent: text }));
    button.addEventListener('click', () => check(file));
    const li = document.createElement('li');
    li.append(button);
    return li;
  }));
  if (focus >= 0) $('tray-files').querySelectorAll('button')[focus]?.focus();
}

const CRC = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n; });

/** Puts files in a ZIP as they are. Photos and PDFs are packed already, so nothing is gained by packing again. */
async function zip(files) {
  const parts = [], list = [];
  const names = new Set();
  let at = 0;
  const now = new Date();
  const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  for (const file of files) {
    let name = file.name;
    for (let n = 2; names.has(name.toLowerCase()); n++) name = file.name.replace(/(\.[^.]*)?$/, ` (${n})$1`);
    names.add(name.toLowerCase());
    const title = new TextEncoder().encode(name), body = new Uint8Array(await file.arrayBuffer());
    let crc = -1;
    for (const byte of body) crc = CRC[(crc ^ byte) & 255] ^ (crc >>> 8);
    // The same fields stand before each file and again in the list at the end. 0x800 says the name is UTF-8.
    const head = (size, sign, from) => {
      const v = new DataView(new ArrayBuffer(size));
      v.setUint32(0, sign, true);
      [20, 0x800, 0, time, date].forEach((x, i) => v.setUint16(from + i * 2, x, true));
      [~crc, body.length, body.length].forEach((x, i) => v.setUint32(from + 10 + i * 4, x >>> 0, true));
      v.setUint16(from + 22, title.length, true);
      return v;
    };
    const entry = head(46, 0x02014b50, 6);
    entry.setUint16(4, 20, true);
    entry.setUint32(42, at, true);
    list.push(entry, title);
    parts.push(head(30, 0x04034b50, 4), title, body);
    at += 30 + title.length + body.length;
  }
  const size = list.reduce((n, x) => n + x.byteLength, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  [files.length, files.length].forEach((x, i) => end.setUint16(8 + i * 2, x, true));
  end.setUint32(12, size, true);
  end.setUint32(16, at, true);
  return new Blob([...parts, ...list, end], { type: 'application/zip' });
}

$('all').addEventListener('click', async () => {
  const button = $('all'), told = $('all-told');
  const mine = items;
  const here = items.find((x) => x.file === current);
  if (here && panel.file === current) here.choices = panel.options;
  button.disabled = true;
  const ready = [], left = [];
  try {
    for (const [i, { file, choices }] of mine.entries()) {
      told.textContent = `Working on ${i + 1} of ${mine.length}…`;
      const options = { ...choices, pdfScript: panel.pdfScript };
      try {
        const d = await Uploadwhy.inspect(file, panel.rules, options);
        const r = !d.ok && d.canFix ? await Uploadwhy.fixFile(file, d, options) : null;
        if (d.ok || r?.diagnosis.ok) ready.push(r ? r.file : file); else left.push(file.name);
      } catch { left.push(file.name); }
      if (items !== mine) return;
    }
    if (ready.length) {
      const href = URL.createObjectURL(await zip(ready));
      Object.assign(document.createElement('a'), { href, download: 'uploadwhy-files.zip' }).click();
      setTimeout(() => URL.revokeObjectURL(href), 60000);
    }
    told.textContent = `${ready.length ? `${ready.length} of ${mine.length} files are in the ZIP.` : 'None of these files can be made to meet the rules here.'}${left.length ? ` Left out, because they still break a rule: ${left.join(', ')}.` : ''}`;
  } finally {
    button.disabled = false;
  }
});

async function get(name) {
  const res = await fetch(`samples/${name}`);
  if (!res.ok) throw new Error();
  return new File([await res.arrayBuffer()], name);
}

/** Puts one of the samples on the bench, so the page shows what it does before a file is chosen. */
async function show(key, fixToo) {
  current = null;
  items = [];
  tray();
  panel.clear();
  $('panel').hidden = true;
  state('bare');
  if (!SHOWN[key]) return;
  const file = await get(SHOWN[key]).catch(() => null);
  // The person may have chosen a file or other rules in the meantime.
  if (!file || current || $('preset').value !== key) return;
  await check(file, true);
  if (fixToo && current === file && panel.d?.canFix) await panel.fix(true);
}

function choose(key) {
  $('preset').value = key;
  fill(PRESETS[key][1]);
  $('edit').open = key === 'own' || $('edit').open;
}

$('preset').addEventListener('change', (e) => { choose(e.target.value); if (!apply()) return; if (current && !sample) check(current).then(look); else show(e.target.value); });
form.addEventListener('submit', (e) => e.preventDefault());
form.addEventListener('change', () => { $('preset').value = 'own'; if (apply() && current) check(current, sample).then(look); });
$('file').addEventListener('change', (e) => { bring(e.target.files); e.target.value = ''; });
for (const type of ['dragenter', 'dragover']) $('drop').addEventListener(type, (e) => { e.preventDefault(); $('drop').classList.add('over'); });
for (const type of ['dragleave', 'drop']) $('drop').addEventListener(type, () => $('drop').classList.remove('over'));
$('drop').addEventListener('drop', (e) => { e.preventDefault(); bring(e.dataTransfer.files); });

for (const [name, preset, text] of SAMPLES) {
  const button = Object.assign(document.createElement('button'), { type: 'button' });
  const b = Object.assign(document.createElement('b'), { textContent: name });
  button.append(b, Object.assign(document.createElement('span'), { textContent: text }));
  button.addEventListener('click', async () => {
    try {
      const file = await get(name);
      choose(preset);
      await bring([file]);
      $('bench').scrollIntoView({ block: 'start' });
    } catch {
      $('rules-error').textContent = 'The sample could not be loaded.';
    }
  });
  const li = document.createElement('li');
  li.append(button);
  $('samples').append(li);
}

$('share').addEventListener('click', async () => {
  const url = `${location.origin}${location.pathname}#rules=${encodeURIComponent(JSON.stringify(read()))}`;
  try {
    await navigator.clipboard.writeText(url);
    $('shared').textContent = 'Link copied.';
  } catch {
    location.hash = url.split('#')[1];
    $('shared').textContent = 'The link is in the address bar.';
  }
});

function start() {
  const m = /^#rules=(.+)$/.exec(location.hash);
  if (m) {
    try {
      fill(JSON.parse(decodeURIComponent(m[1])));
      $('preset').value = 'own';
      if (apply() && current) check(current, sample);
      return;
    } catch (e) {
      $('rules-error').textContent = `The rules in this link could not be read. ${e.message}`;
    }
  }
  choose('photo');
  const error = $('rules-error').textContent;
  apply();
  $('rules-error').textContent = error;
  if (!error && !current) show('photo', true);
}
window.addEventListener('hashchange', () => { if (location.hash.startsWith('#rules=')) start(); });
start();
