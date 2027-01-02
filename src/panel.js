import { sizeText } from './diagnose.js';
import { TYPES } from './sniff.js';
import { ENCODINGS, DELIMITERS } from './csv.js';
import { FixError, fixFile, inspect, needsReshape, planImage } from './fix.js';
import { checkWording, inWords } from './wording.js';
import css from './panel-css.js';

function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k in el && k !== 'list') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat(9).filter((x) => x !== null && x !== undefined && x !== false));
  return el;
}

const FRAGILE = {
  leadingZeros: (n) => `${n} start with a zero, such as a phone or postal code`,
  longNumbers: (n) => `${n} are numbers with 16 digits or more`,
  dates: (n) => `${n} are dates that could be read as day first or month first`,
  shortened: (n) => `${n} are already shortened, such as 1.23E+12. The missing digits cannot be recovered from this file`,
};

const csvTable = (rows) => h('div', { className: 'scroll', tabIndex: 0, role: 'region', ariaLabel: 'File preview' },
  h('table', {}, h('thead', {}, h('tr', {}, (rows[0] || []).slice(0, 12).map((c) => h('th', { scope: 'col' }, c)))),
    h('tbody', {}, rows.slice(1).map((r) => h('tr', {}, r.slice(0, 12).map((c) => h('td', {}, c)))))));

const SHEETS = ['csv', 'xlsx', 'xls', 'txt'];

/** One panel shows one file: what is wrong, the fix, and the result. */
export class Panel {
  constructor(host, { rules = {}, useLabel = null, onfixed = null, onchecked = null, onfailed = null, pdfScript = null, wording = {} } = {}) {
    this.host = host;
    this.rules = rules;
    this.useLabel = useLabel;
    this.onfixed = onfixed;
    this.onchecked = onchecked;
    this.onfailed = onfailed;
    this.pdfScript = pdfScript;
    this.wording = checkWording(wording || {});
    this.urls = new Map();
    this.turn = 0;
    this.job = 0;
    const root = host.shadowRoot || host.attachShadow({ mode: 'open' });
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(css);
    root.adoptedStyleSheets = [sheet];
    this.live = h('p', { className: 'sr', role: 'status' });
    this.box = h('div', { className: 'panel' });
    root.replaceChildren(this.live, this.box);
  }

  clear() {
    this.turn++;
    this.freeUrls();
    this.box.replaceChildren();
    this.live.textContent = '';
  }

  words(d) {
    return d.problems.map((p) => inWords(p, d, this.wording));
  }

  freeUrls() {
    this.urls.forEach((u) => URL.revokeObjectURL(u));
    this.urls.clear();
  }

  /** A picture of the file, or a drawn sheet of paper when the browser cannot show it. */
  part(file, info, label) {
    const sheet = () => h('span', { className: `sheet${SHEETS.includes(info.type) ? ' rows' : ''}` }, !info.size ? 'Empty' : info.type === 'unknown' ? '?' : info.type.toUpperCase());
    const look = TYPES[info.type].image
      ? h('span', { className: 'photo' }, h('img', { loading: 'lazy', src: this.url(file), alt: `${label}: ${file.name}`, onerror: (e) => e.target.parentNode.replaceWith(sheet()) }))
      : sheet();
    return h('figure', {}, look,
      h('figcaption', {}, h('b', {}, label), ` ${sizeText(info.size)}${info.width ? `, ${info.width} × ${info.height}` : ''}`));
  }

