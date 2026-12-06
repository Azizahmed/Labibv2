"""Makes the Word, PowerPoint and Excel files that `labib-doc read` is tested on (test/fixtures/read/).

They are made by python-docx, python-pptx and openpyxl, not by Weavon, so reading them tests Weavon on files it did not
write. Run it once in a throwaway virtual environment (nothing is installed into the repository):

    uv venv builds/<date>/venv
    uv pip install --python builds/<date>/venv/bin/python python-docx==1.2.0 python-pptx==1.0.2 openpyxl==3.1.5
    builds/<date>/venv/bin/python -I labib/packages/doc-output/scripts/make-read-fixtures.py labib/packages/doc-output/test/fixtures/read

Every text written into a file is also written, in order, to <name>.expected.json beside it, so the test can check that
reading gives back the same Arabic, letter for letter. The files carry fixed metadata dates so that a rerun gives the
same text (the zip timestamps still differ; that is fine).
"""

import datetime
import io
import json
import os
import sys

from docx import Document
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Inches
from openpyxl import Workbook
from openpyxl.drawing.image import Image as XlImage
from PIL import Image
from pptx import Presentation
from pptx.util import Inches as PInches

OUT = sys.argv[1] if len(sys.argv) > 1 else '.'
os.makedirs(OUT, exist_ok=True)
FIXED = datetime.datetime(2026, 12, 6, 9, 0, 0)

# ---- text -----------------------------------------------------------------------------------------------------------

AR_TITLE = 'تقرير المبيعات للربع الثالث'
AR_INTRO = 'حققت الشركة نموًا في الإيرادات بنسبة ١٨٪ مقارنةً بالربع السابق، وبلغ إجمالي المبيعات ٤٫٢ مليون ريال.'
AR_DIACRITICS = 'قُلْ هُوَ اللَّهُ أَحَدٌ، والإدارة لا تألو جهدًا في خدمة العملاء.'
AR_BULLETS = ['رفع رضا العملاء إلى ٩٠٪', 'أتمتة إصدار الفواتير', 'افتتاح فرع جديد في الدمام']
AR_TABLE = [['المنطقة', 'المبيعات (ريال)', 'النمو'], ['الرياض', '1,250,000', '12%'], ['جدة', '980,500', '9%'], ['الدمام', '615,000', '21%']]
EN_TITLE = 'Quarterly Sales Report'
EN_INTRO = 'Revenue grew 18% over the previous quarter, reaching SAR 4.2 million in total sales.'
EN_BULLETS = ['Raise customer satisfaction to 90%', 'Automate invoicing', 'Open a new branch in Dammam']
EN_TABLE = [['Region', 'Sales (SAR)', 'Growth'], ['Riyadh', '1,250,000', '12%'], ['Jeddah', '980,500', '9%']]
MIXED_AR = 'نستخدم Microsoft 365 و Salesforce CRM في إدارة علاقات العملاء منذ عام 2024.'
MIXED_EN = 'The dashboard refreshes every morning at 7:00 and sends a summary by email.'


def png():
    """a small two-colour PNG, to see that reading says an image is there without dumping it"""
    buf = io.BytesIO()
    img = Image.new('RGB', (64, 32), (13, 110, 94))
    for x in range(32, 64):
        for y in range(32):
            img.putpixel((x, y), (240, 180, 41))
    img.save(buf, 'PNG')
    buf.seek(0)
    return buf


def save_expected(name, texts):
    with open(os.path.join(OUT, f'{name}.expected.json'), 'w', encoding='utf-8') as f:
        json.dump(texts, f, ensure_ascii=False, indent=1)
        f.write('\n')


# ---- Word -----------------------------------------------------------------------------------------------------------

def rtl(paragraph):
    """right to left, the way Word itself marks an Arabic paragraph"""
    ppr = paragraph._p.get_or_add_pPr()
    bidi = OxmlElement('w:bidi')
    ppr.insert(0, bidi)
    for run in paragraph.runs:
        rpr = run._r.get_or_add_rPr()
        rpr.append(OxmlElement('w:rtl'))
    return paragraph


def rtl_table(table):
    tblpr = table._tbl.tblPr
    tblpr.append(OxmlElement('w:bidiVisual'))


