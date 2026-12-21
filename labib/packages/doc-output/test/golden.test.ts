/**
 * The version guard: labib-doc's add-on (filters/labib-direction.lua and src/ooxml.mjs) run with the real, pinned Weavon
 * release (test/weavon.ts finds or fetches it) on four documents in test/golden/, checking the XML that decides the
 * direction a reader sees. When a new Weavon breaks the add-on, this is the test that says so. It also reads the Word,
 * PowerPoint and Excel files in test/fixtures/read/ (made by python-docx, python-pptx and openpyxl, not by Weavon:
 * scripts/make-read-fixtures.py) and makes the web pages (filters/labib-read.lua, filters/labib-html.lua and
 * templates/labib.html).
 *
 * Skipped, with the reason, when the binary cannot be had (no network, not Linux). LABIB_GOLDEN_OUT=<dir> keeps the
 * files it makes, to render them (README.md, "Updating Weavon").
 */
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { convert, DEFAULT_FILTER, read } from '../src/cli.mjs';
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
    expect(ar!.tblPr).toMatch(/<w:bidiVisual\s*\/>/);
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
    expect(ar!.tblPr).toMatch(/<w:bidiVisual\s*\/>/);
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

/** the cells of each Markdown table row (header, separator and body rows alike) */
const rows = (md: string) => md.split('\n').filter(l => l.startsWith('|')).map(l => l.slice(1, -1).split('|').map(c => c.trim()));

