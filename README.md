# uploadwhy

Tells people why their file upload was rejected, and fixes it in the browser when that can be done safely.

**[Open the page](https://ragnar-lothbrok.github.io/uploadwhy/)** · **[Try the widget](https://ragnar-lothbrok.github.io/uploadwhy/widget.html)**

Many upload forms only say "invalid file". uploadwhy reads the bytes of the file, not just its name, and says what is wrong in plain words. Then it makes a corrected copy or explains what to do instead. Files stay in the browser. There is no server.

## What it finds and what it fixes

| Problem | What uploadwhy does |
| --- | --- |
| The name does not match the content, such as a PNG called `.jpg` | Renames the copy |
| Image type the site does not accept | Converts to JPG, PNG or WebP |
| HEIC photo sent as JPG | Converts it if the browser can open HEIC, otherwise explains how |
| Image over or under the size limit | Changes quality first, then pixel size if the rules allow |
| Wrong width or height | Resizes without stretching. You choose a white border or a crop if the shape differs |
| Photo that relies on a rotation note | Turns the picture itself |
| CSV in UTF-16, Windows-1252 or another encoding | Saves as UTF-8. The encoding can be changed if the guess is wrong |
| CSV with the wrong separator | Changes it, then compares every value with the original |
| CSV with uneven rows, missing columns or broken quotes | Explains and gives line numbers. Not changed |
| Excel workbook renamed to `.csv` | Explains how to export it. Not converted |
| PDF or Office file with a password | Explains. Never removes or guesses a password |
| Empty, cut-off or damaged file | Explains. Not repaired |
| PDF over the size limit | Explains. Not compressed |

It also warns about CSV values that a spreadsheet may change when the file is opened and saved: leading zeros, long numbers and dates that can be read two ways.

## Quick start

To check a file, open the page, say what the site asks for and choose the file.

To run it yourself you need Node 22 or later:

```bash
git clone https://github.com/ragnar-lothbrok/uploadwhy.git
cd uploadwhy
npm start
```

Then open http://127.0.0.1:4817/. There is nothing to install, because the built script is in the repo.

You can send people to the page with your rules filled in. Set the rules there and choose "Copy a link with these rules".

## Add it to an upload form

Copy [`dist/uploadwhy.js`](dist/uploadwhy.js) (about 42 KB, 17 KB gzipped, no dependencies) to your site:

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
| `uploadwhy:fixed` | The person chose to use the fixed copy | `file`, `original`, `changes`, `diagnosis` |

After `uploadwhy:fixed` the input also fires `input` and `change`, so existing code sees the new file. Your own `change` handler runs for the first file too, before it has been checked. If you upload as soon as a file is chosen, wait for `uploadwhy:checked` and look at `diagnosis.ok`.

| Option, third argument of `attach` | Default | Meaning |
| --- | --- | --- |
| `replace` | `true` | Put the fixed file into the input. With `false` you only get the event |
| `showWhenOk` | `false` | Show the panel for files that pass as well |

`Uploadwhy.inspect(file, rules)` and `Uploadwhy.fixFile(file, diagnosis)` do the same work without any interface.

The panel uses a shadow root, so your styles do not affect it. Set `--uploadwhy-accent`, `--uploadwhy-ink`, `--uploadwhy-bg`, `--uploadwhy-line`, `--uploadwhy-soft`, `--uploadwhy-tint`, `--uploadwhy-good`, `--uploadwhy-bad` or `--uploadwhy-on-accent` to match your colours. With a Content Security Policy, allow `blob:` in `img-src` for the previews.

Keep your server checks. This helps people send the right file. It does not protect your server.

## Rules

Every rule is optional.

| Rule | Example | Notes |
| --- | --- | --- |
| `types` | `["jpg", "pdf"]` | `jpg`, `png`, `webp`, `gif`, `bmp`, `tiff`, `heic`, `avif`, `svg`, `pdf`, `csv`, `txt`, `json`, `html`, `xlsx`, `xls`, `docx`, `doc`, `pptx`, `ppt`, `zip`, `mp4` |
| `minKB`, `maxKB` | `20`, `100` | 1 KB is 1024 bytes. Images are kept under 1000 bytes per KB where possible, because some sites count that way |
| `image.width`, `image.height` | `413`, `531` | Exact pixels |
| `image.minWidth`, `maxWidth`, `minHeight`, `maxHeight` | `200`, `600` | A range in pixels |
| `csv.columns` | `["name", "email"]` | Must match exactly. Order does not matter and extra columns are fine |
| `csv.delimiter` | `"comma"` | `comma`, `semicolon`, `tab` or `pipe`. Any separator is accepted if left out |
| `csv.encoding` | `"utf-8"` | `"utf-8"` (default), `"utf-8-bom"`, or `null` for any |

A mistake in the rules, such as an unknown name, throws an error that says what to change.

## Limits

- Encoding detection is a guess unless the file has a byte order mark or is valid UTF-8. Look at the preview before you use the copy.
- HEIC conversion depends on the browser. Safari can open HEIC. Chrome and Firefox usually cannot. No decoder is bundled: the common one, libheif, is LGPL and adds more than a megabyte.
- Saving an image again loses a little quality, except for PNG. It also drops hidden details such as date and location, and only the first frame of an animation is kept.
- A very narrow size range with a fixed pixel size, such as 95 to 100 KB at exactly 600 × 400, may not be reachable. The page says so and does not pad the file.
- "Cut off" is judged from the end markers of the format. Damage in the middle of a PDF or Office file is not found.
- A PDF counts as locked if it is encrypted at all, even when it opens without a password.
- The rows of a CSV over 25 MB are not checked. Files are read into memory, so very large ones can be slow on a phone.
- A site can have rules it does not publish. A file that passes here can still be refused.
- The interface is in English only.

## Development

```bash
npm ci
npm run build   # writes dist/uploadwhy.js
npm test        # needs Google Chrome installed
```

The sample files are made by `npm run samples`. They contain no real photos or people. The HEIC sample is made with a tool that comes with macOS, so on other systems the copy in the repo is kept.

| Path | What is there |
| --- | --- |
| `src/sniff.js` | Works out the real type from the bytes |
| `src/diagnose.js` | Compares the file with the rules |
| `src/csv.js` | Reads and writes CSV |
| `src/fix.js` | Makes the fixed copy |
| `src/panel.js`, `src/index.js` | The panel and the widget |

## Licence

MIT