def docx_doc(name, parts):
    doc = Document()
    doc.core_properties.created = FIXED
    doc.core_properties.modified = FIXED
    texts = []
    for kind, value, direction in parts:
        if kind == 'h1' or kind == 'h2':
            p = doc.add_heading(value, level=1 if kind == 'h1' else 2)
            texts.append(value)
        elif kind == 'p':
            p = doc.add_paragraph(value)
            texts.append(value)
        elif kind == 'bullets':
            for b in value:
                p = doc.add_paragraph(b, style='List Bullet')
                if direction == 'rtl':
                    rtl(p)
                texts.append(b)
            continue
        elif kind == 'table':
            t = doc.add_table(rows=len(value), cols=len(value[0]))
            t.style = 'Table Grid'
            for r, row in enumerate(value):
                for c, cell in enumerate(row):
                    t.cell(r, c).text = cell
                    if direction == 'rtl':
                        rtl(t.cell(r, c).paragraphs[0])
                    texts.append(cell)
            if direction == 'rtl':
                rtl_table(t)
            continue
        elif kind == 'merged':
            # a merged header over two columns, and a cell with two paragraphs, as Word writes them
            t = doc.add_table(rows=3, cols=3)
            t.style = 'Table Grid'
            t.cell(0, 0).merge(t.cell(0, 1))
            t.cell(0, 0).text = value[0]
            t.cell(0, 2).text = value[1]
            t.cell(1, 0).text = value[2]
            t.cell(1, 1).text = value[3]
            t.cell(1, 2).text = value[4]
            t.cell(1, 2).add_paragraph(value[5])
            t.cell(2, 0).text = value[6]
            texts.extend(value)
            continue
        elif kind == 'image':
            doc.add_picture(png(), width=Inches(1.0))
            continue
        if direction == 'rtl':
            rtl(p)
    doc.save(os.path.join(OUT, f'{name}.docx'))
    save_expected(name, texts)


docx_doc('report-ar', [
    ('h1', AR_TITLE, 'rtl'),
    ('p', AR_INTRO, 'rtl'),
    ('h2', 'أبرز الأهداف', 'rtl'),
    ('bullets', AR_BULLETS, 'rtl'),
    ('h2', 'المبيعات حسب المنطقة', 'rtl'),
    ('table', AR_TABLE, 'rtl'),
    ('p', AR_DIACRITICS, 'rtl'),
    ('image', None, None),
    ('p', 'الشكل أعلاه شعار الشركة.', 'rtl'),
])
docx_doc('report-en', [
    ('h1', EN_TITLE, None),
    ('p', EN_INTRO, None),
    ('h2', 'Goals', None),
    ('bullets', EN_BULLETS, None),
    ('h2', 'Sales by region', None),
    ('table', EN_TABLE, None),
])
docx_doc('mixed', [
    ('h1', 'ملخص المشروع', 'rtl'),
    ('p', MIXED_AR, 'rtl'),
    ('p', MIXED_EN, None),
    ('table', [['البند', 'Item', 'المبلغ (SAR)'], ['التراخيص', 'Licences', '45,000'], ['الاستضافة', 'Hosting', '12,500']], 'rtl'),
    ('merged', ['الفترة', 'الملاحظات', 'الربع الأول', 'Q1', 'تم التسليم', 'بانتظار الاعتماد', 'الربع الثاني'], 'rtl'),
])


# ---- PowerPoint -----------------------------------------------------------------------------------------------------

def set_rtl(text_frame):
    for p in text_frame.paragraphs:
        ppr = p._p.get_or_add_pPr()
        ppr.set('rtl', '1')
        ppr.set('algn', 'r')


