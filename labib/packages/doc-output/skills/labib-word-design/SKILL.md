---
name: labib-word-design
description: "Labib's default for making or changing a Word document (.docx): a report, letter, memo, proposal or contract with real styles, clean tables and page layout, and Arabic right to left done properly. Use it unless the user names another skill or style."
---

# Designing a Word document

Use this for every Word document you make or change. If the user names another skill, a template, a letterhead or an example, theirs wins. When they send their own document or template, keep its styles, fonts and layout and change only what they asked.

## 1. Pick the tool

- **A quotation, an invoice or a formal letter on a Labib cloud computer has a ready design:** write its contents as JSON and run `labib-doc <file.json> --to pdf` (or `docx`); `labib-doc --help` shows the fields. It lays the page out and works out the VAT and totals. Send it as it comes, and change only what the user asks for (`color`, `logo`, a field).
- **On a Labib cloud computer, for anything else start with `labib-doc`:** write Markdown and run `labib-doc <file.md> --to docx` (or `--to pdf`). It uses Labib's reference documents, lays Arabic out right to left and English left to right by itself, and handles mixed blocks. Most reports, letters, memos and summaries need nothing more.
- **When you need finer control** (a letterhead, a cover, columns, a precise table) or `labib-doc` isn't there: `python-docx` (pip) or the `docx` npm package. Both make real Word styles.
- **Changing a document the user sent:** edit it in place with `python-docx`, or unzip it and edit `word/document.xml` without reformatting it. Word splits text into many runs, so a phrase you see may be spread over several. Don't build the document again from scratch.

## 2. Structure

- Real styles, not formatting by hand: Title, Heading 1 to 3, Normal, List Bullet, List Number, Caption. A table of contents only works from real heading styles.
- Each heading level has its own size, spacing before and after, and "keep with next", so a heading never sits alone at the bottom of a page.
- Lists through Word's numbering, never a typed `•` or `1.`.
- A new paragraph for each line, never a line break typed inside one. A page break inside its own paragraph.
- Long documents: a cover or title block, a table of contents, page numbers in the footer, the date and version where the reader expects them.

## 3. Page and type

- A4 unless the user says otherwise (Saudi Arabia uses A4), margins about 2.5 cm.
- One or two font families. Body 11 to 12 pt, headings in clear steps above it.
- Labib's own documents use Noto Naskh Arabic for Arabic text and Noto Sans Arabic for headings. When the reader may not have them, use fonts that come with Office on Windows: `Sakkal Majalla`, `Arial` or `Dubai` for Arabic, `Calibri` or `Arial` for Latin.
- Line spacing about 1.15 for English and 1.5 for Arabic. Space between paragraphs, not empty paragraphs.
- Color only for headings, an accent and table headers. No decorative borders.

## 4. Tables

- A header row, repeated on every page for long tables; widths set for every column (in `docx`, the table's `columnWidths` and each cell's `width`, both in DXA, adding up to the table width); light shading on the header (`ShadingType.CLEAR`, never `SOLID`, which draws black).
- Numbers aligned to the end, units in the header, the same decimals per column.
- Never a table used as a horizontal line: use a paragraph border.

## 5. Arabic documents

Word only lays a paragraph out right to left when told to, and draws Arabic with the complex-script font and size. Set all of them:

- Paragraph: `w:bidi` in the paragraph properties, aligned right (or justified).
- Run: `w:rtl`, the language `w:lang w:bidi="ar-SA"`, the font in `w:rFonts w:cs="..."`, the size in `w:szCs`, bold in `w:bCs`.
- Table: `w:bidiVisual`, so its first column is on the right.
- Section: `w:bidi` too, so columns and page numbers follow.

With the `docx` npm package: `bidirectional: true` on the paragraph, `rightToLeft: true` on each Arabic run, `visuallyRightToLeft: true` on the table. With `python-docx`, add the elements yourself:

```python
from docx.oxml import OxmlElement
from docx.oxml.ns import qn

# Word wants these elements in a fixed order: each one goes in before the elements that must follow it
AFTER = {
    "w:bidi": ("w:adjustRightInd", "w:snapToGrid", "w:spacing", "w:ind", "w:contextualSpacing", "w:mirrorIndents",
               "w:suppressOverlap", "w:jc", "w:textDirection", "w:textAlignment", "w:textboxTightWrap",
               "w:outlineLvl", "w:divId", "w:cnfStyle", "w:rPr", "w:sectPr", "w:pPrChange"),
    "w:szCs": ("w:highlight", "w:u", "w:effect", "w:bdr", "w:shd", "w:fitText", "w:vertAlign", "w:rtl", "w:cs",
               "w:em", "w:lang", "w:eastAsianLayout", "w:specVanish", "w:oMath"),
    "w:rtl": ("w:cs", "w:em", "w:lang", "w:eastAsianLayout", "w:specVanish", "w:oMath"),
    "w:lang": ("w:eastAsianLayout", "w:specVanish", "w:oMath"),
}

def _put(parent, tag, **attrs):
    el = parent.find(qn(tag))
    if el is None:
        el = OxmlElement(tag)
        parent.insert_element_before(el, *AFTER[tag])
    for k, v in attrs.items():
        el.set(qn(k), v)

def arabic(paragraph, font="Sakkal Majalla", size_pt=13):
    _put(paragraph._p.get_or_add_pPr(), "w:bidi")
    for run in paragraph.runs:
        rPr = run._r.get_or_add_rPr()
        rPr.get_or_add_rFonts().set(qn("w:cs"), font)
        _put(rPr, "w:szCs", **{"w:val": str(size_pt * 2)})
        _put(rPr, "w:rtl")
        _put(rPr, "w:lang", **{"w:bidi": "ar-SA"})
```

- English words inside an Arabic paragraph stay in their own runs without `w:rtl`.
- Latin digits, the same date style throughout (Gregorian unless the user wants Hijri), amounts as `1,250 ر.س` or `SAR 1,250`, the same way everywhere.
- Write the Arabic as a native writer would: everyday words, no tanween.

## 6. Before you hand it over

- If `soffice` is available, turn it into a PDF (`soffice --headless --convert-to pdf file.docx`), then look at the pages (`pdftoppm -jpeg -r 80 file.pdf page`): direction, fonts, tables, headings alone at the bottom of a page, empty pages.
- If you can't render it, read it back (`labib-doc read file.docx` on a cloud computer, or `python-docx`) and check the structure and the text.
- Send the .docx with `send_file` when the user will edit it, and the PDF when they will share or print it.

---
Adapted for Labib from Anthropic's `docx` skill (Apache-2.0). See NOTICE.
