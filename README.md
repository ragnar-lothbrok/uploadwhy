# uploadwhy

uploadwhy tells you why a website rejected your file upload, and makes a corrected copy in the browser when that is safe. It checks photos, PDFs and CSV files for the usual causes of an "invalid file" message: file type, size in KB, width and height, encoding and columns. It is free and open source, for anyone whose file was refused and for people who run an upload form.

![The page with a sample photo on a green repair mat. Two numbered tags name its faults, a ruler shows its size against the limit, and the fixed copy lies beside it](docs/screenshots/desktop-light.png)

**[Open the page](https://ragnar-lothbrok.github.io/uploadwhy/)** · **[Try the widget](https://ragnar-lothbrok.github.io/uploadwhy/widget.html)** · **[Read the docs](https://ragnar-lothbrok.github.io/uploadwhy/docs/)** · **[Run it locally](#run-it-locally)**

uploadwhy reads the bytes of the file, not just its name, and says what is wrong in plain words. Then it makes a corrected copy or explains what to do instead. Files stay in the browser. There is no server and nothing is uploaded.

It is for two groups of people:

- **Anyone whose file was refused** by a form, such as a job application, a visa or exam portal, or a contact import. They open the page, type in what the site asks for, and choose the file.
- **People who run an upload form.** They add one script and a short list of rules, and their visitors get an explanation and a corrected copy next to the file input.

## What is in this repo

| Part | Where | What it is |
| --- | --- | --- |
| The page | `index.html` | Check one file against rules you type in or load from a link |
| The widget | `dist/uploadwhy.js` | One script, no dependencies, that watches a file input on your own site |
| The PDF part | `dist/uploadwhy-pdf.js` | A second, optional script that makes scanned PDFs smaller. It contains the pdf-lib library |
| The widget demo | `widget.html` | A working form that shows the events your page receives |
| Sample files | `samples/` | Fifteen invented files, each with a different problem |
| The docs | `docs/` | An overview and a reference for the rules, events, functions and results |

Nothing here stands in for an outside service. There are no accounts, no server calls and no scripts loaded from other sites. The people and addresses in the sample files are made up.

## How to use it

### If a site refused your file

1. Open [the page](https://ragnar-lothbrok.github.io/uploadwhy/).
2. Say what the site asks for. Pick a ready example such as "Passport style photo", or open the rules and type in the file type, the size in KB and, for a picture, the width and height. The form that refused you usually states these next to its upload button.
3. Choose the file, or drop it on the page.
4. Read what is wrong. Each problem has a numbered tag, yellow if it can be fixed here and red if it needs you, and either a **Fix** or a **What to do**.
5. Press **Make a fixed copy**, compare it with your file on the mat, and download the copy. Your own file is not changed.
6. Upload the copy to the site.

You can choose several files at once. They are listed above the bench with their state, and "Download all that meet the rules" puts the good files and the fixed copies in one ZIP. Files that still break a rule are named and left out.

![Four files above the bench: one meets the rules, two can be fixed and one needs the person, with a button to download all that meet the rules](docs/images/several.png)

The page opens with an invented sample photo on the bench, so you can see what a result looks like. "Try a sample" has fourteen more. Your own file replaces the sample.

![The result for a photo: the problems, a choice between a white border and a crop, your file and the fixed copy, and a download button](docs/images/photo.png)

An Excel workbook where a CSV is wanted works the same way. You choose the sheet and see the first rows before you download:

![The result for a workbook: the sheet that was converted, notes about dates, and the first rows of the new CSV](docs/images/workbook.png)

You can also send someone to the page with the rules filled in. Set them and choose "Copy a link with these rules".

### If you run an upload form

1. Copy [`dist/uploadwhy.js`](dist/uploadwhy.js) to your site.
2. Load it, and write your rules on the file input:

   ```html
   <script src="/js/uploadwhy.js" defer></script>

   <input type="file" name="photo" data-uploadwhy='{"types":["jpg","png"],"maxKB":500}'>
   ```

3. Choose a file that breaks a rule. The panel appears under the input. Nothing else in your form changes.

[Add it to an upload form](#add-it-to-an-upload-form) has the events, the options and a way to stop a form from being sent with a bad file. [Rules](#rules) lists every rule.

### If something does not work

| What you see | Why, and what to do |
| --- | --- |
| No panel appears in your form | The file meets the rules, or the rules have a mistake. Open the browser console: a mistake is written there |
| "Unknown rule" or "Unknown file type" | A name in the rules is misspelt. The message names it |
| The input was added after the page loaded | Call `Uploadwhy.attachAll()`, or `attach` for that input |
| A HEIC photo is not converted | This browser cannot open HEIC on this device. Use Safari, or Chrome on a device that can play HEVC video |
| A large PDF gets advice but no fix | PDF shrinking is off until you add the second script, see [Shrinking PDFs](#shrinking-pdfs). Signed PDFs and PDFs without JPEG pictures are never shrunk |
| A drawn sheet of paper in place of your picture | The browser cannot show that kind of picture, or your Content Security Policy blocks it. Allow `blob:` in `img-src` |
| The CSV shows odd letters | The encoding was guessed wrongly. Choose another one in the panel until the words look right |
| The copy passes here and the site still refuses it | The site has a rule it does not publish. Ask the site |

## Architecture and design

uploadwhy is a set of static files. There is no server of its own, no database and no account. Everything that touches a file runs in the browser of the person who chose it.

The four diagrams below can be opened and edited in [draw.io](https://app.diagrams.net): they are the four pages of [`docs/diagrams/uploadwhy.drawio`](docs/diagrams/uploadwhy.drawio).

### Architecture diagram

![The static host sends files to the browser. In the browser, the page or your form passes the chosen file to the panel, which uses the checks and the fixes and holds the fixed copy. No file data leaves the browser.](docs/diagrams/architecture.svg)

The only arrows that cross the edge of the browser point inwards, and they carry static files. Your form still sends the file to your own server when the person submits it. That step is yours and is not part of uploadwhy.

| Part | What it does | Where the code is |
| --- | --- | --- |
| Static file host | Serves the files. GitHub Pages serves this repo from the root of `main` | `.nojekyll`, the repo root |
| The page | Lets a person type in a site's rules, choose a file and download a fixed copy | `index.html`, `site.js`, `site.css` |
| The widget | Watches a file input on your form, shows the panel under it, and reports through events | `src/index.js` |
| The widget demo | A working form that shows the events | `widget.html`, `widget-demo.js` |
| The panel | Shows the problems, the preview, the choices and the fixed copy, inside a shadow root | `src/panel.js`, `src/panel-css.js` |
| Checks | Find the real type from the bytes, check the rules, and compare the file with them | `src/sniff.js`, `src/rules.js`, `src/diagnose.js`, `src/csv.js` |
| Fixes | Make the fixed copy: redraw images, rewrite CSV, convert a workbook sheet, rename | `src/fix.js`, `src/xlsx.js`, `src/xls.js`, `src/heic.js` |
| The PDF part | Makes a scanned PDF smaller. Built into its own script with the pdf-lib library | `src/pdf.js`, built to `dist/uploadwhy-pdf.js` |
| Built scripts | What a site copies. Committed, and checked against the source by the workflow | `dist/` |
| Docs pages | An overview and a reference, plain HTML | `docs/` |
| Build script | Bundles `src/` into the two scripts and writes the licence file | `scripts/build.mjs`, `scripts/licences.mjs` |
| Local server | Serves the folder on your own computer for `npm start` and the tests | `scripts/serve.mjs` |
| Diagram and picture makers | Write the draw.io file, the diagrams and the pictures in this README | `scripts/diagrams.mjs`, `scripts/screenshots.mjs` |
| Sample maker | Draws the invented sample files | `scripts/make-samples.mjs`, `scripts/bytes.mjs`, `samples/` |
| Tests | Twelve test files, one in Node alone and eleven that drive Chrome | `test/` |
| Workflow | Builds, compares `dist` with the source, and runs the tests on each push | `.github/workflows/test.yml` |

### Main flows

What happens to a file, on the page and in the widget:

![The bytes are read first. Empty, cut off, locked and unknown files are explained and not changed. Other files are compared with the rules. A problem that is safe to fix leads to a copy, which is checked again and then downloaded or put in the form. Anything else is explained.](docs/diagrams/file-flow.svg)

A visitor chooses a file in a form that uses the widget:

![The visitor chooses a file, the widget has the panel check it and sends uploadwhy:checked. The visitor makes a fixed copy and uses it, the widget puts it in the file input and sends uploadwhy:fixed, and the form is submitted as usual.](docs/diagrams/widget-flow.svg)

### Data model

There is no database. The code works with a few plain objects, shown here as they are returned by `inspect`, `diagnose` and `fixFile`. The field tables are under [Using it from code](#using-it-from-code).

![FixedCopy points to a Diagnosis. A Diagnosis has Problems, one FileInfo and the Rules. FileInfo has CsvInfo for CSV files and SheetInfo for workbooks. Rules hold ImageRules and CsvRules.](docs/diagrams/data-model.svg)

Where state is kept:

- **In memory only.** The chosen file, the diagnosis and the fixed copy live in the page until it is closed or another file is chosen. Nothing is written to local storage, cookies or a server.
- **In the address.** The page can put the rules into the part of the address after `#rules=`, so a link can carry them. That part of an address is not sent to the server. It holds rules only, never anything from a file.
- **In files.** The only file that is written is the fixed copy, and only when the person downloads it or chooses to use it in the form.

File formats:

| | Formats |
| --- | --- |
| Recognised from the bytes | JPG, PNG, WebP, GIF, BMP, TIFF, HEIC, AVIF, SVG, PDF, CSV, text, JSON, HTML, Excel and older Excel, Word and older Word, PowerPoint and older PowerPoint, ZIP, MP4 video |
| Read in full | Images the browser can open, CSV text in UTF-8, UTF-16 and a list of older encodings such as Windows-1252, `.xlsx` workbooks, and PDFs when they are shrunk |
| Written | JPG, PNG or WebP images, CSV in UTF-8 with or without a byte order mark, PDF, and a renamed copy of any file whose name was the only problem |
| Rules | A plain object, written as JSON in `data-uploadwhy` and in a rules link |

### Design decisions

- **Everything runs in the browser.** People check passports, payslips and contact lists. A tool that never receives the file cannot leak it.
- **The bytes decide the type, not the name.** A wrong file ending is one of the most common reasons for a refusal, so the name cannot be trusted.
- **A fix always makes a copy.** The original file is never changed, so a bad fix costs nothing.
- **Every copy is checked again** against the same rules before it is offered, so the panel never claims more than it did.
- **If a fix could lose data, it is not made.** Uneven rows, broken quotes and missing columns are explained with line numbers. A CSV fix compares every value before and after.
- **A mistake in the rules is an error.** An unknown rule name stops the widget with a message, because a rule that is silently skipped looks like a file that passed.
- **The main script has no dependencies.** It uses what browsers already have: canvas for images, `TextDecoder` for encodings, `DecompressionStream` and `DOMParser` for workbooks.
- **The one library sits in its own script.** PDF shrinking needs pdf-lib, so it is a second file that is loaded only where a site switches it on, and only when a PDF is shrunk.
- **The panel lives in a shadow root.** The styles of the host site and of the panel cannot change each other.
- **The built scripts are committed.** A site can copy one file without a build step, and the workflow fails if that file does not match the source.

## Run it locally

You need [Node](https://nodejs.org/) 22 or later and git. Nothing else has to be installed to see the page, because the built script is in the repo. There is no database, no sign-in and nothing to configure.

1. Get the code.

   ```bash
   git clone https://github.com/ragnar-lothbrok/uploadwhy.git
   cd uploadwhy
   ```

2. Start the local server.

   ```bash
   npm start
   ```

   It prints the address it is serving: `http://127.0.0.1:4817/`

3. Open http://127.0.0.1:4817/ in your browser. You should see the heading "Why was my file rejected?". Choose "No file to hand? Try a sample" to load one of the sample files.

4. The widget demo is at http://127.0.0.1:4817/widget.html and the docs are at http://127.0.0.1:4817/docs/.

If port 4817 is taken, choose another:

```bash
PORT=4900 npm start
```

To run the tests you also need Google Chrome. Install the two test and build tools once, then run every test:

```bash
npm ci
npm test
```

The run usually takes under a minute and ends with a count of passed tests and `fail 0`.

To stop the server, press Ctrl+C in the terminal where it is running.

## What it finds and what it fixes

| Problem | What uploadwhy does |
| --- | --- |
| The name does not match the content, such as a PNG called `.jpg` | Renames the copy |
| Image type the site does not accept | Converts to JPG, PNG or WebP |
| HEIC photo sent as JPG | Converts it if the browser can open HEIC, otherwise explains how |
| Image over or under the size limit | Changes quality first, then pixel size if the rules allow |
| Wrong width or height | Resizes without stretching. You choose a white border or a crop if the shape differs, and which part a crop keeps |
| Photo that relies on a rotation note | Turns the picture itself |
| CSV in UTF-16, Windows-1252 or another encoding | Saves as UTF-8. The encoding can be changed if the guess is wrong |
| CSV with the wrong separator | Changes it, then compares every value with the original |
| CSV without a column the site asks for | Lists what is missing. If the file has it under another name, you match the two and the heading is renamed |
| CSV with uneven rows or broken quotes | Explains and gives line numbers. Not changed |
| Excel workbook (`.xlsx` or `.xls`) where a CSV is wanted, also when it was renamed to `.csv` | Converts one sheet to CSV. You choose the sheet if there are several |
| PDF or Office file with a password | Explains. Never removes or guesses a password |
| Empty, cut-off or damaged file | Explains. Not repaired |
| Scanned PDF over the size limit | Saves the pictures inside it again at lower quality, if the site has added the PDF part. Text, links and form fields are not touched |
| Other PDF over the size limit, or a signed one | Explains. Not compressed |

It also warns about CSV values that a spreadsheet may change when the file is opened and saved: leading zeros, long numbers and dates that can be read two ways.

## Browsers

The page and the widget need a current browser. They have been checked in Chrome on a computer. An earlier version, before the present design, was also checked in Safari on an iPhone simulator. Firefox and Safari on a Mac have not been checked yet.

## Add it to an upload form

Copy [`dist/uploadwhy.js`](dist/uploadwhy.js) (about 75 KB, 29 KB gzipped, no dependencies) to your site:

```html
<script src="/js/uploadwhy.js" defer></script>

<input type="file" id="photo"
  data-uploadwhy='{"types":["jpg","png"],"maxKB":500,"image":{"maxWidth":2000}}'>
```

When a chosen file breaks a rule, a panel appears under the input. If the person picks "Use the fixed copy", the input then holds that copy and your form sends it as usual. The person can also ignore the panel, so nothing is blocked.

From code:

```js
const watcher = Uploadwhy.attach(input, { types: ['csv'], csv: { delimiter: 'comma' } });

input.addEventListener('uploadwhy:fixed', (e) => {
  const { file, original, changes, diagnosis } = e.detail;
});

watcher.detach(); // when you remove the form
```

| Event on the input | When | `detail` |
| --- | --- | --- |
| `uploadwhy:checked` | Each chosen file has been checked | `file`, `diagnosis` |
| `uploadwhy:failed` | The browser could not read the file, for example because it was moved or is still syncing | `file`, `message` |
| `uploadwhy:fixed` | The person chose to use the fixed copy | `file`, `original`, `changes`, `diagnosis` |

After `uploadwhy:fixed` the input also fires `input` and `change`, so existing code sees the new file. Your own `change` handler runs for the first file too, before it has been checked. If you upload as soon as a file is chosen, wait for `uploadwhy:checked` and look at `diagnosis.ok`. Every chosen file ends in either `uploadwhy:checked` or `uploadwhy:failed`. Resetting the form removes the panel.

To stop the form from being sent while the file breaks a rule, use the browser's own form check:

```js
const judge = (e) => {
  input.setCustomValidity(e.detail.diagnosis.ok ? '' : 'This file does not meet the rules. See below.');
};
input.addEventListener('uploadwhy:checked', judge);
input.addEventListener('uploadwhy:fixed', judge);
input.addEventListener('change', () => { if (!input.files.length) input.setCustomValidity(''); });
```

Check the file on your server as well. Anything in a browser can be bypassed.

| Option, third argument of `attach` | Default | Meaning |
| --- | --- | --- |
| `replace` | `true` | Put the fixed file into the input. With `false` you only get the event |
| `showWhenOk` | `false` | Show the panel for files that pass as well |
| `wording` | none | Your own words for a problem, see [Your own words](#your-own-words) |
| `pdfScript` | none | Address of `uploadwhy-pdf.js` on your site. Give it to let people shrink PDFs, see below |

### Your own words

You can replace any text about a problem, for example to point people to your help desk or to explain why you have a rule. Use the [problem code](#problem-codes) and the part: `title`, `detail`, `fix` or `advice`.

```html
<input type="file" data-uploadwhy='{"types":["jpg"],"maxKB":100}'
  data-uploadwhy-wording='{"too-large":{"detail":"{name} is {size}. We can take {maxKB} KB."},"locked":{"advice":"{text} Or ask our help desk."}}'>
```

From code, pass `wording` as an option of `attach`. The marks `{name}`, `{size}`, `{minKB}` and `{maxKB}` are filled in, and `{text}` is the standard text. The words are shown as plain text, never as HTML. A misspelt code or mark is an error in the console. `fix` is used only where a fix is offered. Events carry the standard texts.

### Shrinking PDFs

Scanned PDFs are often too large for a form. uploadwhy can make them smaller, but only if you switch it on, because it needs a second script, [`dist/uploadwhy-pdf.js`](dist/uploadwhy-pdf.js) (about 430 KB, 180 KB gzipped). Copy it to your site with [`uploadwhy-pdf.LICENSES.txt`](dist/uploadwhy-pdf.LICENSES.txt), then say where it is:

```html
<input type="file" data-uploadwhy='{"types":["pdf"],"maxKB":500}' data-uploadwhy-pdf="/js/uploadwhy-pdf.js">
```

or `Uploadwhy.attach(input, rules, { pdfScript: '/js/uploadwhy-pdf.js' })`.

The script is fetched from that address the first time someone asks to shrink a PDF, and not before. That request carries no file data. Without `pdfScript` nothing is fetched and a PDF that is too large gets advice only. You can also load the script yourself with a `<script>` tag, and then no address is needed.

What it does, in order, stopping as soon as the file fits:

1. Packs the file more tightly without changing any picture.
2. Saves the JPEG pictures inside it again at lower quality.
3. Makes those pictures smaller in pixels, down to half their size and no further.

Text you can select, links, form fields and the page size stay as they are. It refuses when the PDF is signed (the signature would break), locked, has no JPEG pictures, or cannot be made small enough without becoming hard to read. Pictures in print colours or special inks, and pictures stored in other ways than JPEG, are left alone, because saving them again would change their colours.

To do the same work without the panel, see [Using it from code](#using-it-from-code).

The panel uses a shadow root, so your styles do not affect it. Set `--uploadwhy-accent`, `--uploadwhy-ink`, `--uploadwhy-bg`, `--uploadwhy-line`, `--uploadwhy-soft`, `--uploadwhy-tint`, `--uploadwhy-good`, `--uploadwhy-bad` or `--uploadwhy-on-accent` to match your colours. The green mat and the yellow tags are `--uploadwhy-mat`, `--uploadwhy-mat-line`, `--uploadwhy-on-mat`, `--uploadwhy-tag` and `--uploadwhy-on-tag`. Colours you do not set follow the `color-scheme` of your page, and are light if it has none. With a Content Security Policy, allow `blob:` in `img-src` for the previews.

Keep your server checks. This helps people send the right file. It does not protect your server.

## Rules

Every rule is optional.

| Rule | Example | Notes |
| --- | --- | --- |
| `types` | `["jpg", "pdf"]` | `jpg`, `png`, `webp`, `gif`, `bmp`, `tiff`, `heic`, `avif`, `svg`, `pdf`, `csv`, `txt`, `json`, `html`, `xlsx`, `xls`, `docx`, `doc`, `pptx`, `ppt`, `zip`, `mp4` |
| `minKB`, `maxKB` | `20`, `100` | 1 KB is 1024 bytes. Images are kept under 1000 bytes per KB where possible, because some sites count that way |
| `image.width`, `image.height` | `413`, `531` | Exact pixels. These win over a range for the same side |
| `image.minWidth`, `maxWidth`, `minHeight`, `maxHeight` | `200`, `600` | A range in pixels |
| `csv.columns` | `["name", "email"]` | Must match exactly. Order does not matter and extra columns are fine |
| `csv.delimiter` | `"comma"` | `comma`, `semicolon`, `tab` or `pipe`. Any separator is accepted if left out |
| `csv.encoding` | `"utf-8"` | `"utf-8"` (default), `"utf-8-bom"`, or `null` for any |

A mistake in the rules, such as a misspelt name or a minimum above the maximum, is an error that says what to change. Where you see it depends on how you add the rules:

- `Uploadwhy.attach` and the other functions throw it.
- With `data-uploadwhy`, it appears only in the browser console, and that input is not checked. Nothing is shown to visitors, so open the console once after you change the rules.
- On the page, it is shown above the file picker.

## Using it from code

The script adds one global, `Uploadwhy`. In a bundler or in Node, import the same names from `src/index.js`.

```js
const diagnosis = await Uploadwhy.inspect(file, { types: ['jpg'], maxKB: 100 });
if (!diagnosis.ok && diagnosis.canFix) {
  const result = await Uploadwhy.fixFile(file, diagnosis, { mode: 'crop' });
  console.log(result.file, result.changes);
}
```

### Functions

| Name | What it does |
| --- | --- |
| `attach(input, rules, options)` | Watches a file input, as described above. Returns `{ detach() }`. Attaching again replaces the earlier rules |
| `attachAll(root)` | Attaches to every `input[data-uploadwhy]` inside `root`, or the whole page. It runs once by itself when the page loads. Call it again after you add inputs later |
| `inspect(file, rules, options)` | Reads a `File` and resolves to a diagnosis. Also tests whether this browser can open the image |
| `fixFile(file, diagnosis, options)` | Resolves to a fixed copy. Needs the diagnosis from `inspect`. Rejects with an `Error` when there is nothing to fix or the limits cannot be met. The message can be shown to people |
| `diagnose(bytes, name, rules, options)` | The same checks on a `Uint8Array`, returned at once. The only check that works in Node. It cannot tell whether a browser can open the image |
| `normalizeRules(rules)` | Checks rules and returns them with every default filled in, or throws. Useful for testing your rules |
| `Panel` | The panel used by the page and the widget. It is exported for the page in this repo and may change, so use `attach` instead |

| Option | Used by | Meaning |
| --- | --- | --- |
| `encoding` | `inspect`, `diagnose`, `fixFile` | Read the CSV in this encoding instead of guessing, for example `"windows-1251"`. Give the same value to `inspect` and `fixFile` |
| `delimiter` | `inspect`, `diagnose`, `fixFile` | Read the CSV with this separator instead of guessing: `","`, `";"`, `"\t"` or `"\|"`. Give the same value to both |
| `mode` | `fixFile` | When the picture has a different shape from the rules: `"pad"` (default) adds a white border, `"crop"` trims the edges |
| `at` | `fixFile` | With `"crop"`, which part to keep: 0 is the left or the top, 0.5 (default) the middle, 1 the right or the bottom |
| `columns` | `inspect`, `fixFile` | Headings that mean the same as a missing column, as `{ "email": "E-mail address" }`: the name the site wants, then the heading in the file. Give the same value to both |
| `sheet` | `fixFile` | Name of the workbook sheet to convert to CSV. Without it, the first sheet that is not hidden |
| `pdfScript` | `inspect`, `fixFile` | Address of `uploadwhy-pdf.js`. Give the same value to both. Without it a PDF is not offered a fix, unless the script is already on the page |

### The diagnosis

| Field | Meaning |
| --- | --- |
| `ok` | `true` when there are no errors. Warnings do not count |
| `canFix` | `true` when at least one problem can be fixed. Others may remain |
| `problems` | A list of problems, empty for a good file |
| `info` | What the file is |
| `rules` | Your rules with the defaults filled in |
| `decodable` | From `inspect` only: whether the browser could open the image. `undefined` for other files |

Each entry in `problems` has:

| Field | Meaning |
| --- | --- |
| `code` | One of the codes below |
| `level` | `"error"` or `"warning"` |
| `title`, `detail` | Plain English text for the person |
| `fix` | What fixing it will do, or `null` if it cannot be fixed here |
| `advice` | What to do instead, or `null` |

`info` has `type` (one of the names in the `types` rule, or `"unknown"`), `label`, `name`, `size` in bytes, `width`, `height`, `orientation` (the EXIF value, 1 when upright) and `animated`. Width and height are as people see the picture, after rotation, and are `undefined` when not known. For a workbook that can be converted, `info.sheets` lists each sheet with `name` and `hidden`.

For a CSV, `info.csv` has:

| Field | Meaning |
| --- | --- |
| `encoding`, `delimiter` | What was used to read it. `delimiter` is `null` for a single column |
| `sure` | `false` when the encoding is a guess |
| `doubtful` | `true` when the text has characters that suggest the wrong encoding |
| `header`, `rowCount` | Column names, and the number of rows under them |
| `preview` | The first six rows, including the headings |
| `fragile` | Values a spreadsheet may change: `leadingZeros`, `longNumbers`, `dates` and `shortened`, each with `count`, `example` and `line` |
| `uneven` | Only when rows are uneven: up to 50 entries with `line` and `cells` |
| `missing` | Only when columns are missing: their names |

### The fixed copy

`fixFile` resolves to:

| Field | Meaning |
| --- | --- |
| `file` | The new `File`. A changed file gets `-fixed` in its name, unless the ending changed |
| `original` | The file you passed in, unchanged |
| `changes` | A list of sentences saying what was done |
| `notes` | A list of things to know, such as lost photo details |
| `diagnosis` | A new diagnosis of the fixed copy. Look at `diagnosis.ok`, because some problems may remain |
| `csv` | For a converted CSV: `rowCount`, `changedCount`, and `changed` with up to 20 entries of `line`, `before` and `after`. Otherwise `null` |
| `sheet` | For a workbook: the name of the sheet that was converted. Otherwise `null` |

### Problem codes

| Code | Level | Can it be fixed here? |
| --- | --- | --- |
| `empty` | error | No |
| `damaged` | error | No. The end is missing or the image cannot be opened |
| `locked` | error | No. A password or encryption |
| `unknown-type` | error | No |
| `type-not-allowed` | error | Images the browser can open, if JPG, PNG or WebP is allowed. An Excel workbook, if CSV is allowed |
| `excel-as-csv` | error | Yes, by converting one sheet |
| `wrong-extension` | error | Yes |
| `too-large` | error | Images. PDFs with JPEG pictures inside, if the PDF part is switched on |
| `too-small` | error | Images only |
| `wrong-dimensions` | error | Yes, if the browser can open the image |
| `rotation` | warning | Yes, if the browser can open the image |
| `wrong-encoding` | error | Yes |
| `encoding-unreadable` | error | No. Choose another encoding |
| `has-bom` | warning | Yes |
| `no-bom` | error | Yes |
| `wrong-delimiter` | error | Yes, unless the quotes are broken or the encoding cannot be read |
| `bad-quotes` | error | No |
| `uneven-rows` | error | No |
| `missing-columns` | error | When a heading in the file is matched to it |
| `no-rows` | warning | No |
| `not-checked` | warning | No. The CSV is over 200 MB |

When a file is empty, damaged, locked or unknown, nothing in it is offered a fix.

## Limits

- Encoding detection is a guess unless the file has a byte order mark or is valid UTF-8. Look at the preview before you use the copy.
- Phones limit how large a picture the browser can save. A bigger one is made smaller in pixels, and the result says so.
- HEIC conversion depends on the browser and the device. Safari opens HEIC itself. Elsewhere uploadwhy reads the file and hands the picture to the browser's own HEVC video decoder, which Chrome and Edge have on many computers and phones. Where there is none, the page says what to do. No decoder is bundled: the common one, libheif, is LGPL and adds more than a megabyte. Depth maps, bursts and edits that are stored beside the photo are ignored.
- Saving an image again loses a little quality, except for PNG. It also drops hidden details such as date and location, and only the first frame of an animation is kept.
- A very narrow size range with a fixed pixel size, such as 95 to 100 KB at exactly 600 × 400, may not be reachable. The page says so and does not pad the file.
- "Cut off" is judged from the end markers of the format. Damage in the middle of a PDF or Office file is not found.
- A PDF counts as locked if it is encrypted at all, even when it opens without a password.
- Shrinking a PDF only helps when its weight is in JPEG pictures, as in a scan or a photo of a document. Pages are not removed and fonts are not touched. Print colour settings attached to a picture are dropped when it is saved again. Always open the copy and read it before you send it.
- A workbook becomes a CSV of what is stored, not of what Excel shows. Text is copied exactly. Dates become `2025-01-31`, times `13:05:00`. Numbers lose currency signs, percent signs and thousands separators, so 12.5% is written `0.125`. A formula becomes its last calculated value. One sheet is converted at a time. Password-protected workbooks, `.xlsb` and `.xls` files from Excel 95 or earlier are not read.
- A CSV over 25 MB is checked but not changed. Over 200 MB the rows are not checked. Files are read into memory, so very large ones can be slow on a phone.
- A site can have rules it does not publish. A file that passes here can still be refused.
- The interface is in English only.

## Development

You need Node 22 or later, and Google Chrome for the tests.

```bash
npm ci          # installs the build and test tools
npm run build   # writes dist/uploadwhy.js and dist/uploadwhy-pdf.js
npm test        # every test
```

`npm test` runs twelve files, three at a time. To run one of them:

```bash
node --test test/core.test.mjs     # detection, rules and CSV, no browser
node --test test/images.test.mjs   # image fixes, in Chrome
node --test test/page.test.mjs     # the page, the docs, keyboard use and network traffic, in Chrome
node --test test/widget.test.mjs   # the widget, in Chrome
node --test test/xlsx.test.mjs     # Excel workbook to CSV, in Chrome
node --test test/pdf.test.mjs      # shrinking PDFs, in Chrome
node --test test/gaps.test.mjs     # odd files, slow fixes, form resets and read errors, in Chrome
node --test test/choices.test.mjs  # crop position and column matching, in Chrome
node --test test/heic.test.mjs     # HEIC photos, in Chrome
node --test test/xls.test.mjs      # older Excel workbooks, in Chrome
node --test test/batch.test.mjs    # several files at once, in Chrome
node --test test/look.test.mjs     # the bench, light and dark, contrast, titles and descriptions, in Chrome
```

There is no separate lint or type check step. The built script is committed, and the workflow in `.github/workflows/test.yml` fails if it does not match the source, so run `npm run build` before you commit.

The sample files are made by `npm run samples`. They contain no real photos or people. The HEIC sample is made with a tool that comes with macOS, so on other systems the copy in the repo is kept.

The light and dark switch uses CSS only and is not remembered, so the page still stores nothing. The pages follow the system setting until you use it.

The diagrams are drawn by `scripts/diagrams.mjs`, which writes the draw.io file and the SVG files together. Change the script and run `npm run diagrams`. A test fails if they no longer match. `npm run screenshots` takes the pictures of the page again, including the one shown when someone shares a link.

| Path | What is there |
| --- | --- |
| `src/sniff.js` | Works out the real type from the bytes |
| `src/rules.js` | Checks the rules and fills in defaults |
| `src/diagnose.js` | Compares the file with the rules |
| `src/csv.js` | Reads and writes CSV |
| `src/fix.js` | Makes the fixed copy |
| `src/xlsx.js` | Reads a sheet of an Excel workbook |
| `src/wording.js` | A site's own words for a problem |
| `src/xls.js` | Reads a sheet of an older Excel workbook |
| `src/heic.js` | Opens HEIC photos with the video decoder of the browser |
| `src/pdf.js` | Makes a PDF smaller. Built into its own script |
| `src/panel.js`, `src/panel-css.js` | The panel that shows the result |
| `src/index.js` | The widget and the public functions |
| `dist/uploadwhy.js` | The built script, made from `src/` |
| `dist/uploadwhy-pdf.js`, `dist/uploadwhy-pdf.LICENSES.txt` | The built PDF part, and the licences of the libraries inside it |
| `index.html`, `site.js`, `site.css` | The page |
| `theme.css` | Colours, type and spacing of the page, the demo and the docs, light and dark |
| `sitemap.xml`, `robots.txt` | For search engines |
| `widget.html`, `widget-demo.js` | The widget demo |
| `docs/` | The docs pages, plain HTML and CSS |
| `docs/diagrams/`, `docs/images/`, `docs/screenshots/` | The draw.io file, the diagrams made from it, and the pictures of the page |
| `samples/`, `scripts/` | The sample files and the scripts that make them, and the small local server |
| `test/` | The tests |

## Decisions made for the owner to confirm

These choices were made while adding workbook conversion and PDF shrinking. Each one took the careful option. Change them if you see it differently.

1. **PDF shrinking uses a library.** `dist/uploadwhy-pdf.js` contains pdf-lib 1.17.1 and the four small libraries it needs (pako, tslib, @pdf-lib/standard-fonts, @pdf-lib/upng). All are under the MIT, Zlib or 0BSD licence, and their licence texts are in `dist/uploadwhy-pdf.LICENSES.txt`. pdf-lib has had no release since 2021. It is used here only to read a PDF and write it again. Its code for putting new fonts into a PDF is left out of the build, because this tool never adds fonts. The main script still has no dependencies.
2. **PDF shrinking is off unless a site switches it on.** The main script still makes no network requests by default. With `pdfScript`, it loads that one script from the address the site gave, and sends no file data. The page in this repo switches it on.
3. **Pictures in a PDF never go below half their pixel size.** If that is not enough, the tool says so and does not make a copy that may be hard to read.
4. **A signed PDF is never shrunk**, because any change breaks the signature.
5. **A workbook can be converted only when the rules allow CSV.** Dates are written as year-month-day, numbers as stored and without their display format, formulas as their last value. Empty rows are left out and counted. A hidden sheet can be chosen but is never the default.
6. **The older `.xls` format is read by code in this repo**, for Excel 97 and later. It was tested with workbooks written by another program. Older files and files it cannot follow are refused, not guessed.

Not added, and why:

- **HEIC conversion where the device has no HEVC decoder.** The decoder that would be bundled, libheif, is LGPL. Whether that fits this MIT project is the owner's call.
- **Other languages.** The wording needs a native speaker to check it. A site can already replace the text about each problem, see [Your own words](#your-own-words), but not the buttons and headings of the panel.
- **Ready-made rules for well-known forms.** Each set of rules has to be confirmed against the official page of that form first.

## Contributing

Fixes, new checks and reports of files that are judged wrongly are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md).

## Licence

MIT. See [LICENSE](LICENSE).
