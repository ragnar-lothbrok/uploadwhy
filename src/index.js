import { Panel } from './panel.js';
import { normalizeRules } from './rules.js';
import { checkWording } from './wording.js';

export { diagnose } from './diagnose.js';
export { fixFile, inspect } from './fix.js';
export { normalizeRules, Panel };

const attached = new WeakMap();

/**
 * Watches a file input. When a chosen file breaks the rules, a panel appears under the input.
 * Events on the input (all bubble):
 *   uploadwhy:checked  detail { file, diagnosis }
 *   uploadwhy:failed   detail { file, message }, when the browser could not read the file
 *   uploadwhy:fixed    detail { file, original, changes, diagnosis }
 * options.replace (default true): also put the fixed file into the input and fire "change".
 * options.showWhenOk (default false): show the panel for good files too.
 * options.wording: the site's own words for a problem, as { 'too-large': { advice: 'Ask our help desk.' } }.
 * options.pdfScript: address of uploadwhy-pdf.js. Give it to let people shrink PDFs. Nothing is loaded without it.
 */
export function attach(input, rulesInput, { replace = true, showWhenOk = false, pdfScript = null, wording = {} } = {}) {
  if (!(input instanceof HTMLInputElement) || input.type !== 'file') throw new Error('Uploadwhy.attach needs an <input type="file">.');
  attached.get(input)?.detach();
  const rules = rulesInput || {};
  normalizeRules(rules); // Fail early, with a clear message, if the rules are wrong.
  checkWording(wording || {});
  const area = document.createElement('div');
  area.className = 'uploadwhy';
  input.after(area);
  let ours = false;
  let turn = 0;
  let panels = [];
  const clear = () => {
    turn++;
    for (const p of panels) p.clear();
    panels = [];
    area.replaceChildren();
  };
  const send = (name, detail) => input.dispatchEvent(new CustomEvent(name, { bubbles: true, detail }));

  const onchange = async () => {
    if (ours) return;
    clear();
    const mine = turn;
    for (const file of [...input.files]) {
      const host = document.createElement('div');
      host.style.marginTop = '1rem';
      host.hidden = true;
      area.append(host);
      let failed = null;
      const panel = new Panel(host, {
        rules,
        pdfScript,
        wording,
        useLabel: 'Use the fixed copy',
        onfailed: (e) => { failed = e; },
        onfixed: (r) => {
          if (replace) {
            const dt = new DataTransfer();
            for (const f of input.files) dt.items.add(f === current ? r.file : f);
            input.files = dt.files;
            // Reading back gives the File object the input now holds.
            current = [...input.files].find((f) => f.name === r.file.name && f.size === r.file.size) || r.file;
          }
          send('uploadwhy:fixed', { file: r.file, original: r.original, changes: r.changes, diagnosis: r.diagnosis });
          if (replace) {
            ours = true;
            input.dispatchEvent(new Event('input', { bubbles: true }));
            input.dispatchEvent(new Event('change', { bubbles: true }));
            ours = false;
          }
        },
      });
      panels.push(panel);
      let current = file;
      const d = await panel.check(file);
      if (mine !== turn) return;
      host.hidden = !!d && !d.problems.length && !showWhenOk;
      if (d) send('uploadwhy:checked', { file, diagnosis: d });
      else send('uploadwhy:failed', { file, message: failed?.message || 'The file could not be checked.' });
    }
  };
  input.addEventListener('change', onchange);
  // A reset empties the input without a "change" event. The form may be replaced later, so listen on the document.
  const onreset = (e) => { if (e.target === input.form) setTimeout(() => { if (!input.files.length) clear(); }); };
  document.addEventListener('reset', onreset);
  const handle = {
    detach() {
      clear();
      input.removeEventListener('change', onchange);
      document.removeEventListener('reset', onreset);
      area.remove();
      attached.delete(input);
    },
  };
  attached.set(input, handle);
  if (input.files.length) onchange();
  return handle;
}

/** Attaches to every <input type="file" data-uploadwhy='{...rules}'>. */
export function attachAll(root = document) {
  for (const input of root.querySelectorAll('input[type=file][data-uploadwhy]')) {
    if (attached.has(input)) continue;
    try {
      attach(input, JSON.parse(input.dataset.uploadwhy || '{}'), {
        pdfScript: input.dataset.uploadwhyPdf || null,
        wording: JSON.parse(input.dataset.uploadwhyWording || '{}'),
      });
    } catch (e) {
      console.error(`uploadwhy: this file input is not being checked, because its data-uploadwhy rules or wording have a mistake. ${e.message}`, input);
    }
  }
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => attachAll());
  else attachAll();
}
