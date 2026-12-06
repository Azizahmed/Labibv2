/**
 * The version guard: labib-doc's add-on (filters/labib-direction.lua and src/ooxml.mjs) run with the real, pinned Weavon
 * release (test/weavon.ts finds or fetches it) on four documents in test/golden/, checking the XML that decides the
 * direction a reader sees. When a new Weavon breaks the add-on, this is the test that says so.
 *
 * Skipped, with the reason, when the binary cannot be had (no network, not Linux). LABIB_GOLDEN_OUT=<dir> keeps the
 * files it makes, to render them (README.md, "Updating Weavon").
 */
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { convert, DEFAULT_FILTER } from '../src/cli.mjs';
import { LRM } from '../src/ooxml.mjs';
import { readZip } from '../src/zip.mjs';
import { findWeavon } from './weavon';

const found = await findWeavon();
if ('skip' in found) process.stderr.write(`[doc-output golden] skipped: ${found.skip}\n`);
const weavon = 'bin' in found ? found.bin : '';
const GOLDEN = join(__dirname, 'golden');

/** each paragraph of a Word document: its properties and its text */
function wordParagraphs(xml: string) {
  return [...xml.matchAll(/<w:p(?=[\s>])[^>]*>([\s\S]*?)<\/w:p>/g)].map(m => {
    const body = m[1]!;
    return { pPr: /<w:pPr>([\s\S]*?)<\/w:pPr>/.exec(body)?.[1] ?? '', text: [...body.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g)].map(t => t[1]).join(''), body };
  });
}
/** each table of a Word document: its properties and its text */
const wordTables = (xml: string) => [...xml.matchAll(/<w:tbl>([\s\S]*?)<\/w:tbl>/g)].map(m => ({
  tblPr: /<w:tblPr>([\s\S]*?)<\/w:tblPr>/.exec(m[1]!)?.[1] ?? '',
  text: [...m[1]!.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g)].map(t => t[1]).join(' '),
}));
const RTL_PARA = /<w:bidi\s*\/>/;
const LTR_PARA = /<w:bidi w:val="0"\/>/;
const para = (ps: ReturnType<typeof wordParagraphs>, start: string) => {
  const p = ps.find(x => x.text.replace(/^[‎‏]/, '').startsWith(start));
  if (!p) throw new Error(`no paragraph starts with "${start}"`);
  return p;
};