describe.skipIf(!weavon)('golden: labib-doc read with the pinned Weavon, on files Weavon did not make', () => {
  const READ = join(__dirname, 'fixtures', 'read');
  let dir: string;
  const keep = process.env.LABIB_GOLDEN_OUT;
  beforeAll(() => { dir = mkdtempSync(join(tmpdir(), 'labib-doc-golden-read-')); });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  const readFixture = async (name: string) => {
    const md = await read({ input: join(READ, name) }, { weavon, tmpDir: dir, timeoutMs: 30_000 });
    if (keep) { mkdirSync(keep, { recursive: true }); writeFileSync(join(keep, `${name}.md`), `${md}\n`); }
    return md;
  };
  /** every text the generator wrote (scripts/make-read-fixtures.py), letter for letter and in the order written */
  const expectInOrder = (md: string, name: string) => {
    const texts = JSON.parse(readFileSync(join(READ, `${name.replace(/\.\w+$/, '')}.expected.json`), 'utf8')) as string[];
    let at = 0;
    for (const t of texts) {
      const i = md.indexOf(t, at);
      expect(i, `"${t}" after offset ${at}`).toBeGreaterThanOrEqual(0);
      at = i + t.length;
    }
    expect(md).not.toMatch(/data:|base64|media\/image|<img|<table|<div/);
  };

  it.each(['report-ar.docx', 'report-en.docx', 'mixed.docx', 'deck-ar.pptx', 'deck-en.pptx', 'budget-ar.xlsx', 'budget-en.xlsx'])(
    '%s: every text comes back exactly (Arabic in logical order), in order, with no picture data', async name => {
      expectInOrder(await readFixture(name), name);
    });

  it('Arabic Word file: headings, a list, the table\'s rows and columns, diacritics and lam-alef, the picture named', async () => {
    const md = await readFixture('report-ar.docx');
    expect(md.startsWith('# تقرير المبيعات للربع الثالث\n')).toBe(true);
    expect(md).toContain('\n## أبرز الأهداف\n');
    expect(md).toContain('\n- رفع رضا العملاء إلى ٩٠٪\n');
    expect(rows(md)).toEqual([
      ['المنطقة', 'المبيعات (ريال)', 'النمو'], ['---------', '-----------------', '-------'].map(() => expect.stringMatching(/^-+$/)),
      ['الرياض', '1,250,000', '12%'], ['جدة', '980,500', '9%'], ['الدمام', '615,000', '21%'],
    ]);
    expect(md).toContain('قُلْ هُوَ اللَّهُ أَحَدٌ، والإدارة لا تألو جهدًا في خدمة العملاء.');
    expect(md).toContain('*(image, not read)*');
  });

  it('mixed Word file: the Arabic line with English names and the English line both intact', async () => {
    const md = await readFixture('mixed.docx');
    expect(md).toContain('\nنستخدم Microsoft 365 و Salesforce CRM في إدارة علاقات العملاء منذ عام 2024.\n');
    expect(md).toContain('\nThe dashboard refreshes every morning at 7:00 and sends a summary by email.\n');
    expect(rows(md)[0]).toEqual(['البند', 'Item', 'المبلغ (SAR)']);
  });

  it('Arabic deck: one heading per slide, in order, the bullets, the table and the picture named', async () => {
    const md = await readFixture('deck-ar.pptx');
    const slides = [...md.matchAll(/^## (Slide \d+.*)$/gm)].map(m => m[1]);
    expect(slides).toEqual([
      'Slide 1: تقرير المبيعات للربع الثالث', 'Slide 2: أبرز الأهداف', 'Slide 3: المبيعات حسب المنطقة',
      'Slide 4: شعار الشركة', 'Slide 5: الخطوات التالية',
    ]);
    const slide = (n: number) => md.split(/^## /m).find(s => s.startsWith(`Slide ${n}`))!;
    // since Weavon 0.3 its PowerPoint reader keeps a slide's bullets as a list
    for (const b of ['رفع رضا العملاء إلى ٩٠٪', 'أتمتة إصدار الفواتير', 'افتتاح فرع جديد في الدمام']) expect(slide(2)).toContain(`\n- ${b}\n`);
    expect(rows(slide(3))[2]).toEqual(['الرياض', '1,250,000', '12%']);
    expect(slide(4)).toContain('*(image, not read)*');
    expect(slide(5)).toContain('\n- لا تأجيل في تسليم التقارير');
  });

  it('two-sheet Arabic workbook: one section per sheet, in order, Arabic headers, whole numbers without .0, SAR amounts', async () => {
    const md = await readFixture('budget-ar.xlsx');
    expect([...md.matchAll(/^## (Sheet .*)$/gm)].map(m => m[1])).toEqual(['Sheet 1: الميزانية', 'Sheet 2: الإيرادات']);
    const [budget, revenue] = md.split(/^## Sheet 2/m);
    expect(rows(budget!)[0]).toEqual(['البند', 'المبلغ', 'الكمية', 'ملاحظات']);
    expect(rows(budget!)[2]).toEqual(['التراخيص', '45000.5', '12', 'تُجدَّد سنويًا']);
    expect(rows(budget!)[3]).toEqual(['الاستضافة', '12500', '1', 'لا تشمل النسخ الاحتياطي']);
    expect(rows(revenue!)[0]).toEqual(['الشهر', 'الإيراد', 'العملاء']);
    expect(rows(revenue!)[3]).toEqual(['فبراير', '135500.75', '362']);
    expect(md.endsWith('*(This workbook also has 1 picture, not read.)*')).toBe(true);
  });

  it('a slide without a title and its speaker notes; a merged cell and a two-paragraph cell kept in a pipe table', async () => {
    const deck = await readFixture('deck-en.pptx');
    expect(deck.split('\n').filter(l => l.startsWith('## Slide'))).toEqual(['## Slide 1: Quarterly Sales Report', '## Slide 2: Goals', '## Slide 3: Sales by region', '## Slide 4']);
    expect(deck.endsWith('## Slide 4\n\nThank you. Questions?\n\n> **Speaker notes:**\n>\n> Remind them the figures are before VAT.')).toBe(true);
    const doc = await readFixture('mixed.docx');
    const merged = rows(doc.slice(doc.indexOf('| الفترة')));
    expect(merged[0]).toEqual(['الفترة', '', 'الملاحظات']);
    expect(merged[2]).toEqual(['الربع الأول', 'Q1', 'تم التسليم / بانتظار الاعتماد']);
    expect(merged[3]).toEqual(['الربع الثاني', '', '']);
  });

  it('refuses a PDF without running Weavon', async () => {
    await expect(read({ input: join(dir, 'x.pdf') }, { weavon, hasProgram: () => false })).rejects.toThrow(/does not read PDFs: Weavon gives their Arabic in reverse order/);
  });
});

describe.skipIf(!weavon)('golden: labib-doc --to html with the pinned Weavon', () => {
  let dir: string;
  const keep = process.env.LABIB_GOLDEN_OUT;
  beforeAll(() => { dir = mkdtempSync(join(tmpdir(), 'labib-doc-golden-html-')); });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  const page = async (input: string, lang?: 'ar' | 'en') => {
    const name = input.split('/').pop()!.replace(/\.md$/, '');
    const out = await convert({ input, to: 'html', ...(lang ? { lang } : {}), output: join(dir, `${name}.html`) }, { weavon, tmpDir: dir, timeoutMs: 30_000 });
    if (keep) { mkdirSync(keep, { recursive: true }); copyFileSync(out, join(keep, `${name}.html`)); }
    return readFileSync(out, 'utf8');
  };
  /** the opening tag of the element that holds this text, the nearest one with a dir */
  const dirOf = (html: string, text: string) => {
    const at = html.indexOf(text);
    if (at < 0) throw new Error(`no "${text}"`);
    const tags = [...html.slice(0, at).matchAll(/<(\w+)\b[^>]*\sdir="[^"]*"[^>]*>/g)];
    // the last opened element with a dir that is not closed before the text
    for (const t of tags.reverse()) {
      const close = html.indexOf(`</${t[1]}>`, t.index!);
      if (close < 0 || close > at) return t[0];
    }
    return '';
  };
  const selfContained = (html: string) => {
    expect(html).not.toMatch(/<link\b|<script\b[^>]*\ssrc=|@import|url\(\s*["']?https?:/i);
    expect(html).not.toMatch(/\ssrc="(?!data:)[^"]*"/);
    expect(html).not.toMatch(/text-align:\s*(left|right)\b/);
  };

  it('Arabic report: <html lang="ar" dir="rtl">, the English section wrapped left to right, Arabic exactly as written', async () => {
    const html = await page(join(GOLDEN, 'report-ar.md'));
    expect(html).toMatch(/^<!DOCTYPE html>\n<html lang="ar" dir="rtl">/);
    expect(dirOf(html, 'English Section')).toMatch(/\sdir="ltr" lang="en"/);
    expect(dirOf(html, 'This section is written')).toMatch(/\sdir="ltr" lang="en"/);
    expect(dirOf(html, 'Excel هو البرنامج')).toBe('<html lang="ar" dir="rtl">');
    expect(dirOf(html, 'The author keeps')).toBe('<div dir="rtl">');
    expect(html).toContain('حققت الشركة نمواً في الإيرادات بنسبة 18% بفضل نظام Salesforce CRM الجديد.');
    expect(html).toContain('<title>تقرير المبيعات للربع الثالث</title>');
    expect(html).toContain('Noto Naskh Arabic');
    expect(html).toContain('<meta name="viewport" content="width=device-width, initial-scale=1" />');
    expect(html).toMatch(/<th style="text-align: end;">المبيعات \(ر\.س\)<\/th>/);
    selfContained(html);
  });

  it('English report: <html lang="en" dir="ltr">, the Arabic section wrapped right to left', async () => {
    const html = await page(join(GOLDEN, 'report-en.md'));
    expect(html).toMatch(/<html lang="en" dir="ltr">/);
    expect(dirOf(html, 'ملخص بالعربية')).toMatch(/\sdir="rtl" lang="ar"/);
    expect(dirOf(html, 'Revenue grew')).toBe('<html lang="en" dir="ltr">');
    selfContained(html);
  });

  it('mixed document: only the English paragraph is wrapped', async () => {
    const html = await page(join(GOLDEN, 'mixed.md'), 'ar');
    expect(html).toMatch(/<html lang="ar" dir="rtl">/);
    expect(dirOf(html, 'The dashboard refreshes')).toBe('<div dir="ltr" lang="en">');
    expect(dirOf(html, 'نستخدم Microsoft 365')).toBe('<html lang="ar" dir="rtl">');
    selfContained(html);
  });

  it('embeds a local picture, and leaves out a web one and a missing one with a note', async () => {
    const src = join(dir, 'pictures');
    mkdirSync(src, { recursive: true });
    // a 1×1 PNG
    writeFileSync(join(src, 'logo.png'), Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'));
    writeFileSync(join(src, 'page.md'), '# صفحة\n\n![الشعار](logo.png)\n\n![صورة من الويب](https://example.com/x.png)\n\n![](gone.png)\n');
    const html = await page(join(src, 'page.md'));
    expect(html).toMatch(/<img src="data:image\/png;base64,iVBORw0KGgo/);
    expect(html).toContain('<span class="labib-note">(image left out: صورة من الويب)</span>');
    expect(html).toContain('<span class="labib-note">(image missing: gone.png)</span>');
    expect(html).not.toContain('example.com');
    selfContained(html);
  });
});
