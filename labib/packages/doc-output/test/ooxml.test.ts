/**
 * The post-processor on its own, on small hand-made XML and on real Weavon 0.3.1 output saved in
 * test/fixtures/weavon-0.3.1/ (made from test/golden/*.md with the direction filter, before post-processing), so these
 * run without the binary. The golden test runs the same against the live binary.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { fixDirections, fixDocument, fixSlide, fixTables, isSlidePart, LRM, RLM, rightToLeftTable, slideParagraphDir } from '../src/ooxml.mjs';

const fixture = (name: string) => readFileSync(join(__dirname, 'fixtures', 'weavon-0.3.1', name), 'utf8');
const pPrs = (xml: string) => [...xml.matchAll(/<a:p>([\s\S]*?)<\/a:p>/g)].map(m => ({
  pPr: /<a:pPr\b[^>]*>/.exec(m[1]!)?.[0] ?? '', text: [...m[1]!.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map(t => t[1]).join(''),
}));

describe('fixTables', () => {
  const cell = (pPr: string) => `<w:tc><w:p><w:pPr>${pPr}</w:pPr></w:p></w:tc>`;
  const table = (...cells: string[]) => `<w:tbl><w:tblPr><w:tblStyle w:val="Table" /><w:tblW w:type="auto" w:w="0" /></w:tblPr><w:tr>${cells.join('')}</w:tr></w:tbl>`;
  const rtl = '<w:pStyle w:val="Compact" /><w:bidi />';
  const ltr = '<w:pStyle w:val="Compact" /><w:bidi w:val="0"/>';

  it('gives a table of right-to-left paragraphs right-to-left columns, in schema order', () => {
    expect(fixTables(table(cell(rtl), cell(rtl)))).toContain('<w:tblStyle w:val="Table" /><w:bidiVisual/><w:tblW');
  });

  it('keeps a table of left-to-right paragraphs left to right', () => {
    expect(fixTables(table(cell(ltr), cell(ltr)))).toContain('<w:tblStyle w:val="Table" /><w:bidiVisual w:val="0"/><w:tblW');
  });

  it('leaves a mixed table, a table whose paragraphs inherit, and one that already says', () => {
    for (const t of [table(cell(rtl), cell(ltr)), table(cell('<w:pStyle w:val="Compact" />')),
      '<w:tbl><w:tblPr><w:bidiVisual/></w:tblPr><w:tr>' + cell(ltr) + '</w:tr></w:tbl>']) {
      expect(fixTables(t)).toBe(t);
    }
  });

  it('is idempotent', () => {
    const once = fixTables(table(cell(rtl), cell(rtl)));
    expect(fixTables(once)).toBe(once);
  });
});

describe('fixDirections', () => {
  it('is idempotent, code blocks included', () => {
    const xml = '<w:p><w:pPr><w:pStyle w:val="SourceCode" /><w:bidi /></w:pPr></w:p><w:p><w:pPr><w:pStyle w:val="BodyText" /></w:pPr></w:p>';
    const once = fixDirections(xml);
    expect(once).toBe('<w:p><w:pPr><w:pStyle w:val="SourceCode" /><w:bidi w:val="0"/></w:pPr></w:p><w:p><w:pPr><w:pStyle w:val="BodyText" /><w:bidi w:val="0"/></w:pPr></w:p>');
    expect(fixDirections(once)).toBe(once);
  });
});

describe('fixDirections (hand-made XML)', () => {
  it('leaves right-to-left paragraphs and the title block alone', () => {
    const xml = '<w:p><w:pPr><w:pStyle w:val="Title" /></w:pPr><w:r/></w:p>'
      + '<w:p><w:pPr><w:pStyle w:val="Author" /></w:pPr></w:p>'
      + '<w:p><w:pPr><w:pStyle w:val="BodyText" /><w:bidi /></w:pPr></w:p>';
    expect(fixDirections(xml)).toBe(xml);
  });

  it('marks paragraphs Weavon left unmarked as left to right, in schema order', () => {
    expect(fixDirections('<w:p><w:pPr><w:pStyle w:val="FirstParagraph" /></w:pPr></w:p>'))
      .toBe('<w:p><w:pPr><w:pStyle w:val="FirstParagraph" /><w:bidi w:val="0"/></w:pPr></w:p>');
    expect(fixDirections('<w:p><w:pPr><w:pStyle w:val="Compact" /><w:numPr><w:ilvl w:val="0" /><w:numId w:val="3" /></w:numPr><w:jc w:val="right" /></w:pPr></w:p>'))
      .toBe('<w:p><w:pPr><w:pStyle w:val="Compact" /><w:numPr><w:ilvl w:val="0" /><w:numId w:val="3" /></w:numPr><w:bidi w:val="0"/><w:jc w:val="right" /></w:pPr></w:p>');
    expect(fixDirections('<w:p><w:pPr><w:pStyle w:val="Heading2" /><w:spacing w:after="0" /></w:pPr></w:p>'))
      .toBe('<w:p><w:pPr><w:pStyle w:val="Heading2" /><w:bidi w:val="0"/><w:spacing w:after="0" /></w:pPr></w:p>');
  });

  it('gives a paragraph without properties a left-to-right direction', () => {
    expect(fixDirections('<w:p w:rsidR="1"><w:r><w:t>x</w:t></w:r></w:p>')).toBe('<w:p w:rsidR="1"><w:pPr><w:bidi w:val="0"/></w:pPr><w:r><w:t>x</w:t></w:r></w:p>');
    expect(fixDirections('<w:p/>')).toBe('<w:p/>');
  });

  it('keeps code blocks left to right', () => {
    expect(fixDirections('<w:p><w:pPr><w:pStyle w:val="SourceCode" /><w:bidi /></w:pPr></w:p>'))
      .toBe('<w:p><w:pPr><w:pStyle w:val="SourceCode" /><w:bidi w:val="0"/></w:pPr></w:p>');
  });

  it('does not touch other elements that start with w:p', () => {
    const xml = '<w:pict/><w:pgSz w:w="1"/>';
    expect(fixDirections(xml)).toBe(xml);
  });
});

describe('fixDocument on real Weavon output', () => {
  it('Arabic report: the English section and its table left to right, the Arabic table right to left', () => {
    const out = fixDocument(fixture('report-ar-document.xml'), 'ar');
    const tables = [...out.matchAll(/<w:tblPr>([\s\S]*?)<\/w:tblPr>/g)].map(m => m[1]);
    expect(tables).toHaveLength(2);
    // since 0.3 Weavon marks the Arabic table right to left itself (<w:bidiVisual />); the English one is the add-on's
    expect(tables[0]).toMatch(/<w:bidiVisual\s*\/>/);
    expect(tables[1]).toContain('<w:bidiVisual w:val="0"/>');
    expect(out).toMatch(/<w:pStyle w:val="Heading2" \/><w:bidi w:val="0"\/><\/w:pPr>(?:<w:bookmarkStart[^>]*>)?<w:r><w:rPr><w:lang w:val="en" \/><\/w:rPr><w:t[^>]*>English Section/);
    expect(fixDocument(out, 'ar')).toBe(out);
  });

  it('English report: the Arabic table right to left (Weavon 0.3 writes it), nothing else changes', () => {
    const xml = fixture('report-en-document.xml');
    const out = fixDocument(xml, 'en');
    const tables = [...out.matchAll(/<w:tblPr>([\s\S]*?)<\/w:tblPr>/g)].map(m => m[1]);
    expect(tables[0]).toMatch(/<w:bidiVisual\s*\/>/);
    expect(tables[1]).not.toContain('bidiVisual');
    expect(out).toBe(xml);
    expect(fixDocument(out, 'en')).toBe(out);
  });
});

describe('slideParagraphDir', () => {
  it('reads the filter\'s mark, ignoring leading spaces', () => {
    expect(slideParagraphDir(`<a:p><a:r><a:t>${RLM}نص</a:t></a:r></a:p>`)).toBe('rtl');
    expect(slideParagraphDir(`<a:p><a:r><a:t> ${LRM}Text</a:t></a:r></a:p>`)).toBe('ltr');
    expect(slideParagraphDir('<a:p><a:r><a:t>نص بلا علامة</a:t></a:r></a:p>')).toBeUndefined();
    expect(slideParagraphDir('<a:p><a:pPr/></a:p>')).toBeUndefined();
  });

  it('takes code (a monospace font in every run with text) as left to right', () => {
    expect(slideParagraphDir('<a:p><a:r><a:rPr><a:latin typeface="Courier" /></a:rPr><a:t>npm i</a:t></a:r><a:br/><a:r><a:rPr><a:latin typeface="Consolas"/></a:rPr><a:t>x</a:t></a:r></a:p>')).toBe('ltr');
    expect(slideParagraphDir('<a:p><a:r><a:t>الأمر </a:t></a:r><a:r><a:rPr><a:latin typeface="Courier" /></a:rPr><a:t>deploy</a:t></a:r></a:p>')).toBeUndefined();
  });
});

describe('fixSlide', () => {
  it('lays an Arabic deck\'s paragraphs out right to left, keeping an alignment Weavon set', () => {
    const out = fixSlide('<a:p><a:pPr lvl="0" /><a:r><a:t>بند</a:t></a:r></a:p><a:p><a:r><a:t>بلا خصائص</a:t></a:r></a:p><a:p><a:pPr algn="ctr"><a:buNone /></a:pPr><a:r><a:t>عنوان</a:t></a:r></a:p>', 'ar');
    expect(out).toBe('<a:p><a:pPr lvl="0" rtl="1" algn="r"/><a:r><a:t>بند</a:t></a:r></a:p><a:p><a:pPr rtl="1" algn="r"/><a:r><a:t>بلا خصائص</a:t></a:r></a:p><a:p><a:pPr algn="ctr" rtl="1"><a:buNone /></a:pPr><a:r><a:t>عنوان</a:t></a:r></a:p>');
  });

  it('leaves an English deck as Weavon wrote it, except the paragraphs marked right to left', () => {
    const plain = '<a:p><a:pPr lvl="0" /><a:r><a:t>Item</a:t></a:r></a:p>';
    expect(fixSlide(plain, 'en')).toBe(plain);
    expect(fixSlide(`<a:p><a:pPr lvl="0" /><a:r><a:t>${RLM}بند</a:t></a:r></a:p>`, 'en')).toContain('<a:pPr lvl="0" rtl="1" algn="r"/>');
  });

  it('does not take <a:pPr> or <a:prstGeom> for a paragraph', () => {
    const xml = '<a:prstGeom prst="rect"/><a:p><a:pPr lvl="0"/><a:r><a:t>نص</a:t></a:r></a:p>';
    expect(fixSlide(xml, 'ar')).toBe('<a:prstGeom prst="rect"/><a:p><a:pPr lvl="0" rtl="1" algn="r"/><a:r><a:t>نص</a:t></a:r></a:p>');
  });

  it('real Weavon slide with bullets: every paragraph right to left and right aligned', () => {
    const out = fixSlide(fixture('deck-ar-slide2.xml'), 'ar');
    const ps = pPrs(out);
    expect(ps.length).toBe(4);
    for (const p of ps) {
      expect(p.pPr, p.text).toMatch(/\srtl="1"/);
      expect(p.pPr, p.text).toMatch(/\salgn="r"/);
    }
  });

  it('real Weavon slide with a table: columns reversed, marked settled, cells right to left, numbers keep their alignment', () => {
    const xml = fixture('deck-ar-slide3.xml');
    const out = fixSlide(xml, 'ar');
    const tbl = /<a:tbl>[\s\S]*?<\/a:tbl>/.exec(out)![0];
    expect(tbl).toContain('<a:tblPr firstRow="1" bandRow="1" rtl="0"/>');
    const rows = [...tbl.matchAll(/<a:tr\b[^>]*>([\s\S]*?)<\/a:tr>/g)].map(r => [...r[1]!.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map(t => t[1]));
    expect(rows).toEqual([['المبلغ (SAR)', 'البند'], ['2,400,000', 'البنية التحتية السحابية'], ['٣٥٠٬٠٠٠', 'التدريب'], ['900,000', 'الأمن السيبراني']]);
    for (const p of pPrs(tbl)) expect(p.pPr, p.text).toMatch(/\srtl="1"/);
    expect(pPrs(tbl).find(p => p.text === '2,400,000')!.pPr).toMatch(/\salgn="r"/);
    // the same cells, only reordered and given their direction
    const cells = (s: string) => (s.match(/<a:tc>[\s\S]*?<\/a:tc>/g) ?? []).map(c => c.replace(/ rtl="1"| algn="r"| (?=\/>)/g, '')).sort();
    expect(cells(out)).toEqual(cells(xml));
    expect(fixSlide(out, 'ar')).toBe(out);
  });

  it('real Weavon slides with code and with an English section: left to right', () => {
    for (const p of pPrs(fixSlide(fixture('deck-ar-slide4.xml'), 'ar'))) {
      expect(p.pPr, p.text).toMatch(p.text.includes('deploy') ? /\srtl="0" algn="l"/ : /\srtl="1" algn="r"/);
    }
    for (const p of pPrs(fixSlide(fixture('deck-ar-slide5.xml'), 'ar'))) expect(p.pPr, p.text).toMatch(/\srtl="0" algn="l"/);
  });

  it('a table whose cells are all marked left to right stays left to right in an Arabic deck', () => {
    const tbl = `<a:tbl><a:tblPr firstRow="1"/><a:tblGrid><a:gridCol w="1"/><a:gridCol w="2"/></a:tblGrid><a:tr h="1"><a:tc><a:txBody><a:p><a:r><a:t>${LRM}first</a:t></a:r></a:p></a:txBody></a:tc><a:tc><a:txBody><a:p><a:r><a:t>${LRM}second</a:t></a:r></a:p></a:txBody></a:tc></a:tr></a:tbl>`;
    const out = fixSlide(tbl, 'ar');
    expect(out).toContain('<a:tblPr firstRow="1"/>');
    expect(out.indexOf('first')).toBeLessThan(out.indexOf('second'));
    for (const p of pPrs(out)) expect(p.pPr).toContain('rtl="0"');
  });
});

describe('rightToLeftTable', () => {
  const row = (...cells: string[]) => `<a:tr h="1">${cells.map(c => `<a:tc><a:txBody><a:p><a:r><a:t>${c}</a:t></a:r></a:p></a:txBody><a:tcPr/></a:tc>`).join('')}</a:tr>`;

  it('reverses the grid and the cells, and swaps first- and last-column styling', () => {
    const tbl = `<a:tbl><a:tblPr firstCol="1"/><a:tblGrid><a:gridCol w="1"/><a:gridCol w="2"/><a:gridCol w="3"/></a:tblGrid>${row('a', 'b', 'c')}</a:tbl>`;
    const out = rightToLeftTable(tbl, '<a:tblPr firstCol="1"/>');
    expect(out).toBe(`<a:tbl><a:tblPr lastCol="1" rtl="0"/><a:tblGrid><a:gridCol w="3"/><a:gridCol w="2"/><a:gridCol w="1"/></a:tblGrid>${row('c', 'b', 'a')}</a:tbl>`);
  });

  it('adds the table properties when there are none', () => {
    expect(rightToLeftTable(`<a:tbl><a:tblGrid><a:gridCol w="1"/></a:tblGrid>${row('a')}</a:tbl>`, undefined)).toMatch(/^<a:tbl><a:tblPr rtl="0"\/>/);
  });

  it('gives a table with merged cells rtl="1" and leaves its order', () => {
    const tbl = `<a:tbl><a:tblPr/><a:tblGrid><a:gridCol w="1"/><a:gridCol w="2"/></a:tblGrid><a:tr h="1"><a:tc gridSpan="2"><a:txBody><a:p/></a:txBody></a:tc><a:tc hMerge="1"><a:txBody><a:p/></a:txBody></a:tc></a:tr></a:tbl>`;
    expect(rightToLeftTable(tbl, '<a:tblPr/>')).toBe(tbl.replace('<a:tblPr/>', '<a:tblPr rtl="1"/>'));
  });
});

describe('isSlidePart', () => {
  it('names the slides and the notes, nothing else', () => {
    expect(['ppt/slides/slide1.xml', 'ppt/notesSlides/notesSlide12.xml'].every(isSlidePart)).toBe(true);
    expect(['ppt/slides/_rels/slide1.xml.rels', 'ppt/slideLayouts/slideLayout1.xml', 'ppt/slideMasters/slideMaster1.xml'].some(isSlidePart)).toBe(false);
  });
});