  /** The size rule: the room the site allows, and where the file and the copy are. */
  gauge(copy) {
    const { info, rules: { minKB, maxKB } } = this.d;
    if (!minKB && !maxKB) return null;
    const kb = (x) => x.size / 1024;
    const top = Math.max(maxKB || minKB * 2, kb(info), copy ? kb(copy) : 0) * 1.08;
    const at = (v) => `${Math.min(100, (v / top) * 100)}%`;
    const room = h('i', { className: 'room' });
    room.style.left = at(minKB || 0);
    room.style.right = maxKB ? `${100 - parseFloat(at(maxKB))}%` : '0';
    const mark = (x, name) => { const m = h('i', { className: name }); m.style.left = at(kb(x)); return m; };
    const limit = (v) => sizeText(v * 1024).replace('.0 ', ' ');
    const allowed = minKB && maxKB ? `${limit(minKB)} to ${limit(maxKB)}` : maxKB ? `up to ${limit(maxKB)}` : `at least ${limit(minKB)}`;
    return h('div', { className: 'gauge' },
      h('div', { className: 'rule', ariaHidden: 'true' }, room, mark(info, 'mark'), copy ? mark(copy, 'mark copy') : null),
      h('p', { className: 'sizes' }, h('span', {}, 'Allowed ', h('b', {}, allowed)), h('span', {}, 'Your file ', h('b', {}, sizeText(info.size))),
        copy ? h('span', {}, 'Fixed copy ', h('b', {}, sizeText(copy.size))) : null));
  }

  /** The bench: the file with a numbered tag for each problem, and the fixed copy beside it. */
  bench(r) {
    this.freeUrls();
    const { info, canFix } = this.d;
    const problems = this.words(this.d);
    const kind = (p) => (p.fix ? '' : p.level === 'warning' ? ' know' : ' hand');
    const left = new Set(r?.diagnosis.problems.map((p) => p.code));
    const mine = this.part(this.file, info, 'Your file');
    if (problems.length) {
      mine.append(h('ol', { className: 'tags', ariaLabel: 'Problems' }, problems.map((p, i) => h('li', {}, h('span', { className: `tab${kind(p)}` }, h('b', {}, String(i + 1)), p.title)))));
    }
    let beside = canFix ? h('div', { className: 'space' }, h('span', {}, 'The fixed copy goes here')) : null;
    if (r) {
      beside = this.part(r.file, r.diagnosis.info, 'Fixed copy');
      beside.className = 'arrive';
      const cleared = problems.map((p, i) => [p, i + 1]).filter(([p]) => p.fix && !left.has(p.code));
      beside.append(h('ul', { className: 'cleared', ariaLabel: 'Fixed' }, cleared.map(([p, n]) => h('li', {}, h('span', { className: 'tab done' }, h('b', {}, String(n)), 'Fixed', h('span', { className: 'sr' }, `: ${p.title}`))))));
    }
    return h('div', { className: 'mat' }, this.gauge(r?.diagnosis.info), h('div', { className: `places${beside ? ' two' : ''}` }, mine, beside));
  }

  /** Shows on the picture which part a crop keeps. */
  setFrame() {
    this.mat.querySelector('.frame')?.remove();
    const img = this.mat.querySelector('figure:not(.arrive) .photo');
    if (!img || this.options.mode !== 'crop' || !this.cropPlan()) return;
    const p = this.cropPlan();
    const frame = h('i', { className: 'frame' });
    const part = (v, all) => `${(v / all) * 100}%`;
    Object.assign(frame.style, { left: part(-p.dx, p.dw), top: part(-p.dy, p.dh), width: part(p.width, p.dw), height: part(p.height, p.dh) });
    img.append(frame);
  }

  cropPlan() {
    const { info, rules } = this.d;
    return planImage(info.width, info.height, rules.image, 'crop', 1, this.options.at);
  }

  setBench(r) {
    const mat = this.bench(r);
    this.mat.replaceWith(mat);
    this.mat = mat;
    this.setFrame();
  }

  url(file) {
    // The preview and the download of a copy share one address.
    if (!this.urls.has(file)) this.urls.set(file, URL.createObjectURL(file));
    return this.urls.get(file);
  }

  /** choices: what a person chose for this file before, when it is shown again. */
  async check(file, choices = {}) {
    this.clear();
    const turn = this.turn;
    this.file = file;
    this.options = { mode: 'pad', at: 0.5, columns: {}, ...choices };
    this.box.append(h('p', { className: 'busy' }, `Checking ${file.name}…`));
    try {
      const d = await inspect(file, this.rules, { ...this.options, pdfScript: this.pdfScript });
      if (turn !== this.turn) return null;
      this.d = d;
      this.render();
      this.onchecked?.(d);
      return d;
    } catch (e) {
      if (turn === this.turn) {
        this.box.replaceChildren(this.failure(e));
        this.onfailed?.(e);
      }
      return null;
    }
  }

