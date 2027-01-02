// A site's own words for a problem, such as "Ask our help desk" in place of the standard advice.
import { sizeText } from './diagnose.js';

export const CODES = ['empty', 'damaged', 'locked', 'unknown-type', 'type-not-allowed', 'excel-as-csv', 'wrong-extension', 'too-large', 'too-small', 'wrong-dimensions', 'rotation',
  'wrong-encoding', 'encoding-unreadable', 'has-bom', 'no-bom', 'wrong-delimiter', 'bad-quotes', 'uneven-rows', 'missing-columns', 'no-rows', 'not-checked'];
const PARTS = ['title', 'detail', 'fix', 'advice'];
const MARKS = ['name', 'size', 'minKB', 'maxKB', 'text'];

/** Throws an Error a person can act on if a code, a part or a mark is misspelt. */
export function checkWording(wording = {}) {
  const only = (value, known, what) => {
    for (const k of Object.keys(value)) if (!known.includes(k)) throw new Error(`Unknown ${what} "${k}" in the wording. Use ${known.join(', ')}.`);
  };
  only(wording, CODES, 'problem code');
  for (const [code, parts] of Object.entries(wording)) {
    if (typeof parts !== 'object' || !parts) throw new Error(`The wording of "${code}" must be an object with ${PARTS.join(', ')}.`);
    only(parts, PARTS, 'part');
    for (const text of Object.values(parts)) {
      if (typeof text !== 'string') throw new Error(`The wording of "${code}" must be text.`);
      only(Object.fromEntries([...text.matchAll(/\{(\w+)\}/g)].map((m) => [m[1], 1])), MARKS, 'mark');
    }
  }
  return wording;
}

/**
 * The problem in the site's words. {name}, {size}, {minKB} and {maxKB} are filled in, and {text} is the standard text.
 * A fix is reworded only where there is one, so a site cannot promise a fix that will not happen.
 */
export function inWords(problem, { info, rules }, wording = {}) {
  const own = Object.hasOwn(wording, problem.code) ? wording[problem.code] : null;
  if (!own) return problem;
  const out = { ...problem };
  for (const part of PARTS) {
    if (!(part in own) || (part === 'fix' && !problem.fix)) continue;
    const marks = { name: info.name, size: sizeText(info.size), minKB: rules.minKB ?? '', maxKB: rules.maxKB ?? '', text: problem[part] ?? '' };
    out[part] = own[part].replace(/\{(\w+)\}/g, (_, k) => marks[k]).trim() || null;
  }
  out.title ||= problem.title;
  return out;
}
