// Draws the diagrams in docs/diagrams/. Each one is written twice from the same description:
// as a page in uploadwhy.drawio, which opens in draw.io, and as an SVG for the README and the docs.
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const COLOURS = {
  page: ['#d3ebe4', '#0e5a49'], work: ['#e9eed9', '#55702a'], file: ['#fdeeb9', '#8f6a00'],
  other: ['#e8ecea', '#5a6a64'], stop: ['#fbdcd6', '#a92a1c'], group: ['none', '#82928c'],
};
const INK = '#12221e';
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** The objects the code works with. A test compares these names with what the code returns. */
export const DATA_MODEL = {
  FixedCopy: ['file', 'original', 'changes', 'notes', 'csv', 'sheet', 'diagnosis'],
  Diagnosis: ['ok', 'canFix', 'decodable', 'problems', 'info', 'rules'],
  Problem: ['code', 'level', 'title', 'detail', 'fix', 'advice'],
  FileInfo: ['type', 'label', 'name', 'size', 'width', 'height', 'orientation', 'animated', 'csv', 'sheets'],
  CsvInfo: ['encoding', 'sure', 'doubtful', 'delimiter', 'header', 'rowCount', 'preview', 'fragile', 'uneven', 'missing'],
  SheetInfo: ['name', 'hidden'],
  Rules: ['types', 'minKB', 'maxKB', 'image', 'csv'],
  ImageRules: ['minWidth', 'maxWidth', 'minHeight', 'maxHeight'],
  CsvRules: ['columns', 'encoding', 'delimiter'],
};

// A box: [id, kind, x, y, width, height, title, ...lines]. kind "ask" in front of a colour draws a question.
// An arrow: [from, side, place, to, side, place, label, { dashed, via, at }]. Sides are l, r, t, b. place runs from 0 to 1.
const architecture = {
  key: 'architecture', name: 'Architecture', w: 1180, h: 700, title: 'uploadwhy: the parts, and what talks to what',
  boxes: [
    ['host', 'group', 20, 60, 190, 410, 'Static file host'],
    ['browser', 'group', 300, 60, 860, 410, 'The browser of the person. No file data leaves this box'],
    ['dev', 'group', 300, 550, 860, 130, 'On a developer\'s computer and in GitHub Actions'],
    ['static', 'other', 35, 190, 160, 130, 'Static files', 'GitHub Pages or', 'your own site', 'HTML, CSS, scripts', 'and samples'],
    ['page', 'page', 335, 105, 190, 80, 'The page', 'index.html, site.js'],
    ['form', 'page', 335, 240, 190, 70, 'Your upload form', 'a file input'],
    ['widget', 'page', 335, 365, 190, 70, 'The widget', 'src/index.js'],
    ['file', 'file', 615, 105, 190, 60, 'The chosen file', 'in memory, never changed'],
    ['panel', 'page', 615, 230, 190, 90, 'The panel', 'problems, preview, result', 'src/panel.js'],
    ['copy', 'file', 615, 380, 190, 55, 'The fixed copy', 'in memory'],
    ['checks', 'work', 935, 105, 200, 90, 'Checks', 'sniff, rules,', 'diagnose, csv'],
    ['fixes', 'work', 935, 240, 200, 80, 'Fixes', 'fix, xlsx, xls, heic'],
    ['pdf', 'work', 935, 380, 200, 55, 'The PDF part, optional', 'pdf-lib, its own script'],
    ['build', 'other', 320, 590, 190, 70, 'Build', 'scripts/build.mjs'],
    ['samples', 'other', 530, 590, 190, 70, 'Sample maker', 'scripts/make-samples.mjs'],
    ['serve', 'other', 740, 590, 190, 70, 'Local server', 'scripts/serve.mjs'],
    ['tests', 'other', 950, 590, 190, 70, 'Tests', 'in Node and in Chrome'],
  ],
  arrows: [
    ['static', 'r', 0.5, 'browser', 'l', 0.478, 'static files'],
    ['static', 'b', 0.75, 'pdf', 'b', 0.5, 'fetched once, and only when someone shrinks a PDF', { dashed: true, via: [[155, 505], [1035, 505]], at: [595, 498] }],
    ['dev', 'l', 0.5, 'static', 'b', 0.3, 'writes dist and samples', { via: [[83, 615]], at: [190, 608] }],
    ['page', 'r', 0.5, 'panel', 'l', 0.25, '', { via: [[570, 145], [570, 252.5]] }],
    ['form', 'b', 0.5, 'widget', 't', 0.5, 'file chosen', { at: [474, 341] }],
    ['widget', 'r', 0.5, 'panel', 'l', 0.75, '', { via: [[570, 400], [570, 297.5]] }],
    ['file', 'b', 0.5, 'panel', 't', 0.5, ''],
    ['panel', 'r', 0.3, 'checks', 'l', 0.5, 'what is wrong?', { via: [[870, 257], [870, 150]], at: [868, 138] }],
    ['panel', 'r', 0.6, 'fixes', 'l', 0.55, 'make a copy', { at: [870, 302] }],
    ['fixes', 't', 0.5, 'checks', 'b', 0.5, 'check the copy', { at: [1085, 221] }],
    ['fixes', 'b', 0.5, 'pdf', 't', 0.5, 'PDFs only', { dashed: true, at: [1072, 354] }],
    ['panel', 'b', 0.5, 'copy', 't', 0.5, ''],
    ['copy', 'b', 0.5, 'form', 'l', 0.5, 'put back into the form, or downloaded', { via: [[710, 455], [318, 455], [318, 275]], at: [515, 449] }],
  ],
};

