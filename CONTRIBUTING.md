# Contributing to uploadwhy

Thank you for helping. uploadwhy is open source under the MIT licence, and anything you contribute is published under the same licence.

Good first contributions:

- A file that uploadwhy judges wrongly. Open an issue that says what the file is, what the rules were and what you expected. Do not attach the file if it holds anything private. Describe how to make one like it.
- A clearer sentence. The messages are read by people who are already stuck, so plain wording matters.
- A new check or fix, with tests.

## What you need

- Node 22 or later
- Google Chrome, for the browser tests
- macOS only if you want to remake the HEIC sample. Everything else works on Linux and Windows.

## Set up

```bash
git clone https://github.com/ragnar-lothbrok/uploadwhy.git
cd uploadwhy
npm ci
npm start
```

Then open http://127.0.0.1:4817/. `npm ci` installs esbuild for the build, playwright-core to drive Chrome in the tests, and pdf-lib. The widget, `dist/uploadwhy.js`, has no dependencies of its own, and it should stay that way. pdf-lib goes only into the optional PDF part, `dist/uploadwhy-pdf.js`.

## Tests

```bash
npm test
```

That runs everything. The twelve files can also be run one at a time:

| Command | What it covers |
| --- | --- |
| `node --test test/core.test.mjs` | Detection from bytes, the rules, CSV reading and writing. No browser |
| `node --test test/images.test.mjs` | Resizing, compressing, converting and rotating images, in Chrome |
| `node --test test/page.test.mjs` | The page with every sample, the docs pages, keyboard use, and a check that no file data leaves the browser |
| `node --test test/widget.test.mjs` | The widget, its events and its result shapes |
| `node --test test/xlsx.test.mjs` | Turning an Excel workbook into a CSV |
| `node --test test/pdf.test.mjs` | Making scanned PDFs smaller, and the cases where it must refuse |
| `node --test test/gaps.test.mjs` | Odd PDFs, very large pictures, slow fixes, form resets and files that cannot be read |
| `node --test test/choices.test.mjs` | Crop position and column matching |
| `node --test test/heic.test.mjs` | HEIC photos. The last test is skipped where the computer cannot decode HEVC |
| `node --test test/xls.test.mjs` | Older Excel workbooks |
| `node --test test/batch.test.mjs` | Several files at once, and the ZIP |
| `node --test test/look.test.mjs` | The bench, light and dark, colour contrast, page titles, descriptions and the sitemap |

Name new test files `something.test.mjs`. `test/helpers.mjs` is shared set-up, not a test.

## Where things are

| Path | What is there |
| --- | --- |
| `src/sniff.js` | Works out the real type of a file from its bytes |
| `src/rules.js` | Checks a site's rules and fills in defaults |
| `src/diagnose.js` | Compares the file with the rules and writes the messages |
| `src/csv.js` | Reads and writes CSV without changing any value |
| `src/fix.js` | Makes the fixed copy |
| `src/xlsx.js` | Reads one sheet of an Excel workbook, using only what the browser has |
| `src/pdf.js` | Makes a PDF smaller. The only file that uses a library, and it is built into its own script |
| `src/panel.js`, `src/index.js` | The panel, the widget and the public functions |
| `dist/uploadwhy.js`, `dist/uploadwhy-pdf.js` | The built scripts. Never edit them by hand |
| `docs/` | The docs pages, plain HTML and CSS with no build step |
| `theme.css` | Every colour, size and movement of the pages. The panel has its own copy in `src/panel-css.js`, because it must work on other sites. A test checks that the two agree |
| `docs/diagrams/` | The draw.io file and the SVG files. Both are written by `npm run diagrams`, so change `scripts/diagrams.mjs` |
| `scripts/` | The sample, diagram and picture makers, and the local server |

## How the code is written

- Plain JavaScript modules, two spaces, single quotes, semicolons. There is no linter, so follow the file you are in.
- No dependencies in `src/`, except pdf-lib in `src/pdf.js`. Use what the browser already has. Nothing that the main script imports may import a library.
- Read the bytes. Never trust the file name or the type the browser reports.
- Never change the original file. A fix always makes a copy.
- If a fix could lose or change data, do not make it. Explain the problem and say what the person can do. A CSV fix must compare every value before and after.
- Never remove, guess or work around a password.
- Never send file data anywhere. The page has a strict content security policy, and a test checks that no request carries file data.
- Messages are short, plain and honest. Say what is wrong, then what to do. No jargon where a common word will do.
- The interface must work by keyboard and at phone width.

## Changing behaviour

When you add or change something, keep these in step. A test fails if the first two drift.

1. A new problem code goes in the "Problem codes" table in `README.md` and in `docs/reference.html`.
2. A new public function or rule goes in the same two places.
3. Run `npm run build` and include `dist/uploadwhy.js` in your change. The workflow fails if it does not match the source.

## Sample and test files

Every sample and test file is made by a script in `scripts/` or inside a test. Keep it that way.

- Use invented data only: made-up names, `example.com` addresses and drawn pictures.
- Never add a real photo, a real document, real personal data, a secret, a key or a `.env` file, even as a test case.
- If a real file shows a bug, work out what is special about it and build a small file with the same feature.

## Proposing a change

1. For anything larger than a small fix, open an issue first so the approach can be agreed.
2. Make a branch from `main`.
3. Make the change with tests. A new check needs a test for a file that has the problem, a file that does not, and, if it offers a fix, proof that the fixed copy passes the rules.
4. Run `npm run build` and `npm test`.
5. Open a pull request that says what changed and why.

Commit messages are one short line in the imperative, such as "Report portrait HEIC photos the right way round", with no full stop.

A reviewer will check that:

- the tests pass and cover the change
- the original file is never changed and no data is lost
- nothing is sent over the network
- the wording is plain
- the README and the docs match the behaviour
- `dist/` is rebuilt
- no dependency was added to `src/`