describe.skipIf(!weavon)(`golden: labib-doc with the pinned Weavon (${'version' in found ? found.version : 'none'})`, () => {
  let dir: string;
  const keep = process.env.LABIB_GOLDEN_OUT;
  beforeAll(() => { dir = mkdtempSync(join(tmpdir(), 'labib-doc-golden-')); });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  const make = async (name: string, to: 'docx' | 'pptx', lang?: 'ar' | 'en') => {
    const out = await convert({ input: join(GOLDEN, `${name}.md`), to, ...(lang ? { lang } : {}), output: join(dir, `${name}.${to}`) }, { weavon, tmpDir: dir, timeoutMs: 30_000 });
    if (keep) { mkdirSync(keep, { recursive: true }); copyFileSync(out, join(keep, `${name}.${to}`)); }
    return readZip(readFileSync(out));
  };

  it('Arabic report: Arabic right to left, the English section left to right, its table too', async () => {
    const xml = (await make('report-ar', 'docx')).get('word/document.xml')!.toString();
    const ps = wordParagraphs(xml);
    expect(para(ps, 'حققت الشركة').pPr).toMatch(RTL_PARA);
    expect(para(ps, 'رفع رضا').pPr).toMatch(RTL_PARA);
    // the English section, which the author did not fence: left to right, in English
    for (const start of ['English Section', 'This section is written', 'Partners onboarded', 'Partner', 'Aramco Digital']) {
      const p = para(ps, start);
      expect(p.pPr, start).toMatch(LTR_PARA);
      expect(p.pPr, start).not.toMatch(RTL_PARA);
      expect(p.body, start).toContain('<w:lang w:val="en"');
    }
    expect(para(ps, 'labib-doc report.md').pPr).toMatch(LTR_PARA);
    // a mixed line keeps the document's direction; the author's own dir=rtl is kept
    expect(para(ps, 'Excel هو البرنامج').pPr).toMatch(RTL_PARA);
    expect(para(ps, 'The author keeps').pPr).toMatch(RTL_PARA);
    // tables: the Arabic one right to left, the English one left to right
    const [ar, en] = wordTables(xml);
    expect(ar!.text).toContain('المنطقة');
    expect(ar!.tblPr).toMatch(/<w:bidiVisual\/>/);
    expect(en!.text).toContain('Partner');
    expect(en!.tblPr).toContain('<w:bidiVisual w:val="0"/>');
  });

  it('English report: an Arabic block right to left, its table too; English stays as Weavon wrote it', async () => {
    const xml = (await make('report-en', 'docx')).get('word/document.xml')!.toString();
    const ps = wordParagraphs(xml);
    for (const start of ['ملخص بالعربية', 'حققت الشركة', 'البند الأول', 'المنطقة', 'الرياض']) {
      const p = para(ps, start);
      expect(p.pPr, start).toMatch(RTL_PARA);
      expect(p.body, start).toContain('<w:lang w:val="ar');
      expect(p.body, start).toContain('<w:rtl');
    }
    // an English line quoting one Arabic word stays English, and so does the author's dir=ltr Arabic line
    expect(para(ps, 'Revenue grew').pPr).not.toMatch(/<w:bidi/);
    expect(para(ps, 'هذا السطر العربي').pPr).not.toMatch(RTL_PARA);
    const [ar, en] = wordTables(xml);
    expect(ar!.text).toContain('المنطقة');
    expect(ar!.tblPr).toMatch(/<w:bidiVisual\/>/);
    expect(en!.text).toContain('Region');
    expect(en!.tblPr).not.toMatch(/bidiVisual/);
  });

  it('mixed lines keep the document\'s direction; only the English one switches', async () => {
    const xml = (await make('mixed', 'docx', 'ar')).get('word/document.xml')!.toString();
    const ps = wordParagraphs(xml);
    expect(para(ps, 'نستخدم Microsoft 365').pPr).toMatch(RTL_PARA);
    expect(para(ps, 'Salesforce CRM هو').pPr).toMatch(RTL_PARA);
    expect(para(ps, 'شغّل الأمر').pPr).toMatch(RTL_PARA);
    expect(para(ps, '2027').pPr).toMatch(RTL_PARA);
    expect(para(ps, 'The dashboard refreshes').pPr).toMatch(LTR_PARA);
  });

  it('Arabic deck: paragraphs and bullets right to left, the table right to left, the English slide left to right', async () => {
    const parts = await make('deck-ar', 'pptx');
    const slides = [...parts.keys()].filter(n => /^ppt\/slides\/slide\d+\.xml$/.test(n)).sort((a, b) => Number(/\d+/.exec(a)![0]) - Number(/\d+/.exec(b)![0]));
    expect(slides).toHaveLength(5); // the title slide and one per heading: the filter must not hide a heading in a Div
    const xml = (n: number) => parts.get(slides[n - 1]!)!.toString();
    const paragraphs = (s: string) => [...s.matchAll(/<a:p>([\s\S]*?)<\/a:p>/g)].map(m => ({
      pPr: /<a:pPr\b[^>]*>/.exec(m[1]!)?.[0] ?? '', text: [...m[1]!.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map(t => t[1]).join(''),
    }));
    for (const n of [1, 2, 3]) {
      for (const p of paragraphs(xml(n))) expect(p.pPr, `slide ${n}: ${p.text}`).toMatch(/\srtl="1"/);
    }
    const bullets = paragraphs(xml(2)).filter(p => p.text.startsWith('رفع') || p.text.startsWith('أتمتة'));
    expect(bullets).toHaveLength(2);
    for (const b of bullets) expect(b.pPr).toMatch(/\salgn="r"/);
    // the table: settled (rtl="0"), its columns in right-to-left order, so البند is the last column in the file
    const tbl = /<a:tbl>[\s\S]*?<\/a:tbl>/.exec(xml(3))![0];
    expect(tbl).toMatch(/<a:tblPr\b[^>]*\srtl="0"/);
    const header = /<a:tr\b[^>]*>([\s\S]*?)<\/a:tr>/.exec(tbl)![1]!;
    const cells = [...header.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map(m => m[1]);
    expect(cells).toEqual(['المبلغ (SAR)', 'البند']);
    // code and the English slide: left to right
    const code = paragraphs(xml(4)).find(p => p.text.includes('deploy'))!;
    expect(code.pPr).toMatch(/\srtl="0"/);
    for (const p of paragraphs(xml(5))) {
      expect(p.pPr, p.text).toMatch(/\srtl="0"/);
      expect(p.text.startsWith(LRM), p.text).toBe(true);
    }
  });
});

describe.skipIf(!weavon)('golden: the direction filter decides block by block', () => {
  /** the top-level blocks of the filtered document: their type and the dir/lang of a Div */
  const blocks = (markdown: string, meta: string[] = ['-M', 'dir=rtl', '-M', 'lang=ar-SA']) => {
    const json = execFileSync(weavon, ['--from=markdown', '--to=json', ...meta, `--lua-filter=${DEFAULT_FILTER}`], { input: markdown, encoding: 'utf8', timeout: 10_000 });
    return (JSON.parse(json).blocks as { t: string; c: unknown }[]).map(b => {
      if (b.t !== 'Div') return b.t;
      const [[, , attrs], content] = b.c as [[string, string[], [string, string][]], { t: string }[]];
      return `Div(${attrs.map(([k, v]) => `${k}=${v}`).join(' ')}: ${content.map(c => c.t).join(',')})`;
    });
  };

  it('wraps an English paragraph, heading or list in an Arabic document, neighbours in one Div', () => {
    expect(blocks('فقرة عربية.\n\n## English heading\n\nAn English paragraph.\n\n- one\n- two\n\nعودة إلى العربية.'))
      .toEqual(['Para', 'Div(dir=ltr lang=en: Header,Para,BulletList)', 'Para']);
  });

  it('wraps an Arabic paragraph in an English document', () => {
    expect(blocks('English first.\n\nحققت الشركة نمواً بفضل نظام Salesforce CRM.\n', ['-M', 'dir=ltr', '-M', 'lang=en-US']))
      .toEqual(['Para', 'Div(dir=rtl lang=ar: Para)']);
  });

  it('keeps mixed text and text without letters in the document\'s direction', () => {
    expect(blocks('Excel هو البرنامج الذي استخدمناه.\n\nنستخدم Microsoft 365 و Salesforce CRM و Aramco Digital.\n\n2027 — 18%\n'))
      .toEqual(['Para', 'Para', 'Para']);
    expect(blocks('The team is called «لبيب» in Arabic.\n', ['-M', 'dir=ltr', '-M', 'lang=en-US'])).toEqual(['Para']);
  });

  it('switches an English paragraph that quotes an Arabic word in an Arabic document', () => {
    expect(blocks('The team is called «لبيب» in Arabic.\n')).toEqual(['Div(dir=ltr lang=en: Para)']);
  });

  it('does not count inline code, and keeps code blocks left to right without a language', () => {
    expect(blocks('شغّل `npm run build --watch --verbose` الآن.\n')).toEqual(['Para']);
    expect(blocks('```\nnpm install\n```\n')).toEqual(['Div(dir=ltr: CodeBlock)']);
    expect(blocks('```\nnpm install\n```\n', ['-M', 'dir=ltr'])).toEqual(['CodeBlock']);
  });

  it('never changes a direction the author set, and looks inside a plain Div', () => {
    expect(blocks('::: {dir=rtl}\nEnglish kept right to left.\n:::\n')).toEqual(['Div(dir=rtl: Para)']);
    expect(blocks('::: note\nEnglish in a note.\n:::\n')).toEqual(['Div(: Div)']);
  });

  it('takes the document\'s direction from lang when dir is not given', () => {
    expect(blocks('English.\n', ['-M', 'lang=ar'])).toEqual(['Div(dir=ltr lang=en: Para)']);
    expect(blocks('English.\n', [])).toEqual(['Para']);
  });
});
