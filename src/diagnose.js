import { TYPES, sniff, extensionOf, typeForExtension } from './sniff.js';
import { DELIMITERS, ENCODINGS, parseCsv, guessDelimiter, decode, scanCsv, tally } from './csv.js';
import { normalizeRules } from './rules.js';

const CSV_LIMIT = 25 * 1024 * 1024; // above this a CSV is checked in pieces and not changed
const CSV_SCAN_LIMIT = 200 * 1024 * 1024;
const nf = (n) => n.toLocaleString('en');
const count = (n, one, many = one + 's') => `${nf(n)} ${n === 1 ? one : many}`;
const list = (a) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} or ${a.at(-1)}`);
const named = (label) => `${/^(SVG|[aeio])/i.test(label) ? 'an' : 'a'} ${label}`;

export const sizeText = (bytes) => (bytes < 1024 ? `${bytes} bytes`
  : bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(bytes < 10240 ? 1 : 0)} KB` : `${(bytes / 1048576).toFixed(1)} MB`);

/** Which format an image can be saved as so the site accepts it. */
export function outputType(type, rules, tooLarge) {
  const allowed = (t) => !rules.types.length || rules.types.includes(t);
  if (tooLarge && type !== 'webp' && allowed('jpg')) return 'jpg';
  if (['jpg', 'png', 'webp'].includes(type) && allowed(type)) return type;
  return ['jpg', 'png', 'webp'].find(allowed) || null;
}

/**
 * The headings a person matched by hand. choice is { "name the site wants": "heading in the file" }.
 * A heading is used once, and only for a column that is really missing.
 */
export function matchColumns(cells, wanted, choice = {}) {
  const header = cells.map((x) => x.trim());
  const used = new Set();
  const out = [];
  for (const to of wanted) {
    const index = header.includes(to) || !Object.hasOwn(choice, to) ? -1 : header.indexOf(choice[to]);
    if (index < 0 || used.has(index) || wanted.includes(header[index])) continue;
    used.add(index);
    out.push({ index, from: header[index], to });
  }
  return out;
}

/** Splits text into the pieces the checks and the preview need. */
export function readCsv(bytes, guess, rules, options = {}) {
  const encoding = options.encoding || guess.encoding;
  const d = decode(bytes, encoding);
  const delimiter = options.delimiter || guessDelimiter(d.text, rules.csv.columns);
  const parsed = parseCsv(d.text, delimiter || ',');
  return { ...d, ...parsed, encoding, delimiter, bom: guess.bom, sure: options.encoding ? true : guess.sure };
}

/** The same answer for a file that is too large to hold as rows. The separator is judged from the first part. */
function readLargeCsv(bytes, guess, rules, options) {
  const encoding = options.encoding || guess.encoding;
  const start = decode(bytes.subarray(0, 1 << 20), encoding).text;
  const delimiter = options.delimiter || guessDelimiter(start, rules.csv.columns);
  return { ...scanCsv(bytes, encoding, delimiter || ','), encoding, delimiter, bom: guess.bom, sure: options.encoding ? true : guess.sure };
}

/**
 * Finds out why a file would be rejected.
 * bytes: Uint8Array, name: file name, rules: see README.
 * options: { encoding, delimiter } chosen by the person, { decodable, width, height } what the browser found when it opened the image.
 *          { columns } headings matched by hand, as { "name the site wants": "heading in the file" }.
 *          { convertible } false when the browser could not read the workbook.
 *          { pdfTool } true when the PDF part of this tool can be used to make a PDF smaller.
 */