const flow = {
  key: 'file-flow', name: 'What happens to a file', w: 1180, h: 480, title: 'What happens to a file',
  boxes: [
    ['a', 'page', 20, 70, 150, 80, 'Choose a file', 'and the site\'s rules'],
    ['b', 'work', 210, 70, 150, 80, 'Read the bytes', 'the name is not', 'trusted'],
    ['d1', 'ask stop', 400, 45, 200, 130, 'Empty, cut off,', 'locked, unknown?'],
    ['c', 'work', 645, 70, 150, 80, 'Compare', 'with the rules'],
    ['d2', 'ask page', 840, 45, 160, 130, 'Any', 'problem?'],
    ['ok', 'page', 1040, 70, 120, 80, 'Upload it', 'as it is'],
    ['no', 'stop', 410, 225, 180, 65, 'Explain it', 'nothing is changed'],
    ['d3', 'ask page', 840, 300, 160, 130, 'Safe', 'to fix?'],
    ['hand', 'stop', 1040, 325, 120, 80, 'Explain what', 'to do by hand'],
    ['f', 'work', 645, 325, 150, 80, 'Make a copy', 'in memory'],
    ['g', 'work', 425, 325, 150, 80, 'Check the copy', 'against the', 'same rules'],
    ['h', 'file', 205, 325, 160, 80, 'Download it, or', 'put it in the form'],
  ],
  arrows: [
    ['a', 'r', 0.5, 'b', 'l', 0.5, ''], ['b', 'r', 0.5, 'd1', 'l', 0.5, ''],
    ['d1', 'r', 0.5, 'c', 'l', 0.5, 'no', { at: [621, 103] }], ['d1', 'b', 0.5, 'no', 't', 0.5, 'yes', { at: [518, 204] }],
    ['c', 'r', 0.5, 'd2', 'l', 0.5, ''], ['d2', 'r', 0.5, 'ok', 'l', 0.5, 'no', { at: [1018, 103] }],
    ['d2', 'b', 0.5, 'd3', 't', 0.5, 'yes', { at: [940, 240] }], ['d3', 'r', 0.5, 'hand', 'l', 0.5, 'no', { at: [1018, 358] }],
    ['d3', 'l', 0.5, 'f', 'r', 0.5, 'yes', { at: [819, 358] }], ['f', 'l', 0.5, 'g', 'r', 0.5, ''], ['g', 'l', 0.5, 'h', 'r', 0.5, ''],
  ],
};

