import { TYPES, typeForExtension } from './sniff.js';
import { DELIMITERS } from './csv.js';

const DELIMITER_NAMES = { comma: ',', semicolon: ';', tab: '\t', pipe: '|', '\\t': '\t' };

function number(value, label) {
  if (value === undefined || value === null || value === '') return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) throw new Error(`${label} must be a number above zero.`);
  return n;
}

function range(min, max, label) {
  if (min && max && min > max) throw new Error(`${label}: the minimum is larger than the maximum.`);
}

// A misspelt name would switch a rule off without anyone noticing, so it is an error.
function checkNames(value, known, group) {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error(group ? `The rule "${group}" must be an object with ${known.join(', ')}.` : 'Rules must be an object.');
  for (const k of Object.keys(value)) {
    if (!known.includes(k)) throw new Error(`Unknown rule "${group ? `${group}.` : ''}${k}". Use ${known.join(', ')}.`);
  }
}

/** Checks a site's rules and fills in defaults. Throws an Error a person can act on. */
export function normalizeRules(input = {}) {
  checkNames(input, ['types', 'minKB', 'maxKB', 'image', 'csv'], '');
  if (input.types && typeof input.types !== 'string' && !Array.isArray(input.types)) throw new Error('The rule "types" must be a list, such as ["jpg", "png"].');
  const list = typeof input.types === 'string' ? input.types.split(/[\s,]+/) : input.types || [];
  const types = [...new Set(list.filter(Boolean).map((t) => {
    const type = typeForExtension(t);
    if (!type) throw new Error(`Unknown file type "${t}". Use ${Object.keys(TYPES).filter((x) => x !== 'unknown').join(', ')}.`);
    return type;
  }))];
  const minKB = number(input.minKB, 'Minimum size');
  const maxKB = number(input.maxKB, 'Maximum size');
  range(minKB, maxKB, 'File size');

  const img = input.image ?? {};
  checkNames(img, ['width', 'height', 'minWidth', 'maxWidth', 'minHeight', 'maxHeight'], 'image');
  const width = number(img.width, 'Width'), height = number(img.height, 'Height');
  const image = {
    minWidth: width || number(img.minWidth, 'Minimum width'),
    maxWidth: width || number(img.maxWidth, 'Maximum width'),
    minHeight: height || number(img.minHeight, 'Minimum height'),
    maxHeight: height || number(img.maxHeight, 'Maximum height'),
  };
  range(image.minWidth, image.maxWidth, 'Image width');
  range(image.minHeight, image.maxHeight, 'Image height');

  const c = input.csv ?? {};
  checkNames(c, ['columns', 'delimiter', 'encoding'], 'csv');
  if (c.columns && typeof c.columns !== 'string' && !Array.isArray(c.columns)) throw new Error('The rule "csv.columns" must be a list, such as ["name", "email"].');
  const columns = (typeof c.columns === 'string' ? c.columns.split(',') : c.columns || []).map((x) => String(x).trim()).filter(Boolean);
  const encoding = c.encoding === null ? null : String(c.encoding || 'utf-8').toLowerCase();
  if (encoding && !['utf-8', 'utf-8-bom'].includes(encoding)) throw new Error('CSV encoding must be "utf-8", "utf-8-bom" or null for any.');
  let delimiter = c.delimiter || null;
  if (delimiter) {
    delimiter = DELIMITER_NAMES[delimiter] || delimiter;
    if (!DELIMITERS[delimiter]) throw new Error('CSV delimiter must be comma, semicolon, tab or pipe.');
  }
  return { types, minKB, maxKB, image, csv: { columns, encoding, delimiter } };
}
