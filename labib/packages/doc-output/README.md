# @labib/doc-output: `labib-doc`

`labib-doc <input.md> --to docx|pdf|pptx [--lang ar|en] [-o out]` runs on the cloud computer and turns Markdown into a Word
file, a PDF or a PowerPoint deck, in Arabic (right to left) or English. Cloud bots learn about it from
`DOC_OUTPUT_INSTRUCTION` (`src/instructions.ts`).

| Piece | What it does |
|---|---|
| Weavon (pinned in `labib/images/computer/Dockerfile`) | Markdown into DOCX (with `reference/labib-{ar,en}.docx`) or PPTX. Used as released, never patched |
| `filters/labib-direction.lua` | A Pandoc Lua filter that Weavon runs. In an Arabic document it lays an English block (paragraph, heading, list, table, quote, code) out left to right, and in an English document it lays an Arabic block out right to left. A block switches only when its first letter and most of its letters are in the other script, so a mixed line keeps the document's direction. A direction the author set is never changed. For a deck it marks paragraphs with U+200E or U+200F instead of wrapping them in a Div, because a heading inside a Div stops starting a slide |
| `src/ooxml.mjs` | Edits the finished OOXML where a filter cannot reach. In Word it sets table direction (`w:bidiVisual`) and left-to-right paragraphs in an Arabic document. In a deck it sets `rtl` and `algn` on each paragraph and reverses an Arabic table's columns, because LibreOffice ignores `<a:tblPr rtl="1">`. Each edit is narrow and idempotent |
| `src/cli.mjs` | The command. It runs Weavon with the filter and post-processes the result. For a PDF it then runs LibreOffice Writer, headless, with a throwaway profile |
| `src/reference.ts` | Generates the reference documents (`pnpm --filter @labib/doc-output references`) |

The add-on reaches Weavon only through two interfaces: Pandoc's filter API and standard OOXML. That means a Weavon update
needs no merge. Run the guard below.

## Tests

- `pnpm --filter @labib/doc-output test` runs everything. The unit tests (`cli`, `ooxml`, `zip`, `reference`) need nothing
  outside the package. `ooxml.test.ts` runs on real Weavon 0.2.0 output saved in `test/fixtures/weavon-0.2.0/`.
- `test/golden.test.ts` is the version guard. It runs `labib-doc` with the real pinned Weavon on `test/golden/*.md` (an
  Arabic report, an English report, a mixed document and an Arabic deck) and checks the XML that decides what a reader
  sees: `w:bidi`, `w:bidiVisual`, `rtl`, the English section's left-to-right paragraphs, the slide count, and the table
  column order. It also checks the filter block by block, using `weavon --to json`.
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

   Check the following:
   - `report-ar`: its English section is left-aligned, with the full stop on the right.
   - `report-en`: its Arabic section and table are right-aligned, with the first column on the right.
   - `deck-ar`: bullets are on the right, the table's first column is on the right, and the English slide is
     left-aligned.
4. Update `THIRD_PARTY_NOTICES.md` (the version) and rebuild the computer image.