/** A sequence drawing: people along the top, messages from top to bottom. */
function sequence(key, name, title, people, messages) {
  const gap = 245, top = 60, x = (i) => 110 + i * gap;
  const end = top + 80 + messages.length * 42;
  const d = { key, name, title, w: 220 + gap * (people.length - 1), h: end + 20, boxes: [], arrows: [], lines: [] };
  people.forEach(([text, kind], i) => {
    d.boxes.push([`p${i}`, kind, x(i) - 85, top, 170, 44, text]);
    d.lines.push([x(i), top + 44, x(i), end]);
  });
  messages.forEach(([from, to, label, dashed], i) => {
    const y = top + 92 + i * 42;
    if (from === to) d.lines.push([x(from), y, x(from) + 50, y, x(from) + 50, y + 16, x(from), y + 16, 'arrow']);
    else d.lines.push([x(from), y, x(to), y, dashed ? 'dashed arrow' : 'arrow']);
    d.lines.at(-1).label = [label, from === to ? x(from) + 60 : (x(from) + x(to)) / 2, from === to ? y + 12 : y - 7, from === to ? 'left' : 'center'];
  });
  return d;
}
const widget = sequence('widget-flow', 'The widget in your form', 'The widget in your upload form',
  [['Visitor', 'other'], ['File input', 'page'], ['The widget', 'page'], ['The panel', 'page'], ['Your own script', 'other']], [
    [0, 1, 'chooses a file'],
    [1, 2, 'change'],
    [2, 3, 'check the file'],
    [3, 2, 'diagnosis', true],
    [2, 4, 'uploadwhy:checked, with the file and the diagnosis', true],
    [3, 0, 'what is wrong, shown under the input', true],
    [0, 3, 'Make a fixed copy'],
    [3, 3, 'make the copy, check it again'],
    [3, 0, 'the copy, and what changed', true],
    [0, 3, 'Use the fixed copy'],
    [3, 2, 'the fixed file'],
    [2, 1, 'replaces the file'],
    [2, 4, 'uploadwhy:fixed, then change', true],
    [0, 1, 'submits the form'],
  ]);

const table = (id, kind, x, y, w = 190) => [id, kind, x, y, w, 38 + DATA_MODEL[id].length * 18, id, ...DATA_MODEL[id]];
const model = {
  key: 'data-model', name: 'Data model', w: 1130, h: 750, title: 'Data model: plain objects in memory, no database',
  boxes: [
    table('FixedCopy', 'file', 20, 60), table('Diagnosis', 'page', 330, 60), table('Problem', 'stop', 640, 60), table('FileInfo', 'work', 640, 240),
    table('CsvInfo', 'work', 920, 220), table('SheetInfo', 'work', 920, 450), table('Rules', 'other', 330, 500), table('ImageRules', 'other', 640, 510), table('CsvRules', 'other', 640, 640),
  ],
  arrows: [
    ['FixedCopy', 'r', 0.4, 'Diagnosis', 'l', 0.45, 'of the copy', { at: [270, 118] }],
    ['Diagnosis', 'r', 0.4, 'Problem', 'l', 0.4, '0 or more', { at: [580, 111] }],
    ['Diagnosis', 'r', 0.75, 'FileInfo', 'l', 0.3, 'one', { via: [[580, 169.5], [580, 305.4]], at: [600, 298] }],
    ['FileInfo', 'r', 0.4, 'CsvInfo', 'l', 0.535, 'CSV only', { at: [875, 320] }],
    ['FileInfo', 'r', 0.9, 'SheetInfo', 'l', 0.5, 'workbooks', { via: [[875, 436.2], [875, 487]], at: [872, 428] }],
    ['Diagnosis', 'b', 0.5, 'Rules', 't', 0.5, 'checked against', { at: [482, 360] }],
    ['Rules', 'r', 0.4, 'ImageRules', 'l', 0.38, 'image', { at: [580, 544] }],
    ['Rules', 'r', 0.75, 'CsvRules', 'l', 0.5, 'csv', { via: [[580, 596], [580, 686]], at: [608, 679] }],
  ],
};
export const DIAGRAMS = [architecture, flow, widget, model];

const isTable = (d, id) => d === model && id in DATA_MODEL;
function pointOn(d, id, side, t) {
  const [, , x, y, w, h] = d.boxes.find((b) => b[0] === id);
  return side === 'l' ? [x, y + h * t] : side === 'r' ? [x + w, y + h * t] : side === 't' ? [x + w * t, y] : [x + w * t, y + h];
}
const pathOf = (d, [a, as, at, b, bs, bt, , o = {}]) => [pointOn(d, a, as, at), ...(o.via || []), pointOn(d, b, bs, bt)];
const labelOf = (d, arrow) => {
  const [, , , , , , text, o = {}] = arrow;
  if (!text) return null;
  const p = pathOf(d, arrow);
  return [text, ...(o.at || [(p[0][0] + p.at(-1)[0]) / 2, (p[0][1] + p.at(-1)[1]) / 2 - 8]), 'center'];
};

