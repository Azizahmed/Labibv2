# @labib/doc-output: `labib-doc`

`labib-doc <input.md> --to docx|pdf|pptx|html [--lang ar|en] [-o out]` runs on the cloud computer and turns Markdown into a
Word file, a PDF, a PowerPoint deck or a web page, in Arabic (right to left) or English. `labib-doc read <file> [-o out.md]`
goes the other way: it turns a Word, PowerPoint or Excel file the person sends into Markdown the agent can read. Cloud bots
learn about both from `DOC_OUTPUT_INSTRUCTION` (`src/instructions.ts`).

## Reading: `labib-doc read`

| Takes | `.docx`, `.pptx`, `.xlsx`, `.odt`, `.rtf`, `.epub`, `.html`/`.htm`, `.csv`, `.tsv` (by extension) |
|---|---|
| Gives | GitHub Markdown on standard output, or in the file `-o` names (`.md` is added when it has no extension) |
| Refuses | PDFs: Weavon gives their Arabic in reverse (visual) order (`builds/2026-12-06-weavon-spike/REPORT.md`). The message suggests `pdftotext -layout` only when `pdftotext` is on the PATH; the cloud computer's image has it (poppler-utils, for an agent's reference files, `labib/packages/knowledge`), so there it suggests it too. Also `.doc`, `.ppt`, `.xls` (asks for the newer format) and Markdown or text (already text) |
| Limits | 50 MB per file (`LABIB_DOC_READ_MAX_MB`), 60 s for Weavon (`LABIB_DOC_TIMEOUT_MS`), and 1 MB printed: a longer text must go to `-o` and be read in parts |

How: Weavon's own reader, `weavon --from=<format> --to=gfm-raw_html --wrap=none`, with `filters/labib-read.lua`. That path
was chosen over `weavon extract`: on the same fixtures both keep Arabic in logical order, but `extract` writes tables as
Pandoc's simple and multiline tables (columns told apart only by runs of spaces) and does not take a Lua filter, while
`gfm` writes pipe tables, with a `|` between every two cells. The filter:
- writes `## Slide N: <title>` before each slide (`## Slide N` for one without a title) and `## Sheet N: <name>` before
  each sheet, keeps speaker notes as a quote starting "Speaker notes:", and puts back a Word file's title, subtitle,
  author and date, which Weavon keeps as metadata;
- turns every picture into `*(image, not read: <alt text>)*`; no picture data is ever written. A workbook's pictures and
  any charts leave no trace in Weavon's output, so `read` counts them from the file's ZIP directory and ends with one line,
  `*(This workbook also has 2 pictures and 1 chart, not read.)*`;
- keeps every table a pipe table: a merged cell is spread over the cells it covered (its text in the first), the
  paragraphs of one cell are joined with ` / `, a caption becomes a bold line before the table;
- writes a whole number that Excel stores as `12.0` as `12`.

What it does not do: Excel's number formats are not applied (a cell shown as `45,000.50 SAR` reads `45000.5`), formulas
read as their last saved value. Bullets on a slide read as a Markdown list (since Weavon 0.3.0; 0.2.0 read them as plain
paragraphs). Text is never changed letter by letter: diacritics, lam-alef and mixed Arabic and English come back exactly as
stored.

## Web page: `--to html`

