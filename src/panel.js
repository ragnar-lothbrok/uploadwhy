import { sizeText } from './diagnose.js';
import { TYPES } from './sniff.js';
import { ENCODINGS, DELIMITERS } from './csv.js';
import { FixError, fixFile, inspect, needsReshape } from './fix.js';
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

/** One panel shows one file: what is wrong, the fix, and the result. */
export class Panel {
  constructor(host, { rules = {}, useLabel = null, onfixed = null, onchecked = null, onfailed = null, pdfScript = null } = {}) {
    this.host = host;
    this.rules = rules;
    this.useLabel = useLabel;
    this.onfixed = onfixed;
    this.onchecked = onchecked;
    this.onfailed = onfailed;
    this.pdfScript = pdfScript;
    this.urls = [];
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

  freeUrls() {
    this.urls.forEach((u) => URL.revokeObjectURL(u));
    this.urls = [];
  }

  url(file) {
    const u = URL.createObjectURL(file);
    this.urls.push(u);
    return u;
  }

  async check(file) {
    this.clear();
    const turn = this.turn;
    this.file = file;
    this.options = { mode: 'pad' };
    this.box.append(h('p', { className: 'busy' }, `Checking ${file.name}…`));
    try {
      const d = await inspect(file, this.rules, { pdfScript: this.pdfScript });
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
    const { info, problems } = d;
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
    const box = [
      h('h3', { className: errors.length ? 'bad' : 'good' }, title),
      h('p', { className: 'meta' }, h('b', {}, info.name), ` ${TYPES[info.type].label}, ${sizeText(info.size)}${dims}`),
      h('p', {}, next),
      problems.length ? h('ul', { className: 'problems' }, problems.map((p) => h('li', { className: p.level },
        h('h4', {}, p.level === 'warning' ? h('span', { className: 'tag' }, 'Worth knowing') : null, p.title),
        h('p', {}, p.detail),
        p.fix ? h('p', { className: 'fix' }, h('b', {}, 'Fix: '), p.fix) : null,
        p.advice ? h('p', {}, h('b', {}, 'What to do: '), p.advice) : null))) : null,
      this.shapeChoice(),
      this.sheetChoice(),
      this.csvPart(),
    ];
    this.result = h('div', { className: 'result' });
    if (fixes.length) box.push(h('button', { className: 'main', id: 'fix', type: 'button', onclick: () => this.fix() }, 'Make a fixed copy'));
    box.push(this.result);
    this.box.replaceChildren(...box.filter(Boolean));
  }

  /** A new choice makes the old answer wrong, including one that is still being worked out. */
  choose(change) {
    Object.assign(this.options, change);
    this.job++;
    this.result.replaceChildren();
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
      radio('crop', 'Fill the frame', 'and trim the edges equally'));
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
      h('p', { className: 'meta' }, `${c.rowCount.toLocaleString('en')} rows under the headings`),
      fragile.length ? h('div', { className: 'note' },
        h('p', {}, h('b', {}, 'Take care if you open this in a spreadsheet. '), 'This tool keeps these values as they are, but Excel and similar apps may change them when you open and save the file:'),
        h('ul', {}, fragile.map(([k, v]) => h('li', {}, FRAGILE[k](v.count.toLocaleString('en')), ` (line ${v.line}: ${v.example})`)))) : null);
  }

  async fix() {
    const button = this.box.querySelector('#fix');
    const { turn } = this;
    const job = ++this.job;
    const old = () => turn !== this.turn || job !== this.job;
    button.disabled = true;
    button.textContent = 'Working…';
    try {
      const r = await fixFile(this.file, this.d, { ...this.options, pdfScript: this.pdfScript });
      if (old()) return;
      this.showResult(r);
    } catch (e) {
      if (old()) return;
      this.result.replaceChildren(this.failure(e));
    }
    this.ready();
  }

  showResult(r) {
    const left = r.diagnosis.problems.filter((p) => p.level === 'error');
    this.freeUrls();
    const href = this.url(r.file);
    const heading = h('h3', { tabIndex: -1, className: left.length ? 'bad' : 'good' }, left.length ? 'Fixed what could be fixed' : 'The fixed copy meets the rules');
    const image = TYPES[r.diagnosis.info.type].image;
    const figure = (file, info, label) => h('figure', {},
      h('img', { src: file === r.file ? href : this.url(file), alt: `${label}: ${file.name}`, onerror: (e) => e.target.replaceWith(h('span', { className: 'noimg' }, 'No preview in this browser')) }),
      h('figcaption', {}, h('b', {}, label), h('br'), `${sizeText(info.size)}${info.width ? `, ${info.width} × ${info.height}` : ''}`));
    this.result.replaceChildren(...[
      heading,
      h('ul', { className: 'changes' }, r.changes.map((c) => h('li', {}, c))),
      r.notes.map((n) => h('p', { className: 'meta' }, n)),
      image ? h('div', { className: 'compare' }, figure(r.original, this.d.info, 'Before'), figure(r.file, r.diagnosis.info, 'After')) : null,
      r.csv ? this.csvChanges(r.csv) : null,
      r.sheet !== null && r.diagnosis.info.csv ? [h('p', {}, 'The first rows of the new file:'), csvTable(r.diagnosis.info.csv.preview)] : null,
      left.length ? h('div', { className: 'note' }, h('p', {}, h('b', {}, 'Still to do by hand')),
        h('ul', {}, left.map((p) => h('li', {}, `${p.title}. ${p.detail}`)))) : null,
      h('div', { className: 'actions' },
        this.useLabel ? h('button', { className: 'main', type: 'button', onclick: (e) => { this.onfixed?.(r); e.target.disabled = true; e.target.textContent = 'Fixed copy is in the form'; this.live.textContent = 'The fixed copy is now in the form.'; } }, this.useLabel) : null,
        h('a', { className: this.useLabel ? 'second' : 'main', href, download: r.file.name }, `Download ${r.file.name}`)),
      h('p', { className: 'meta' }, 'Your original file has not been changed.'),
    ].flat().filter(Boolean));
    heading.focus();
  }

  csvChanges(csv) {
    if (!csv.changedCount) return h('p', {}, 'No row changed.');
    return h('div', {}, h('p', {}, `${csv.changedCount.toLocaleString('en')} of ${csv.rowCount.toLocaleString('en')} lines read differently now${csv.changedCount > csv.changed.length ? `. The first ${csv.changed.length} are shown` : ''}.`),
      h('div', { className: 'scroll', tabIndex: 0, role: 'region', ariaLabel: 'Lines that change' }, h('table', { className: 'diff' },
        h('thead', {}, h('tr', {}, ['Line', 'Before, as the site reads it', 'After'].map((t) => h('th', { scope: 'col' }, t)))),
        h('tbody', {}, csv.changed.map((c) => h('tr', {}, h('td', {}, String(c.line)), h('td', {}, c.before.replaceAll('\t', ' ⇥ ')), h('td', {}, c.after.replaceAll('\t', ' ⇥ '))))))));
  }
}

