---
name: labib-sheet-design
description: "Labib's default for making or changing an Excel workbook (.xlsx): live formulas, clear formatting, a layout people can fill in and print, and Arabic sheets laid out right to left. Use it unless the user names another skill or style."
---

# Designing a spreadsheet

Use this for every workbook you make or change. If the user names another skill, a template or a layout, theirs wins. When you change a workbook they sent, its own conventions (fonts, colors, input cells, sheet names) override everything here.

## 1. Tools

- `openpyxl` to create and edit with formulas and formatting; `pandas` for bulk data in and out. Install into your home folder with pip only if an import fails.
- Reading a workbook takes two loads: the default gives formulas without values, `data_only=True` gives values without formulas. Never save a workbook you loaded with `data_only=True`: it replaces every formula with a fixed number.
- `.xlsm`: load with `keep_vba=True` or the macros are lost. Saving a workbook with text boxes, shapes or slicers drops them: check `xl/drawings/` first and tell the user.

## 2. Rules for every workbook

- **Formulas, not results.** Write `=SUM(B2:B9)`, not the total you computed, so the sheet updates when its inputs change.
- **Follow the user's spec literally:** their sheet names, their headers, their formula.
- **Every assumption in its own labeled cell**, referenced by the formulas that use it (`=B5*(1+$B$6)`, never `=B5*1.15`). Say where each fixed number came from, in a note or a cell beside it.
- **Every formula cell gets a number format** (date, percent, currency): nothing guesses it, so a date would show as `45337` and 30% as `0.3`. Percentages are stored as fractions (0.15 shows 15%).
- **Functions:** prefer `SUMIFS`, `INDEX`/`MATCH`, `IFERROR`, `SUMPRODUCT`. `openpyxl` writes formulas as they are, so `TEXTJOIN`, `CONCAT`, `IFS`, `SWITCH`, `MAXIFS` and `MINIFS` need the `_xlfn.` prefix (`=_xlfn.TEXTJOIN(...)`), or they show `#NAME?`. Avoid `XLOOKUP`, `FILTER`, `SORT`, `UNIQUE` and `SEQUENCE`: sort, filter and remove duplicates in Python before writing.
- **Quote sheet names with spaces** in references: `='Sales Q3'!B5`.
- **Merged cells:** write only the top-left one. Use merges sparingly: they break sorting and filtering.
- **No formula errors** in what you hand over. Check 2 or 3 formulas against values you compute yourself before filling a whole grid: a formula can run without errors and still point at the wrong row.
- If `soffice` is available you can open a copy to compute the values and read them back. If not, tell the user the values appear when Excel opens the file.

## 3. Layout and formatting

- One table per sheet, starting at A1 or under a short title. A header row in bold with a light fill, frozen (`ws.freeze_panes = "A2"`), with filters on (`ws.auto_filter.ref = ws.dimensions`), or make it an Excel table.
- Column widths that fit the content; wrap long text instead of very wide columns.
- One font for the workbook: the user's or their organization's, else `Arial`, which has Arabic and Latin letters. Excel's default Calibri has no Arabic letters.
- Numbers aligned to the end, the same decimals down a column, thousands separators, units in the header (`المبلغ (ر.س)`). Negative numbers in parentheses or red only when the user's field does that.
- Color with meaning, not decoration: a fill for input cells, a light band for totals, conditional formatting only where it helps someone spot something.
- A totals row in bold, with formulas.
- Charts: on every new chart set `chart.roundedCorners = False`, `overlay = False` on the legend and each title, and on charts with axes `x_axis.delete = False` and `y_axis.delete = False`, so Excel draws them properly. With a `DateAxis`, set `chart.y_axis.crossAx = 500`.
- Print: landscape for wide sheets, fit to one page wide, the header row repeated on every page.

## 4. Workbooks people fill in

- A short legend saying which cells to fill, in a distinct fill color, with data validation (lists, dates, number ranges) on them.
- One example row of realistic values showing the format. Don't add one to a workbook you were only asked to edit.
- Protect the formula cells when the user wants the sheet locked, and say so.

## 5. Financial models

Unless the user or the file does it differently: blue text for fixed inputs, black for formulas, green for links to another sheet; zero shown as `-`; years as text (`"2026"`); the same formula across every period, with no single edited cell in the middle of a row; denominators that can be zero guarded with `IFERROR`.

## 6. Arabic workbooks

- Set every sheet whose content is Arabic to read right to left: `ws.sheet_view.rightToLeft = True`. Column A is then on the right, as Arabic readers expect.
- Cells with Arabic text: `Alignment(horizontal="right", vertical="center", readingOrder=2, wrap_text=True)`. Leave numbers aligned to the end.
- Store numbers as numbers, never as text with Arabic-Indic digits (٠١٢٣), and show them with Latin digits.
- Dates as real dates (`yyyy-mm-dd` or `dd/mm/yyyy`), Gregorian unless the user wants Hijri. Never a column mixing both.
- Riyals: a format such as `#,##0.00 "ر.س"`, or the user's own. VAT in Saudi Arabia is 15%: keep the rate in its own cell.
- Arabic sheet names are fine: 31 characters at most, none of `[ ] : * ? / \`.
- IDs, iqama and phone numbers as text, so leading zeros stay and they never turn into scientific notation. Treat them as personal data.
- Write Arabic headers as a native writer would: everyday words, no tanween.

## 7. Before you hand it over

- Read the workbook back: every sheet, the headers, a few formulas and their references, the number formats, the direction of Arabic sheets.
- Say in a line or two what is in it: the sheets, what to fill in, and any value that appears only once Excel opens it.

---
Adapted for Labib from Anthropic's `xlsx` skill (Apache-2.0). See NOTICE.