export function toSvg(d) {
  const out = [];
  const text = (x, y, s, { size = 13, bold = false, anchor = 'middle', colour = INK } = {}) => out.push(`<text x="${x}" y="${y}" font-size="${size}"${bold ? ' font-weight="700"' : ''} text-anchor="${anchor}" fill="${colour}">${esc(s)}</text>`);
  const line = (p, dashed, arrow = true) => out.push(`<polyline points="${p.map((q) => q.join(',')).join(' ')}" fill="none" stroke="#3c4d47" stroke-width="1.5"${dashed ? ' stroke-dasharray="6 4"' : ''}${arrow ? ' marker-end="url(#tip)"' : ''}/>`);
  text(20, 32, d.title, { size: 19, bold: true, anchor: 'start' });
  for (const [id, kind, x, y, w, h, title, ...lines] of d.boxes) {
    const [fill, stroke] = COLOURS[kind.split(' ').pop()];
    if (kind === 'group') {
      out.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="12" fill="none" stroke="${stroke}" stroke-width="1.5" stroke-dasharray="7 5"/>`);
      text(x + 14, y + 24, title, { bold: true, anchor: 'start', colour: '#3c4d47' });
      continue;
    }
    out.push(kind.startsWith('ask')
      ? `<polygon points="${x + w / 2},${y} ${x + w},${y + h / 2} ${x + w / 2},${y + h} ${x},${y + h / 2}" fill="${fill}" stroke="${stroke}" stroke-width="1.5"/>`
      : `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="8" fill="${fill}" stroke="${stroke}" stroke-width="1.5"/>`);
    if (isTable(d, id)) {
      text(x + w / 2, y + 20, title, { bold: true });
      out.push(`<line x1="${x}" y1="${y + 29}" x2="${x + w}" y2="${y + 29}" stroke="${stroke}"/>`);
      lines.forEach((s, i) => text(x + 12, y + 46 + i * 18, s, { anchor: 'start' }));
      continue;
    }
    const first = y + h / 2 - (lines.length * 17) / 2 + 5;
    text(x + w / 2, first, title, { bold: true, size: 14 });
    lines.forEach((s, i) => text(x + w / 2, first + (i + 1) * 17, s, { bold: kind.startsWith('ask'), size: kind.startsWith('ask') ? 14 : 13 }));
  }
  const labels = [];
  for (const l of d.lines || []) {
    const style = typeof l.at(-1) === 'string' ? l.at(-1) : '';
    const n = l.filter((v) => typeof v === 'number');
    const p = [];
    for (let i = 0; i < n.length; i += 2) p.push([n[i], n[i + 1]]);
    line(p, !style || style.includes('dashed'), !!style);
    if (l.label) labels.push(l.label);
  }
  for (const a of d.arrows) { line(pathOf(d, a), a[7]?.dashed); labels.push(labelOf(d, a)); }
  for (const l of labels.filter(Boolean)) {
    const w = l[0].length * 5.7 + 6, left = l[3] === 'left';
    out.push(`<rect x="${left ? l[1] - 3 : l[1] - w / 2}" y="${l[2] - 12}" width="${w}" height="16" fill="#fff"/>`);
    text(l[1], l[2], l[0], { size: 12, anchor: left ? 'start' : 'middle', colour: '#12221e' });
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${d.w} ${d.h}" width="${d.w}" height="${d.h}" role="img" aria-label="${esc(d.title)}" font-family="Helvetica, Arial, sans-serif">
<defs><marker id="tip" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M0 0 10 5 0 10z" fill="#3c4d47"/></marker></defs>
<rect width="100%" height="100%" fill="#fff"/>
${out.join('\n')}
</svg>
`;
}

export function toDrawio(diagrams) {
  const page = (d) => {
    const cells = [];
    let n = 2;
    const cell = (id, value, style, x, y, w, h) => cells.push(`<mxCell id="${id}" value="${esc(value)}" style="${style}" vertex="1" parent="1"><mxGeometry x="${x}" y="${y}" width="${w}" height="${h}" as="geometry"/></mxCell>`);
    const label = ([text, x, y, align]) => cell(`n${n++}`, text, `text;html=0;align=${align};verticalAlign=middle;fontSize=12;fontColor=#12221e;labelBackgroundColor=#ffffff;`, align === 'left' ? x : x - text.length * 3.5 - 4, y - 13, text.length * 7 + 8, 18);
    const arrowStyle = (dashed, tip = true) => `html=1;strokeColor=#3c4d47;strokeWidth=1.5;rounded=0;${dashed ? 'dashed=1;' : ''}endArrow=${tip ? 'block;endFill=1' : 'none'};`;
    const points = (p) => (p.length ? `<Array as="points">${p.map(([x, y]) => `<mxPoint x="${x}" y="${y}"/>`).join('')}</Array>` : '');
    cell('title', d.title, `text;html=0;align=left;verticalAlign=middle;fontSize=19;fontStyle=1;fontColor=${INK};`, 20, 12, 700, 30);
    for (const [id, kind, x, y, w, h, title, ...lines] of d.boxes) {
      const [fill, stroke] = COLOURS[kind.split(' ').pop()];
      const ask = kind.startsWith('ask');
      const html = `<b>${esc(title)}</b>${isTable(d, id) ? '<hr>' : ''}${lines.map((s, i) => `${i || !isTable(d, id) ? '<br>' : ''}${ask ? `<b>${esc(s)}</b>` : esc(s)}`).join('')}`;
      cell(id, html, `${ask ? 'rhombus;' : 'rounded=1;arcSize=8;'}whiteSpace=wrap;html=1;fillColor=${fill};strokeColor=${stroke};strokeWidth=1.5;fontColor=${INK};fontSize=13;${kind === 'group' ? 'dashed=1;arcSize=3;verticalAlign=top;align=left;spacingLeft=12;spacingTop=4;' : isTable(d, id) ? 'verticalAlign=top;align=left;spacingLeft=10;' : ''}`, x, y, w, h);
    }
    for (const l of d.lines || []) {
      const style = typeof l.at(-1) === 'string' ? l.at(-1) : '';
      const v = l.filter((q) => typeof q === 'number');
      const p = [];
      for (let i = 0; i < v.length; i += 2) p.push([v[i], v[i + 1]]);
      cells.push(`<mxCell id="n${n++}" style="${arrowStyle(!style || style.includes('dashed'), !!style)}" edge="1" parent="1"><mxGeometry relative="1" as="geometry"><mxPoint x="${p[0][0]}" y="${p[0][1]}" as="sourcePoint"/><mxPoint x="${p.at(-1)[0]}" y="${p.at(-1)[1]}" as="targetPoint"/>${points(p.slice(1, -1))}</mxGeometry></mxCell>`);
      if (l.label) label(l.label);
    }
    const spot = (side, t) => (side === 'l' ? [0, t] : side === 'r' ? [1, t] : side === 't' ? [t, 0] : [t, 1]);
    for (const a of d.arrows) {
      const [from, fs, ft, to, ts, tt, , o = {}] = a;
      const [ex, ey] = spot(fs, ft), [nx, ny] = spot(ts, tt);
      cells.push(`<mxCell id="n${n++}" style="${arrowStyle(o.dashed)}exitX=${ex};exitY=${ey};exitDx=0;exitDy=0;entryX=${nx};entryY=${ny};entryDx=0;entryDy=0;" edge="1" parent="1" source="${from}" target="${to}"><mxGeometry relative="1" as="geometry">${points(o.via || [])}</mxGeometry></mxCell>`);
      const t = labelOf(d, a);
      if (t) label(t);
    }
    return `<diagram id="${d.key}" name="${esc(d.name)}"><mxGraphModel dx="1200" dy="800" grid="1" gridSize="10" guides="1" tooltips="1" connect="1" arrows="1" fold="1" page="1" pageScale="1" pageWidth="${d.w}" pageHeight="${d.h}" background="#ffffff"><root><mxCell id="0"/><mxCell id="1" parent="0"/>\n${cells.join('\n')}\n</root></mxGraphModel></diagram>`;
  };
  return `<mxfile host="app.diagrams.net">\n${diagrams.map(page).join('\n')}\n</mxfile>\n`;
}

export const files = () => ({ 'uploadwhy.drawio': toDrawio(DIAGRAMS), ...Object.fromEntries(DIAGRAMS.map((d) => [`${d.key}.svg`, toSvg(d)])) });

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dir = new URL('../docs/diagrams/', import.meta.url);
  mkdirSync(dir, { recursive: true });
  for (const [name, text] of Object.entries(files())) writeFileSync(new URL(name, dir), text);
}
