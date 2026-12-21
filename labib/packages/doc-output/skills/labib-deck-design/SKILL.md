---
name: labib-deck-design
description: "Labib's default for making or redesigning a PowerPoint deck (.pptx): editable slides with native charts and tables, a layout that changes with the story, and Arabic right to left done properly. Use it unless the user names another skill or style."
---

# Designing a deck

Use this for every presentation you make or redesign. If the user names another skill, a template, a brand or an example deck, theirs wins: follow it, and use this skill for what they left open. When they send their own template, build on it and keep its masters, fonts and colors.

## 1. Pick the tool

- **A quick deck of text and small tables**, on a Labib cloud computer: write Markdown and run `labib-doc <file.md> --to pptx` (each `# heading` starts a slide). It handles direction for you.
- **A designed deck** (charts, pictures, a layout per slide, a brand): write a Python script with `python-pptx` (`pip install python-pptx` into your home folder if it is missing). Keep the script next to the deck, so a change is an edit and a rebuild, not a redo.
- Make real, editable PowerPoint objects: text in text boxes, tables as tables, charts as native charts (`slide.shapes.add_chart`) with their data inside. Never a slide that is one big picture of text.

## 2. Plan the story first

- One message per slide, written as the slide's title in a full short sentence ("Sales grew 18% in Q3", not "Sales").
- Keep every fact, number, name and quote from the sources exactly as given. Never invent data. Mark example figures as examples.
- Decide how the deck will be used, because it sets the text size (16:9 slide, 13.33 × 7.5 in):
  - **To be read** without a speaker: body 12 to 14 pt, full sentences.
  - **Balanced** (the default): body about 15 to 16 pt, a claim with short evidence.
  - **To be presented**: body 18 pt or more, few words, the detail goes in the speaker notes.
  - Titles about 2 times the body size, the cover 3 to 5 times, captions and footers smaller but still readable.
- Prose for reasoning; bullets only for items that are really parallel or in order.

## 3. Composition

- Don't repeat one layout down the deck. Let the layout follow the story: a wide opening, an asymmetric split, a full-width chart, a comparison side by side, a quiet slide with one sentence, a section divider, a closing.
- Use the slide itself as the frame: alignment, open space and thin rules (0.5 to 1 pt) instead of gray boxes around everything. Use filled cards only for a real comparison or a small set of metrics.
- Keep text on a clean background. Put text over a photo only on the cover, section dividers or the close, with a translucent band behind the text.
- Titles are part of each slide's design, not a fixed header pasted on every page. Use a footer or page number only when it helps someone find their way.
- One icon style for the whole deck. No emoji as icons.

## 4. Color and type

- One palette for the deck: about 60% background, 30% secondary, 10% accent. Body text at least 4.5:1 against what is behind it. Never rely on color alone to tell things apart.
- At most two font families, and fonts the presenting computer has, because a missing font is replaced. Ask, or use fonts that come with Microsoft Office on Windows.
  - Arabic: `Sakkal Majalla`, `Dubai` or `Arial` (Arial has Arabic letters on Windows). Use Noto Naskh Arabic or Noto Sans Arabic, Labib's own document fonts, only when you know they are installed.
  - Latin: `Calibri`, `Segoe UI`, `Arial`, `Georgia` or `Cambria`.
- Don't shrink text to make it fit. Shorten it, split the slide, or change the layout.

## 5. Charts and tables

- A native chart for every number series, with axis titles and direct labels where they help. No 3D. A pie only for a few parts of one whole.
- Tables: a header row, numbers aligned to the end, units in the header, the same decimals per column. Keep them short: 6 to 8 rows on a slide; more goes to an appendix or a spreadsheet.

## 6. Arabic decks

PowerPoint draws Arabic with the complex-script font (`<a:cs>`), not the Latin one, and only lays a paragraph out right to left when told to. In `python-pptx`, for every Arabic paragraph and run:

```python
from pptx.oxml.ns import qn
from pptx.oxml.xmlchemy import OxmlElement

def arabic(paragraph, font="Sakkal Majalla"):
    pPr = paragraph._p.get_or_add_pPr()
    pPr.set("rtl", "1")
    pPr.set("algn", "r")
    for run in paragraph.runs:
        rPr = run._r.get_or_add_rPr()
        rPr.set("lang", "ar-SA")
        cs = rPr.find(qn("a:cs"))
        if cs is None:
            cs = OxmlElement("a:cs")
            # PowerPoint wants a fixed order: the font goes in before a link or the run's own settings
            rPr.insert_element_before(cs, "a:sym", "a:hlinkClick", "a:hlinkMouseOver", "a:rtl", "a:extLst")
        cs.set("typeface", font)
```

- Set the font size on the run as usual (`run.font.size`); it applies to Arabic too.
- Mirror the composition: the title and the reading start on the right, a logo on the top right, timelines and process steps running right to left, the first column of a comparison on the right.
- Tables: put the first column on the right (fill the cells in that order) and align Arabic cells to the right.
- Bar and column charts: reverse the category axis (`chart.category_axis.reverse_order = True`) so the first category sits on the right.
- Latin digits, in the same style everywhere. A line of mixed text should start and end with Arabic words so it reads the same in PowerPoint and in a preview.
- Write the Arabic as a native writer would: everyday words, no tanween.

## 7. Speaker notes

When the deck is for presenting, write notes for each slide (`slide.notes_slide.notes_text_frame.text`): what to say, the detail behind the numbers, the source.

## 8. Before you hand it over

- If `soffice` is available, turn the deck into a PDF (`soffice --headless --convert-to pdf deck.pptx`) and look at the pages: text cut off or overflowing, overlaps, wrong direction, low contrast, repeated layouts.
- If you can't render it, open it again with `python-pptx` and check every text box against its size and every slide against the plan.
- Send the .pptx with `send_file`. Say in a line how the deck is built (slides, charts, notes) and that it is fully editable.

---
Adapted for Labib from `ppt-master` by Hugo He (MIT) and Anthropic's `pptx` skill (Apache-2.0). See NOTICE.