def pptx_deck(name, slides, direction):
    prs = Presentation()
    prs.core_properties.created = FIXED
    prs.core_properties.modified = FIXED
    texts = []
    for s in slides:
        if s[0] == 'title':
            slide = prs.slides.add_slide(prs.slide_layouts[0])
            slide.shapes.title.text = s[1]
            slide.placeholders[1].text = s[2]
            texts += [s[1], s[2]]
            if direction == 'rtl':
                set_rtl(slide.shapes.title.text_frame)
                set_rtl(slide.placeholders[1].text_frame)
        elif s[0] == 'bullets':
            slide = prs.slides.add_slide(prs.slide_layouts[1])
            slide.shapes.title.text = s[1]
            body = slide.placeholders[1].text_frame
            body.text = s[2][0]
            for b in s[2][1:]:
                body.add_paragraph().text = b
            texts += [s[1], *s[2]]
            if direction == 'rtl':
                set_rtl(slide.shapes.title.text_frame)
                set_rtl(body)
        elif s[0] == 'table':
            slide = prs.slides.add_slide(prs.slide_layouts[5])
            slide.shapes.title.text = s[1]
            rows = s[2]
            shape = slide.shapes.add_table(len(rows), len(rows[0]), PInches(0.5), PInches(1.8), PInches(9), PInches(0.4 * len(rows)))
            tbl = shape.table
            for r, row in enumerate(rows):
                for c, cell in enumerate(row):
                    tbl.cell(r, c).text = cell
            texts += [s[1], *[c for row in rows for c in row]]
            if direction == 'rtl':
                set_rtl(slide.shapes.title.text_frame)
                tbl._tbl.tblPr.set('rtl', '1')
        elif s[0] == 'blank':
            # no title placeholder at all: a text box, and speaker notes
            slide = prs.slides.add_slide(prs.slide_layouts[6])
            box = slide.shapes.add_textbox(PInches(1), PInches(1), PInches(8), PInches(1))
            box.text_frame.text = s[1]
            slide.notes_slide.notes_text_frame.text = s[2]
            texts += [s[1], s[2]]
        elif s[0] == 'image':
            slide = prs.slides.add_slide(prs.slide_layouts[5])
            slide.shapes.title.text = s[1]
            slide.shapes.add_picture(png(), PInches(4), PInches(3), width=PInches(2))
            texts.append(s[1])
            if direction == 'rtl':
                set_rtl(slide.shapes.title.text_frame)
    prs.save(os.path.join(OUT, f'{name}.pptx'))
    save_expected(name, texts)


pptx_deck('deck-ar', [
    ('title', AR_TITLE, 'إدارة المبيعات — ديسمبر ٢٠٢٦'),
    ('bullets', 'أبرز الأهداف', AR_BULLETS),
    ('table', 'المبيعات حسب المنطقة', AR_TABLE),
    ('image', 'شعار الشركة'),
    ('bullets', 'الخطوات التالية', ['مراجعة الأسعار مع الإدارة', 'لا تأجيل في تسليم التقارير']),
], 'rtl')
pptx_deck('deck-en', [
    ('title', EN_TITLE, 'Sales department, December 2026'),
    ('bullets', 'Goals', EN_BULLETS),
    ('table', 'Sales by region', EN_TABLE),
    ('blank', 'Thank you. Questions?', 'Remind them the figures are before VAT.'),
], None)


# ---- Excel ----------------------------------------------------------------------------------------------------------

def xlsx_book(name, sheets):
    wb = Workbook()
    wb.properties.created = FIXED
    wb.properties.modified = FIXED
    wb.remove(wb.active)
    texts = []
    for title, rows, direction, image in sheets:
        ws = wb.create_sheet(title)
        texts.append(title)
        if direction == 'rtl':
            ws.sheet_view.rightToLeft = True
        for row in rows:
            ws.append(row)
            texts += [str(v) for v in row if isinstance(v, str)]
        for col in ws.iter_cols(min_row=2):
            for cell in col:
                if isinstance(cell.value, (int, float)) and not isinstance(cell.value, bool):
                    cell.number_format = '#,##0.00 "SAR"' if cell.column == 2 else '#,##0'
        if image:
            ws.add_image(XlImage(png()), 'F2')
    wb.save(os.path.join(OUT, f'{name}.xlsx'))
    save_expected(name, texts)


xlsx_book('budget-ar', [
    ('الميزانية', [
        ['البند', 'المبلغ', 'الكمية', 'ملاحظات'],
        ['التراخيص', 45000.5, 12, 'تُجدَّد سنويًا'],
        ['الاستضافة', 12500, 1, 'لا تشمل النسخ الاحتياطي'],
        ['التدريب', 8000, 3, 'الإدارة المالية'],
    ], 'rtl', True),
    ('الإيرادات', [
        ['الشهر', 'الإيراد', 'العملاء'],
        ['يناير', 120000, 340],
        ['فبراير', 135500.75, 362],
    ], 'rtl', False),
])
xlsx_book('budget-en', [
    ('Budget', [
        ['Item', 'Amount', 'Qty', 'Notes'],
        ['Licences', 45000.5, 12, 'Renewed yearly'],
        ['Hosting', 12500, 1, 'No backups'],
    ], None, False),
    ('Revenue', [
        ['Month', 'Revenue', 'Customers'],
        ['January', 120000, 340],
    ], None, False),
])

print('\n'.join(sorted(os.listdir(OUT))))