  failure(e) {
    if (!(e instanceof FixError)) console.error(e);
    return h('p', { className: 'fail', role: 'alert' }, e instanceof FixError ? e.message : `Something went wrong: ${e.message}`);
  }

  async recheck(change, focusId) {
    Object.assign(this.options, change);
    const turn = ++this.turn;
    let d;
    try {
      d = await inspect(this.file, this.rules, { ...this.options, pdfScript: this.pdfScript, decodable: this.d.decodable });
    } catch (e) {
      if (turn === this.turn) this.box.replaceChildren(this.failure(e));
      return;
    }
    if (turn !== this.turn) return;
    this.d = d;
    const stay = this.host.shadowRoot.activeElement?.id === focusId;
    this.render();
    if (stay) this.box.querySelector(`#${focusId}`)?.focus();
  }

  render() {
    const { d } = this;
    const { info } = d;
    const problems = this.words(d);
    const errors = problems.filter((p) => p.level === 'error');
    const fixes = problems.filter((p) => p.fix);
    const stuck = errors.filter((p) => !p.fix);
    const title = !errors.length ? 'This file meets the rules'
      : `${errors.length === 1 ? 'One problem' : `${errors.length} problems`} found`;
    const next = !errors.length ? (fixes.length ? 'There is something you may still want to change.' : 'You can upload it as it is.')
      : !fixes.length ? 'This cannot be fixed here. See what to do below.'
        : stuck.length ? 'Some of this can be fixed here. The rest needs you.' : 'This can be fixed here.';
    this.live.textContent = `${title}. ${next}`;
    const dims = info.width ? `, ${info.width} × ${info.height} pixels` : '';
    this.result = h('div', { className: 'result' });
    this.mat = this.bench();
    const box = [
      h('h3', { className: errors.length ? 'bad' : 'good' }, title),
      h('p', { className: 'meta' }, h('b', {}, info.name), ` ${TYPES[info.type].label}, ${sizeText(info.size)}${dims}`),
      h('p', {}, next),
      this.mat,
      this.result,
      problems.length ? h('ul', { className: 'problems' }, problems.map((p, i) => h('li', { className: p.level }, h('span', { className: 'num', ariaHidden: 'true' }, String(i + 1)), h('div', {},
        h('h4', {}, p.level === 'warning' ? h('span', { className: 'tag' }, 'Worth knowing') : null, p.title),
        h('p', {}, p.detail),
        p.fix ? h('p', { className: 'fix' }, h('b', {}, 'Fix: '), p.fix) : null,
        p.advice ? h('p', {}, h('b', {}, 'What to do: '), p.advice) : null)))) : null,
      this.shapeChoice(),
      this.sheetChoice(),
      this.csvPart(),
    ];
    if (fixes.length) box.push(h('button', { className: 'main', id: 'fix', type: 'button', onclick: () => this.fix() }, 'Make a fixed copy'));
    this.box.replaceChildren(...box.filter(Boolean));
    this.setFrame();
  }

  /** A new choice makes the old answer wrong, including one that is still being worked out. */
  choose(change) {
    Object.assign(this.options, change);
    this.job++;
    if (this.result.childElementCount) this.setBench();
    this.result.replaceChildren();
    if (this.slider) this.slider.hidden = this.options.mode !== 'crop';
    this.setFrame();
    this.ready();
  }

  ready() {
    const button = this.box.querySelector('#fix');
    button.disabled = false;
    button.textContent = 'Make a fixed copy';
  }