One `.html` file with nothing to fetch: Weavon's HTML through Labib's template (`templates/labib.html`), with
`--embed-resources` and `--offline`. The page has `lang`/`dir` from the document's language (`<html lang="ar" dir="rtl">`),
the direction filter wraps an English block of an Arabic document in `dir="ltr" lang="en"` (and the other way round), and
`filters/labib-html.lua` leaves out a picture on the web or a missing one with a note (a local one is embedded as `data:`),
puts each table in a box that scrolls sideways on a phone, and names the page after its first heading. The CSS uses the
brand colours of `@labib/brand`, Noto Sans with Noto Naskh Arabic (Noto Sans Arabic for headings; `local()` fonts only),
logical properties only (`text-align: start`, `margin-inline-*`; a table column's `left`/`right` becomes `start`/`end`),
fits a 390 px phone, and has print rules. `test/template.test.ts` holds it to these.

| Piece | What it does |
|---|---|
| Weavon (pinned in `labib/images/computer/Dockerfile`) | Markdown into DOCX (with `reference/labib-{ar,en}.docx`) or PPTX. Used as released, never patched |
| `filters/labib-direction.lua` | A Pandoc Lua filter that Weavon runs. In an Arabic document it lays an English block (paragraph, heading, list, table, quote, code) out left to right, and in an English document it lays an Arabic block out right to left. A block switches only when its first letter and most of its letters are in the other script, so a mixed line keeps the document's direction. A direction the author set is never changed. For a deck it marks paragraphs with U+200E or U+200F instead of wrapping them in a Div, because a heading inside a Div stops starting a slide |
| `src/ooxml.mjs` | Edits the finished OOXML where a filter cannot reach. In Word it sets table direction (`w:bidiVisual`) and left-to-right paragraphs in an Arabic document. In a deck it sets `rtl` and `algn` on each paragraph and reverses an Arabic table's columns, because LibreOffice ignores `<a:tblPr rtl="1">`. Each edit is narrow and idempotent |
| `src/cli.mjs` | The command. It runs Weavon with the filter and post-processes the result. For a PDF it then runs LibreOffice Writer, headless, with a throwaway profile |
| `src/reference.ts` | Generates the reference documents (`pnpm --filter @labib/doc-output references`) |
| `filters/labib-read.lua`, `filters/labib-html.lua`, `templates/labib.html` | Reading and the web page (above) |

The add-on reaches Weavon only through two interfaces: Pandoc's filter API and standard OOXML. That means a Weavon update
needs no merge. Run the guard below.

## Tests

- `pnpm --filter @labib/doc-output test` runs everything. The unit tests (`cli`, `ooxml`, `zip`, `reference`) need nothing
  outside the package. `ooxml.test.ts` runs on real Weavon 0.3.1 output saved in `test/fixtures/weavon-0.3.1/`.
- `test/golden.test.ts` is the version guard. It runs `labib-doc` with the real pinned Weavon on `test/golden/*.md` (an
  Arabic report, an English report, a mixed document and an Arabic deck) and checks the XML that decides what a reader
  sees: `w:bidi`, `w:bidiVisual`, `rtl`, the English section's left-to-right paragraphs, the slide count, and the table
  column order. It also checks the filter block by block, using `weavon --to json`. It makes the three reports as web
  pages (`lang`/`dir`, the wrapped blocks, nothing fetched, a picture embedded), and reads every file in
  `test/fixtures/read/`: each text the generator wrote must come back letter for letter and in order, with the rows and
  columns of each table, one heading per slide and per sheet.
- `test/fixtures/read/` holds Word, PowerPoint and Excel files in Arabic, English and both, made by python-docx 1.2.0,
  python-pptx 1.0.2 and openpyxl 3.1.5 (not by Weavon), with `<name>.expected.json` listing the text written into each.
  `scripts/make-read-fixtures.py` makes them; its header says how to run it in a throwaway virtual environment.
  - It finds the binary through `LABIB_WEAVON=/path/to/weavon`, or in the cache `builds/.cache/weavon-v<version>-<triple>/`.
    If neither has it, the test downloads the release named in the Dockerfile and checks it against the Dockerfile's
    SHA-256.
  - With no network, or on a machine other than Linux x86_64 or arm64, it is skipped and prints why. It never fails for
    want of a network. A hash that does not match fails the test.
  - `LABIB_WEAVON_DOWNLOAD=0` turns the download off. `LABIB_GOLDEN_OUT=<dir>` keeps the files the test makes.

## Updating Weavon

1. In `labib/images/computer/Dockerfile`, change `WEAVON_VERSION`, `WEAVON_SHA256_AMD64` and `WEAVON_SHA256_ARM64`. Take
   the hashes from the release's `SHA256SUMS.txt`.
2. Run the guard: `LABIB_GOLDEN_OUT=builds/<date>-weavon-<version> pnpm --filter @labib/doc-output test:golden`.
   - The test downloads the new release into `builds/.cache/` and checks its hash.
   - If it fails, the new Weavon writes something the add-on does not expect. Fix the add-on (the filter or
     `src/ooxml.mjs`), not Weavon.
   - Refresh the saved Weavon output with `pnpm --filter @labib/doc-output fixtures` (it writes
     `test/fixtures/weavon-<version>/`), point `ooxml.test.ts` at the new folder, delete the old one, and rerun `test`.
3. Look at the screenshots. Render the kept files with LibreOffice, Writer for the DOCX and Impress for the PPTX. The image
   has only Writer, so use a throwaway container that adds `libreoffice-impress-nogui`:

   ```sh
   out=builds/<date>-weavon-<version>
   docker run --rm --network none -v "$PWD/$out:/w" <image with LibreOffice Writer and Impress> \
     soffice -env:UserInstallation=file:///tmp/p --headless --convert-to pdf --outdir /w/pdf /w/*.docx /w/*.pptx
   for f in "$out"/pdf/*.pdf; do pdftoppm -r 60 -png "$f" "${f%.pdf}"; done
   ```

   Open the kept `.html` pages in Chrome at desktop width and at 390 px too. Check the following:
   - `report-ar`: its English section is left-aligned, with the full stop on the right.
   - `report-en`: its Arabic section and table are right-aligned, with the first column on the right.
   - `deck-ar`: bullets are on the right, the table's first column is on the right, and the English slide is
     left-aligned.
4. Update `THIRD_PARTY_NOTICES.md` (the version) and rebuild the computer image.
