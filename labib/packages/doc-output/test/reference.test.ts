import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LABIB_TOKENS } from '@labib/brand';
import { FONTS, referenceDocx, referenceFileName, stylesXml, type DocLang } from '../src/reference';
import { readZip } from '../src/zip.mjs';

const styles = (xml: string, type: string) =>
  [...xml.matchAll(new RegExp(`<w:style w:type="${type}"[^>]*w:styleId="([^"]+)">([\\s\\S]*?)</w:style>`, 'g'))].map(m => ({ id: m[1]!, body: m[2]! }));

describe('reference documents', () => {
  it.each(['ar', 'en'] as DocLang[])('the committed %s file is what the generator makes (pnpm --filter @labib/doc-output references)', lang => {
    const committed = readFileSync(join(__dirname, '..', 'reference', referenceFileName(lang)));
    expect(committed.equals(referenceDocx(lang))).toBe(true);
  });

  it('the Arabic one runs every paragraph style right to left, the title block included', () => {
    const xml = stylesXml('ar');
    const paragraph = styles(xml, 'paragraph');
    for (const id of ['Normal', 'BodyText', 'FirstParagraph', 'Compact', 'Title', 'Subtitle', 'Author', 'Date', 'Abstract', 'Heading1', 'Heading2', 'Heading3', 'Heading9', 'BlockText', 'TableCaption', 'ImageCaption', 'FootnoteText']) {
      expect(paragraph.map(s => s.id)).toContain(id);
    }
    for (const s of paragraph) {
      if (s.id === 'SourceCode') expect(s.body).toContain('<w:bidi w:val="0"/>');
      else expect(s.body, s.id).toMatch(/<w:bidi\/>/);
    }
    expect(xml).toMatch(/<w:pPrDefault><w:pPr><w:bidi\/>/);
    expect(xml).toContain('<w:lang w:val="ar-SA" w:eastAsia="en-US" w:bidi="ar-SA"/>');
    expect(xml).toContain(`w:cs="${FONTS.arabic}"`);
    expect(FONTS.arabic).toBe('Noto Naskh Arabic');
  });

  it('the Arabic one lays tables out right to left', () => {
    const table = styles(stylesXml('ar'), 'table').find(s => s.id === 'Table')!;
    expect(table.body).toMatch(/<w:tblPr><w:bidiVisual\/>/);
    expect(table.body).toContain('<w:bidi/>');
  });

  it('the English one has no right to left anywhere', () => {
    const xml = stylesXml('en');
    expect(xml).not.toMatch(/<w:bidi\/>|<w:bidiVisual/);
    expect(xml).toContain('<w:lang w:val="en-US"');
    const doc = readZip(referenceDocx('en')).get('word/document.xml')!.toString();
    expect(doc).not.toContain('<w:bidi/>');
  });

  it('uses Labib\'s colours', () => {
    for (const lang of ['ar', 'en'] as DocLang[]) {
      const xml = stylesXml(lang);
      const own = new Set(Object.values(LABIB_TOKENS.light).map((c) => c.slice(1).toUpperCase()));
      const used = [...xml.matchAll(/w:(?:val|color|fill)="([0-9A-F]{6})"/g)].map((m) => m[1]!);
      expect(used).toContain(LABIB_TOKENS.light.moss.slice(1).toUpperCase());
      for (const c of used) expect(own, c).toContain(c);
    }
  });

  it('is a Word package with the parts Weavon reads', () => {
    const parts = readZip(referenceDocx('ar'));
    expect([...parts.keys()]).toEqual(expect.arrayContaining(['[Content_Types].xml', '_rels/.rels', 'word/document.xml', 'word/styles.xml', 'word/_rels/document.xml.rels']));
    expect(parts.get('word/document.xml')!.toString()).toContain('<w:pgSz w:w="11906" w:h="16838"/>');
  });
});