export function diagnose(bytes, name, rulesInput, options = {}) {
  const rules = normalizeRules(rulesInput);
  const problems = [];
  const add = (code, title, detail, more = {}) => problems.push({ code, level: 'error', title, detail, fix: null, advice: null, ...more });
  const found = sniff(bytes);
  const ext = extensionOf(name);
  const csvNamed = TYPES.csv.exts.includes(ext);
  if (found.type === 'txt') {
    const sample = decode(bytes.subarray(0, 65536 & ~1), found.text.encoding).text;
    const wantsText = rules.types.includes('txt') && !rules.types.includes('csv');
    if (csvNamed || (!wantsText && !['md', 'log'].includes(ext) && guessDelimiter(sample))) found.type = 'csv';
  }
  const type = found.type;
  const T = TYPES[type];
  const info = {
    type, label: T.label, name, size: bytes.length, width: found.width, height: found.height,
    orientation: found.orientation || 1, animated: !!found.animated,
  };
  if (info.orientation >= 5) [info.width, info.height] = [info.height, info.width];
  // The browser's own answer wins, and is the only one for formats such as TIFF.
  if (options.width) [info.width, info.height] = [options.width, options.height];
  const done = (blocked) => {
    if (blocked) for (const p of problems) p.fix = null;
    return {
      info, problems, rules,
      ok: !problems.some((p) => p.level === 'error'),
      canFix: problems.some((p) => p.fix),
    };
  };

  if (found.empty) {
    add('empty', 'The file is empty', 'It has a name but no content (0 bytes).', {
      advice: 'Go back to where the file came from and save or download it again. If it is in cloud storage, wait for it to finish syncing first.',
    });
    return done(true);
  }

  // Locked and damaged files stop here. Nothing below can help them.
  if (found.locked) {
    const what = found.officeLocked ? 'Office file' : T.label;
    if (type === 'pdf') {
      add('locked', 'The PDF is protected with a password', 'It is encrypted. Many sites cannot read encrypted PDFs, even ones that open for you without asking.', {
        advice: 'Ask whoever sent it for a copy without a password. If it is your own document and you know the password, open it in the app that made it and save a copy without one. This tool does not remove or guess passwords.',
      });
    } else {
      add('locked', `The ${what} is protected with a password`, 'The site will not be able to read what is inside.', {
        advice: 'Open it with the password in the app that made it, turn the password off, and save a copy. This tool does not remove or guess passwords.',
      });
    }
  }
  const damaged = found.truncated || (T.image && options.decodable === false && !['heic', 'tiff', 'avif'].includes(type));
  if (damaged) {
    add('damaged', found.truncated ? 'The end of the file is missing' : 'The image is damaged',
      found.truncated ? `This ${T.label} stops before it should. That usually means a download, copy or sync was cut short.`
        : 'The file starts like an image, but the browser could not open it.', {
        advice: 'Download or copy the file again from the original place, or ask the sender to send it again. The missing part cannot be rebuilt here.',
      });
  }

  // Type and name
  const allowed = !rules.types.length || rules.types.includes(type) || (type === 'csv' && ext === 'txt' && rules.types.includes('txt'));
  const target = T.image ? outputType(type, rules, false) : null;
  const canOpen = options.decodable ?? !['heic', 'tiff'].includes(type);
  const wanted = list(rules.types.map((t) => t.toUpperCase()));
  const claimed = typeForExtension(ext);
  const nameWrong = type !== 'unknown' && !T.exts.includes(ext) && !(type === 'csv' && ext === 'txt' && allowed && rules.types.includes('txt'))
    && !(['zip', 'txt', 'json', 'svg'].includes(type) && ext && !claimed);
  const says = ext ? `The name ends in .${ext}` : 'The name has no ending such as .jpg or .pdf';

  if (type === 'unknown') {
    add('unknown-type', 'The file could not be recognised', `${says}, but the content does not match any kind of file this tool knows.`, {
      advice: 'Open it in the app that made it and export it again in a format the site accepts.',
    });
  } else if (!allowed) {
    const excel = ['xlsx', 'xls'].includes(type);
    const detail = nameWrong ? `${says}, but inside it is ${named(T.label)}. The site accepts ${wanted}.`
      : `This is ${named(T.label)}. The site accepts ${wanted}.`;
    let fix = null, advice = null;
    if (T.image && target && canOpen) fix = `Convert it to ${target.toUpperCase()}`;
    else if (type === 'heic') advice = `This browser cannot open HEIC photos on this device. Open this page in Safari on an iPhone, iPad or Mac, where it can be converted. Or, on a Mac, open the photo in Preview and choose File, Export, JPEG. For new iPhone photos, choose Settings, Camera, Formats, Most Compatible.`;
    else if (excel && rules.types.includes('csv') && options.convertible !== false) fix = 'Convert one sheet to CSV';
    else if (excel && rules.types.includes('csv')) advice = 'Renaming a workbook does not make it a CSV. Open it in Excel, Numbers or Google Sheets and save or download it as "CSV UTF-8". Only one sheet is saved, so check you are on the right one.';
    else if (type === 'html') advice = 'You may have saved a web page, such as a login or error page, instead of the file. Sign in to the site it came from and download it again.';
    else if (['docx', 'doc', 'pptx', 'ppt', 'xlsx', 'xls'].includes(type) && rules.types.includes('pdf')) advice = 'Open it in the app that made it and choose Export or Save as PDF.';
    else advice = `Open it in the app that made it and export it as ${wanted}.`;
    add(excel && ext === 'csv' ? 'excel-as-csv' : 'type-not-allowed',
      nameWrong && claimed ? `This is really ${named(T.label)}` : `The site does not accept ${T.label}s`, detail, { fix, advice });
  } else if (nameWrong) {
    add('wrong-extension', 'The name does not match the content', `${says}, but inside it is ${named(T.label)}.`, {
      fix: `Rename it to end in .${T.exts[0]}`,
    });
  }

  // Size
  const lossy = T.image && target && canOpen;
  const becomesCsv = problems.some((p) => p.fix === 'Convert one sheet to CSV');
  const later = { advice: 'Convert it first. The CSV will have a different size, and it is checked against the limit again.' };
  if (rules.maxKB && bytes.length > rules.maxKB * 1024) {
    const shrink = type === 'pdf' && found.pictures && !found.signed && options.pdfTool === true;
    add('too-large', 'The file is too large', `It is ${sizeText(bytes.length)}. The limit is ${nf(rules.maxKB)} KB.`, lossy
      ? { fix: 'Compress it, and make it smaller only if needed' }
      : becomesCsv ? later : shrink ? { fix: 'Compress the pictures inside it' }
        : { advice: type === 'pdf' && found.signed ? 'This PDF is digitally signed, and making it smaller would break the signature. Ask the sender for a smaller copy, or ask the site whether it can take a larger file.'
          : type === 'pdf' && !found.pictures && options.pdfTool === true ? 'This PDF has no scanned pages or photos to compress. Export it again with a smaller file size setting, or split it into parts.'
            : type === 'pdf' ? 'Export the PDF again with a smaller file size setting, scan at a lower resolution, or split it into parts.'
            : type === 'csv' ? 'Split it into smaller files that each keep the heading row.' : 'Save a smaller version in the app that made it.' });
  }
  if (rules.minKB && bytes.length < rules.minKB * 1024) {
    add('too-small', 'The file is too small', `It is ${sizeText(bytes.length)}. The minimum is ${nf(rules.minKB)} KB.`, lossy
      ? { fix: 'Save it at higher quality, and enlarge it only if needed' }
      : becomesCsv ? later : { advice: 'Check that it is the right file and that it is complete. If it is a scan, scan it again at a higher resolution.' });
  }

  // Image shape
  if (T.image && info.width) {
    const { minWidth, maxWidth, minHeight, maxHeight } = rules.image;
    const side = (min, max) => (min && min === max ? `exactly ${nf(min)}` : min && max ? `${nf(min)} to ${nf(max)}` : min ? `at least ${nf(min)}` : `at most ${nf(max)}`);
    const wants = [(minWidth || maxWidth) && `a width of ${side(minWidth, maxWidth)}`, (minHeight || maxHeight) && `a height of ${side(minHeight, maxHeight)}`].filter(Boolean).join(' and ');
    const off = info.width < minWidth || info.height < minHeight || (maxWidth && info.width > maxWidth) || (maxHeight && info.height > maxHeight);
    if (off) {
      add('wrong-dimensions', 'The image is the wrong size in pixels',
        `It is ${nf(info.width)} × ${nf(info.height)}. The site wants ${wants}.`, lossy
          ? { fix: 'Resize it without stretching' } : { advice: 'Resize it in a photo app.' });
    }
    if (info.orientation !== 1) {
      add('rotation', 'The photo may show up sideways', 'The camera stored the turn as a note instead of turning the picture. Some sites ignore that note.', {
        level: 'warning', fix: lossy ? 'Turn the picture itself' : null,
      });
    }
  }

  // CSV content
  if (type === 'csv' && !found.truncated) {
    if (bytes.length > CSV_SCAN_LIMIT) {
      add('not-checked', 'The rows were not checked', `CSV files over ${sizeText(CSV_SCAN_LIMIT)} are too big to check here.`, { level: 'warning' });
      return done(false);
    }
    const big = bytes.length > CSV_LIMIT;
    const c = big ? readLargeCsv(bytes, found.text, rules, options) : readCsv(bytes, found.text, rules, options);
    const want = rules.csv;
    const { header, lines, preview, uneven, unevenCount, fragile } = big ? c : tally().add(c.rows);
    const before = problems.length;
    info.csv = {
      encoding: c.encoding, sure: c.sure && c.ok, doubtful: c.doubtful, delimiter: c.delimiter, header,
      rowCount: Math.max(0, lines - 1), preview, fragile,
    };
    if (!c.ok) {
      add('encoding-unreadable', 'Some characters could not be read', `The file does not fit ${ENCODINGS[c.encoding] || c.encoding}.`, {
        advice: 'Choose another encoding below. If none of them reads well, export the file again as "CSV UTF-8".',
      });
    } else if (want.encoding && c.encoding !== 'utf-8') {
      add('wrong-encoding', 'The text is saved in the wrong encoding',
        `It ${c.sure ? 'is' : 'looks like'} ${ENCODINGS[c.encoding] || c.encoding}. The site needs UTF-8, so accented letters and symbols may turn into odd characters.`, { fix: 'Save the text as UTF-8' });
    } else if (want.encoding === 'utf-8' && c.bom) {
      add('has-bom', 'There is a hidden marker at the start', 'The file starts with a byte order mark. Some sites read it as part of the first column name.', { level: 'warning', fix: 'Remove the marker' });
    } else if (want.encoding === 'utf-8-bom' && !c.bom) {
      add('no-bom', 'The UTF-8 marker is missing', 'The site asks for UTF-8 with a byte order mark at the start.', { fix: 'Add the marker' });
    }
    const quotesBad = c.unterminated || c.badQuotes.length;
    if (quotesBad) {
      add('bad-quotes', 'Quote marks are not balanced', c.unterminated ? `A quote opened on line ${nf(c.unterminated)} is never closed.`
        : `Check line ${nf(c.badQuotes[0])}${c.badQuotes.length > 1 ? ` and ${nf(c.badQuotes.length - 1)} more` : ''}. There is text or a space in the wrong place next to a quote mark.`, {
        advice: 'Correct the quote marks in a text editor, or export the file again. Changing the separator now could split values in the wrong place.',
      });
    }
    if (want.delimiter && c.delimiter && c.delimiter !== want.delimiter) {
      add('wrong-delimiter', 'The columns are separated by the wrong character',
        `This file uses a ${DELIMITERS[c.delimiter]}. The site needs a ${DELIMITERS[want.delimiter]}.`,
        quotesBad || !c.ok ? {} : { fix: `Change the separator to a ${DELIMITERS[want.delimiter]}` });
    }
    if (unevenCount) {
      info.csv.uneven = uneven;
      const shown = uneven.slice(0, 5).map((r) => `line ${nf(r.line)} has ${nf(r.cells)}`).join(', ');
      add('uneven-rows', `${count(unevenCount, 'row')} ${unevenCount === 1 ? 'has' : 'have'} the wrong number of columns`,
        `The heading row has ${nf(header.length)}, but ${shown}${unevenCount > 5 ? ', and more' : ''}.`, {
          advice: 'Open the file and check these lines. A missing or extra separator is the usual cause. Only you can tell which value belongs where, so this is not changed for you.',
        });
    }
    const missing = want.columns.filter((x) => !header.includes(x));
    if (missing.length) {
      info.csv.missing = missing;
      const matched = quotesBad || !c.ok ? [] : matchColumns(header, want.columns, options.columns);
      const open = missing.filter((m) => !matched.some((x) => x.to === m));
      const near = missing.map((m) => [m, header.find((h) => h.toLowerCase().replace(/[\s_-]/g, '') === m.toLowerCase().replace(/[\s_-]/g, ''))]).filter((x) => x[1]);
      add('missing-columns', `${count(missing.length, 'column')} ${missing.length === 1 ? 'is' : 'are'} missing`,
        `Not found: ${missing.join(', ')}. The file has: ${header.join(', ') || 'no columns'}.`, {
          fix: matched.length ? `Rename ${matched.map((x) => `"${x.from}" to "${x.to}"`).join(', ')}` : null,
          advice: !open.length ? null : matched.length ? `Still missing: ${open.join(', ')}. Match or add ${open.length === 1 ? 'it' : 'them'}.` : near.length ? `Rename ${near.map(([m, h]) => `"${h}" to "${m}"`).join(', ')} if they mean the same thing.${near.length < missing.length ? ' Add the others.' : ''}`
            : 'Add the missing columns in your spreadsheet, or rename the ones that mean the same thing.',
        });
    }
    if (lines === 1) add('no-rows', 'There are no rows under the headings', 'The site will have nothing to import.', { level: 'warning' });
    if (big) {
      for (const p of problems.slice(before)) {
        if (p.fix) Object.assign(p, { fix: null, advice: `This file is over ${sizeText(CSV_LIMIT)}, which is too big to change here. Split it into parts that each keep the heading row, or correct it in the app it came from.` });
      }
    }
  }

  return done(damaged || found.locked || type === 'unknown');
}
