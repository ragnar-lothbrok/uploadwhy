// Writes the licences of the libraries inside dist/uploadwhy-pdf.js next to it.
import { readFileSync, writeFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const parts = [['pdf-lib', 'LICENSE.md'], ['@pdf-lib/standard-fonts', 'LICENSE.md'], ['@pdf-lib/upng', 'LICENSE'], ['pako', 'LICENSE'], ['tslib', 'LICENSE.txt']];
let out = 'uploadwhy-pdf.js contains these libraries. uploadwhy itself is under the MIT licence, see LICENSE.\n';
for (const [name, file] of parts) {
  const { version, license } = JSON.parse(readFileSync(new URL(`node_modules/${name}/package.json`, root), 'utf8'));
  const text = readFileSync(new URL(`node_modules/${name}/${file}`, root), 'utf8').replace(/\r/g, '').trim();
  out += `\n${'='.repeat(70)}\n${name} ${version} (${license})\n${'='.repeat(70)}\n\n${text}\n`;
}
writeFileSync(new URL('dist/uploadwhy-pdf.LICENSES.txt', root), out);
