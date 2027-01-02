// CSV reading and writing that keeps every value exactly as it was.

export const DELIMITERS = { ',': 'comma', ';': 'semicolon', '\t': 'tab', '|': 'pipe' };

export const ENCODINGS = {
  'utf-8': 'UTF-8',
  'windows-1252': 'Windows-1252 (Western Europe)',
  'utf-16le': 'UTF-16 (little endian)',
  'utf-16be': 'UTF-16 (big endian)',
  'windows-1250': 'Windows-1250 (Central Europe)',
  'windows-1251': 'Windows-1251 (Cyrillic)',
  'windows-1253': 'Windows-1253 (Greek)',
  'windows-1254': 'Windows-1254 (Turkish)',
  'iso-8859-15': 'ISO-8859-15 (Western Europe with euro)',
  macintosh: 'Mac Roman (older Mac files)',
  shift_jis: 'Shift JIS (Japanese)',
  gb18030: 'GB18030 (Simplified Chinese)',
  big5: 'Big5 (Traditional Chinese)',
  'euc-kr': 'EUC-KR (Korean)',
};

/** Splits text into records. Remembers quoting, line numbers and line endings. */
export function parseCsv(text, delimiter, maxRows = Infinity) {
  const rows = [];
  const badQuotes = [];
  const n = text.length;
  let i = 0, line = 1, unterminated = 0;
  while (i < n && rows.length < maxRows) {
    const row = { cells: [], quoted: [], line, start: i, end: i, eol: '' };
    for (;;) {
      let value = '';
      let wasQuoted = false;
      if (text[i] === '"') {
        wasQuoted = true;
        i++;
        for (;;) {
          const q = text.indexOf('"', i);
          if (q === -1) { value += text.slice(i); i = n; unterminated ||= row.line; break; }
          value += text.slice(i, q);
          i = q + 1;
          if (text[i] !== '"') break;
          value += '"';
          i++;
        }
        for (let k = value.indexOf('\n'); k !== -1; k = value.indexOf('\n', k + 1)) line++;
      }
      const from = i;
      while (i < n && text[i] !== delimiter && text[i] !== '\n' && text[i] !== '\r') i++;
      if (i > from) {
        const rest = text.slice(from, i);
        if (wasQuoted || /^\s+"/.test(rest)) badQuotes.push(row.line);
        value += rest;
      }
      row.cells.push(value);
      row.quoted.push(wasQuoted);
      if (text[i] === delimiter) { i++; continue; }
      break;
    }
    row.end = i;
    if (text[i] === '\r') { row.eol = text[i + 1] === '\n' ? '\r\n' : '\r'; } else if (text[i] === '\n') row.eol = '\n';
    i += row.eol.length;
    line++;
    rows.push(row);
  }
  return { rows, badQuotes, unterminated };
}

export const isBlank = (row) => row.cells.length === 1 && row.cells[0] === '' && !row.quoted[0];

export function writeRow(row, delimiter) {
  return row.cells.map((c, i) => (row.quoted[i] || c.includes(delimiter) || /["\r\n]/.test(c)
    ? `"${c.replaceAll('"', '""')}"` : c)).join(delimiter);
}

/** Writes records with another delimiter, then reads them back and compares every value. */
export function writeCsv(rows, delimiter) {
  const text = rows.map((r) => writeRow(r, delimiter) + (r.eol === '\r' ? '\n' : r.eol)).join('');
  if (!sameData(rows, parseCsv(text, delimiter).rows)) throw new Error('The converted CSV did not match the original data, so it was discarded.');
  return text;
}

export function sameData(a, b) {
  return a.length === b.length && a.every((r, i) =>
    r.cells.length === b[i].cells.length && r.cells.every((c, k) => c === b[i].cells[k]));
}

export function guessDelimiter(text, columns = []) {
  let best = null;
  for (const d of Object.keys(DELIMITERS)) {
    const rows = parseCsv(text, d, 200).rows.filter((r) => !isBlank(r));
    if (!rows.length || rows[0].cells.length < 2) continue;
    const width = rows[0].cells.length;
    const even = rows.filter((r) => r.cells.length === width).length / rows.length;
    const names = rows[0].cells.map((c) => c.trim().toLowerCase());
    const hits = columns.filter((c) => names.includes(c.trim().toLowerCase())).length;
    const score = hits * 10 + even * 5 + Math.min(width, 50) / 50;
    if (!best || score > best.score) best = { d, score };
  }
  return best ? best.d : null;
}

const tests = {
  leadingZeros: (v) => /^0\d+$/.test(v),
  longNumbers: (v) => /^\d{16,}$/.test(v),
  shortened: (v) => /^\d(\.\d+)?E\+\d+$/i.test(v),
  dates: (v) => {
    const m = /^(\d{1,2})([/.-])(\d{1,2})\2(\d{4}|\d{2})$/.exec(v);
    return !!m && +m[1] <= 12 && +m[3] <= 12 && +m[1] > 0 && +m[3] > 0 && m[1] !== m[3];
  },
};

/** Values a spreadsheet program is likely to change if the file is opened and saved. */
export function findFragile(rows, out = {}) {
  for (const row of rows) {
    row.cells.forEach((raw) => {
      const v = raw.trim();
      if (v.length < 2 || v.length > 60) return;
      for (const k in tests) {
        if (!tests[k](v)) continue;
        out[k] ||= { count: 0, example: v, line: row.line };
        out[k].count++;
      }
    });
  }
  return out;
}

/** Collects what the checks need from the rows, without keeping the rows. */
export function tally() {
  const t = { header: [], lines: 0, preview: [], uneven: [], unevenCount: 0, fragile: {} };
  t.add = (rows) => {
    for (const row of rows) {
      if (isBlank(row)) continue;
      if (!t.lines++) t.header = row.cells.map((x) => x.trim()); else findFragile([row], t.fragile);
      if (t.preview.length < 6) t.preview.push(row.cells);
      if (row.cells.length !== t.header.length && ++t.unevenCount <= 50) t.uneven.push({ line: row.line, cells: row.cells.length });
    }
    return t;
  };
  return t;
}

/** Reads a large file a piece at a time, so that the memory it takes does not grow with the file. */
export function scanCsv(bytes, encoding, delimiter, piece = 4 * 1024 * 1024) {
  const t = tally();
  const badQuotes = [];
  let ok = true, doubtful = false, rest = '', line = 0, decoder = new TextDecoder(encoding, { fatal: true });
  for (let at = 0; at < bytes.length; at += piece) {
    const last = at + piece >= bytes.length;
    const part = bytes.subarray(at, at + piece);
    let text;
    try { text = decoder.decode(part, { stream: !last }); } catch {
      ok = false;
      decoder = new TextDecoder(encoding);
      text = decoder.decode(part, { stream: !last });
    }
    doubtful ||= /[\u0080-\u009f]/.test(text);
    const parsed = parseCsv(rest + text, delimiter);
    // The last row may go on in the next piece.
    const open = last ? null : parsed.rows.pop();
    rest = open ? (rest + text).slice(open.start) : '';
    const start = line;
    for (const row of parsed.rows) row.line += start;
    line += open ? open.line - 1 : 0;
    t.add(parsed.rows);
    for (const n of parsed.badQuotes) if (!open || n < open.line) badQuotes.push(n + start);
    // A quote that is still open after this much text is not going to close.
    if (parsed.unterminated && (last || rest.length > piece * 2)) return { ...t, ok, doubtful, badQuotes, unterminated: parsed.unterminated + start };
  }
  return { ...t, ok, doubtful, badQuotes, unterminated: 0 };
}

/** Reads bytes in a given encoding. ok is false when the bytes do not fit it. */
export function decode(bytes, encoding) {
  try {
    const text = new TextDecoder(encoding, { fatal: true }).decode(bytes);
    // Windows code pages accept any byte, but leave these control characters behind when wrong.
    return { text, ok: true, doubtful: /[\u0080-\u009f]/.test(text) };
  } catch {
    return { text: new TextDecoder(encoding).decode(bytes), ok: false, doubtful: true };
  }
}

export function encodeUtf8(text, bom) {
  const body = new TextEncoder().encode(text);
  if (!bom) return body;
  const out = new Uint8Array(body.length + 3);
  out.set([0xef, 0xbb, 0xbf]);
  out.set(body, 3);
  return out;
}