  sheetChoice() {
    const { sheets } = this.d.info;
    if (!sheets || sheets.length < 2 || !this.d.canFix) return null;
    this.options.sheet ??= (sheets.find((s) => !s.hidden) || sheets[0]).name;
    return h('label', { className: 'field one', htmlFor: 'sheet' }, 'This workbook has more than one sheet. A CSV holds only one. Sheet to convert',
      h('select', { id: 'sheet', onchange: (e) => this.choose({ sheet: e.target.value }) },
        sheets.map((s) => h('option', { value: s.name, selected: s.name === this.options.sheet }, s.hidden ? `${s.name} (hidden)` : s.name))));
  }

  shapeChoice() {
    const { info, rules, canFix } = this.d;
    if (!canFix || !TYPES[info.type].image || !info.width || !needsReshape(info.width, info.height, rules.image)) return null;
    const radio = (value, label, hint) => h('label', { className: 'radio' },
      h('input', { type: 'radio', name: 'mode', value, checked: this.options.mode === value, onchange: () => this.choose({ mode: value }) }),
      h('span', {}, h('b', {}, label), ` ${hint}`));
    return h('fieldset', {}, h('legend', {}, 'The picture is a different shape from the one the site wants'),
      radio('pad', 'Keep all of it', 'and add a white border'),
      radio('crop', 'Fill the frame', 'and trim the edges'),
      this.cropSlider());
  }

  cropSlider() {
    const p = this.cropPlan();
    const wide = p.dw - p.width >= p.dh - p.height;
    const move = h('input', { id: 'crop-at', type: 'range', min: 0, max: 100, step: 1, value: Math.round(this.options.at * 100),
      oninput: (e) => { this.options.at = e.target.value / 100; this.setFrame(); },
      onchange: (e) => this.choose({ at: e.target.value / 100 }) });
    this.slider = h('label', { className: 'slide', htmlFor: 'crop-at', hidden: this.options.mode !== 'crop' }, `Part to keep, from ${wide ? 'left to right' : 'top to bottom'}`, move);
    return this.slider;
  }

  /** Lets the person say which heading in the file is the one the site asks for. */
  columnChoice() {
    const { missing, header } = this.d.info.csv;
    const spare = header.filter((x) => x && !this.d.rules.csv.columns.includes(x));
    if (!missing?.length || !spare.length || this.d.problems.some((p) => ['bad-quotes', 'encoding-unreadable'].includes(p.code))) return null;
    const { columns } = this.options;
    const taken = (x, name) => Object.entries(columns).some(([to, from]) => to !== name && from === x);
    return h('fieldset', { className: 'match' }, h('legend', {}, 'Match the missing columns'),
      h('p', {}, 'If the file has the column under another name, choose it here. Only the heading is renamed.'),
      h('div', { className: 'fields' }, missing.map((name, i) => h('label', { className: 'field', htmlFor: `column-${i}` }, `The site wants "${name}"`,
        h('select', { id: `column-${i}`, onchange: (e) => {
          const next = { ...columns };
          if (e.target.value) next[name] = e.target.value; else delete next[name];
          this.recheck({ columns: next }, `column-${i}`);
        } }, h('option', { value: '', selected: !columns[name] }, 'Not in this file'),
        spare.filter((x) => !taken(x, name)).map((x) => h('option', { value: x, selected: columns[name] === x }, x)))))));
  }

  csvPart() {
    const c = this.d.info.csv;
    if (!c) return null;
    const pick = (id, label, value, options, key) => h('label', { className: 'field', htmlFor: id }, label,
      h('select', { id, onchange: (e) => this.recheck({ [key]: e.target.value }, id) },
        options.map(([v, text]) => h('option', { value: v, selected: v === value }, text))));
    const fragile = Object.entries(c.fragile);
    return h('div', { className: 'csv' },
      h('h4', {}, 'How the file reads'),
      h('p', {}, c.sure ? 'Check that the words look right.' : 'The encoding is a guess. If letters look wrong below, choose another until they look right.'),
      h('div', { className: 'fields' },
        pick('encoding', 'Encoding', c.encoding, Object.entries(ENCODINGS), 'encoding'),
        pick('delimiter', 'Separator', c.delimiter || '', [...(c.delimiter ? [] : [['', 'none found']]), ...Object.entries(DELIMITERS)], 'delimiter')),
      csvTable(c.preview),
      this.columnChoice(),
      h('p', { className: 'meta' }, `${c.rowCount.toLocaleString('en')} rows under the headings`),
      fragile.length ? h('div', { className: 'note' },
        h('p', {}, h('b', {}, 'Take care if you open this in a spreadsheet. '), 'This tool keeps these values as they are, but Excel and similar apps may change them when you open and save the file:'),
        h('ul', {}, fragile.map(([k, v]) => h('li', {}, FRAGILE[k](v.count.toLocaleString('en')), ` (line ${v.line}: ${v.example})`)))) : null);
  }

