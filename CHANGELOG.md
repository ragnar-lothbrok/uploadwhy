# Changelog

## Unreleased

- Several files can be checked at once on the page, and downloaded together as a ZIP.
- A site can use its own words for a problem, with the `wording` option.
- Older Excel workbooks (.xls, Excel 97 to 2003) are converted to CSV.
- CSV files from 25 to 200 MB are checked row by row. They were skipped before.
- HEIC photos are converted in Chrome and Edge too, where the device can play HEVC video.
- A missing CSV column can be matched to a heading with another name.
- When a picture is trimmed, you choose which part to keep.
- New look: the file lies on a repair mat with a numbered tag for each fault, a ruler for its size, and the fixed copy beside it. Light and dark, with a switch.
- New event `uploadwhy:failed` for files the browser cannot read. Resetting a form removes the panel.
- PDF pictures in print colours or special inks are left alone.
- Very large photos are made smaller when the browser cannot save them at full size.

## 0.1.0

- The page, the widget and the docs. Checks for photos, PDFs and CSV files, Excel workbooks to CSV, and smaller scanned PDFs.
