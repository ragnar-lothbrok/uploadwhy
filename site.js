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

async function check(file, ours = false) {
  if (!file) return;
  current = file;
  state(ours ? 'sample' : 'file');
  if (!apply()) { $('edit').open = true; return; }
  $('panel').hidden = false;
  await panel.check(file);
  if (!ours) $('bench').scrollIntoView({ block: 'nearest' });
}

async function get(name) {
  const res = await fetch(`samples/${name}`);
  if (!res.ok) throw new Error();
  return new File([await res.arrayBuffer()], name);
}

/** Puts one of the samples on the bench, so the page shows what it does before a file is chosen. */
async function show(key, fixToo) {
  current = null;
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

$('preset').addEventListener('change', (e) => { choose(e.target.value); if (!apply()) return; if (current && !sample) check(current); else show(e.target.value); });
form.addEventListener('submit', (e) => e.preventDefault());
form.addEventListener('change', () => { $('preset').value = 'own'; if (apply() && current) check(current, sample); });
$('file').addEventListener('change', (e) => { check(e.target.files[0]); e.target.value = ''; });
for (const type of ['dragenter', 'dragover']) $('drop').addEventListener(type, (e) => { e.preventDefault(); $('drop').classList.add('over'); });
for (const type of ['dragleave', 'drop']) $('drop').addEventListener(type, () => $('drop').classList.remove('over'));
$('drop').addEventListener('drop', (e) => { e.preventDefault(); check(e.dataTransfer.files[0]); });

for (const [name, preset, text] of SAMPLES) {
  const button = Object.assign(document.createElement('button'), { type: 'button' });
  const b = Object.assign(document.createElement('b'), { textContent: name });
  button.append(b, Object.assign(document.createElement('span'), { textContent: text }));
  button.addEventListener('click', async () => {
    try {
      const file = await get(name);
      choose(preset);
      await check(file);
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