  async fix(quiet = false) {
    const button = this.box.querySelector('#fix');
    const { turn } = this;
    const job = ++this.job;
    const old = () => turn !== this.turn || job !== this.job;
    button.disabled = true;
    button.textContent = 'Working…';
    try {
      const r = await fixFile(this.file, this.d, { ...this.options, pdfScript: this.pdfScript });
      if (old()) return;
      this.showResult(r, quiet);
    } catch (e) {
      if (old()) return;
      this.result.replaceChildren(this.failure(e));
    }
    this.ready();
  }

  showResult(r, quiet) {
    const left = this.words(r.diagnosis).filter((p) => p.level === 'error');
    this.setBench(r);
    const href = this.url(r.file);
    const heading = h('h3', { tabIndex: -1, className: left.length ? 'bad' : 'good' }, left.length ? 'Fixed what could be fixed' : 'The fixed copy meets the rules');
    this.result.className = left.length ? 'result part' : 'result';
    this.result.replaceChildren(...[
      heading,
      h('ul', { className: 'changes' }, r.changes.map((c) => h('li', {}, c))),
      r.notes.map((n) => h('p', { className: 'meta' }, n)),
      r.csv ? this.csvChanges(r.csv) : null,
      r.sheet !== null && r.diagnosis.info.csv ? [h('p', {}, 'The first rows of the new file:'), csvTable(r.diagnosis.info.csv.preview)] : null,
      left.length ? h('div', { className: 'note' }, h('p', {}, h('b', {}, 'Still to do by hand')),
        h('ul', {}, left.map((p) => h('li', {}, `${p.title}. ${p.detail}`)))) : null,
      h('div', { className: 'actions' },
        this.useLabel ? h('button', { className: 'main', type: 'button', onclick: (e) => { this.onfixed?.(r); e.target.disabled = true; e.target.textContent = 'Fixed copy is in the form'; this.live.textContent = 'The fixed copy is now in the form.'; } }, this.useLabel) : null,
        h('a', { className: this.useLabel ? 'second' : 'main', href, download: r.file.name }, `Download ${r.file.name}`)),
      h('p', { className: 'meta' }, 'Your original file has not been changed.'),
    ].flat().filter(Boolean));
    if (quiet) return;
    heading.focus({ preventScroll: true });
    // The bench is above the heading and shows the copy, so bring both into view.
    this.mat.scrollIntoView({ block: 'nearest' });
    heading.scrollIntoView({ block: 'nearest' });
  }

  csvChanges(csv) {
    if (!csv.changedCount) return h('p', {}, 'No row changed.');
    return h('div', {}, h('p', {}, `${csv.changedCount.toLocaleString('en')} of ${csv.rowCount.toLocaleString('en')} lines read differently now${csv.changedCount > csv.changed.length ? `. The first ${csv.changed.length} are shown` : ''}.`),
      h('div', { className: 'scroll', tabIndex: 0, role: 'region', ariaLabel: 'Lines that change' }, h('table', { className: 'diff' },
        h('thead', {}, h('tr', {}, ['Line', 'Before, as the site reads it', 'After'].map((t) => h('th', { scope: 'col' }, t)))),
        h('tbody', {}, csv.changed.map((c) => h('tr', {}, h('td', {}, String(c.line)), h('td', {}, c.before.replaceAll('\t', ' ⇥ ')), h('td', {}, c.after.replaceAll('\t', ' ⇥ '))))))));
  }
}

