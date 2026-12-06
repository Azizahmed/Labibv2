import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { convert, detectLang, DocError, logicalAlign, main, officePipes, parseArgs, read, unreadNote } from '../src/cli.mjs';
import { readZip, writeZip } from '../src/zip.mjs';

type Call = { cmd: string; args: string[]; o: { cwd?: string; env?: NodeJS.ProcessEnv; timeoutMs: number } };
type Result = { code: number | null; signal: NodeJS.Signals | null; stderr: string; timedOut: boolean; missing: boolean };
const ok: Result = { code: 0, signal: null, stderr: '', timedOut: false, missing: false };

const argOf = (args: string[], name: string): string | undefined => args.find(a => a.startsWith(`${name}=`))?.slice(name.length + 1);

/** a stand-in for Weavon and LibreOffice: records the calls and writes what the real ones would */
function fakeRunner(o: { weavon?: Partial<Result>; soffice?: Partial<Result>; document?: string; slide?: string; markdown?: string; html?: string } = {}) {
  const calls: Call[] = [];
  const run = async (cmd: string, args: string[], opts: Call['o']): Promise<Result> => {
    calls.push({ cmd, args, o: opts });
    if (cmd === 'weavon') {
      const r = { ...ok, ...o.weavon };
      if (r.code === 0 && !r.missing && !r.timedOut && args.includes('--to=gfm-raw_html')) {
        writeFileSync(argOf(args, '--output')!, o.markdown ?? '## Slide 1: عنوان\n\nنص الشريحة.\n\n');
      } else if (r.code === 0 && !r.missing && !r.timedOut && args.includes('--to=html5')) {
        writeFileSync(argOf(args, '--output')!, o.html ?? '<html lang="ar" dir="rtl"><table><tr><th style="text-align: right;">المبلغ</th><td style="text-align: left;">x</td></tr></table></html>');
      } else if (r.code === 0 && !r.missing && !r.timedOut && args.includes('--to=pptx')) {
        writeFileSync(argOf(args, '--output')!, writeZip([['ppt/presentation.xml', '<p:presentation/>'], ['ppt/slides/slide1.xml', o.slide ?? '<p:sld><a:p><a:pPr lvl="0" /><a:r><a:t>بند</a:t></a:r></a:p></p:sld>']]));
      } else if (r.code === 0 && !r.missing && !r.timedOut) {
        const doc = o.document ?? '<w:document><w:body><w:p><w:pPr><w:pStyle w:val="Heading2" /></w:pPr><w:r><w:t>English</w:t></w:r></w:p></w:body></w:document>';
        writeFileSync(argOf(args, '--output')!, writeZip([['word/document.xml', doc], ['word/styles.xml', '<w:styles/>']]));
      }
      return r;
    }
    const r = { ...ok, ...o.soffice };
    if (r.code === 0 && !r.missing && !r.timedOut) {
      const outDir = args[args.indexOf('--outdir') + 1]!;
      const docx = args[args.length - 1]!;
      mkdirSync(outDir, { recursive: true });
      writeFileSync(join(outDir, docx.split('/').pop()!.replace(/\.docx$/, '.pdf')), '%PDF-1.7 fake');
    }
    return r;
  };
  return { calls, run };
}

const AR = '# تقرير\n\nحققت الشركة نمواً في الإيرادات بنسبة 18% بفضل نظام Salesforce CRM.\n';
const EN = '# Report\n\nRevenue grew 18% this quarter.\n';

let dir: string;
let work: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'labib-doc-test-'));
  work = join(dir, 'tmp');
  mkdirSync(work);
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const opts = (run: ReturnType<typeof fakeRunner>['run']) => ({ run, weavon: 'weavon', soffice: 'soffice', tmpDir: work, timeoutMs: 5_000 });

describe('parseArgs', () => {
  it('reads the input, the target, the language and the output', () => {
    expect(parseArgs(['notes.md', '--to', 'pdf', '--lang', 'ar', '-o', 'out.pdf'])).toEqual({ input: 'notes.md', to: 'pdf', lang: 'ar', output: 'out.pdf' });
    expect(parseArgs(['--to=docx', 'notes.md'])).toEqual({ input: 'notes.md', to: 'docx' });
    expect(parseArgs(['notes.md', '-t', 'DOCX', '-l', 'en-US'])).toEqual({ input: 'notes.md', to: 'docx', lang: 'en' });
    expect(parseArgs(['notes.md', '--to', 'word', '--lang', 'arabic'])).toEqual({ input: 'notes.md', to: 'docx', lang: 'ar' });
    expect(parseArgs(['deck.md', '--to', 'pptx'])).toEqual({ input: 'deck.md', to: 'pptx' });
    expect(parseArgs(['deck.md', '--to', 'PowerPoint'])).toEqual({ input: 'deck.md', to: 'pptx' });
    expect(parseArgs(['deck.md', '-o', 'Deck.PPTX'])).toEqual({ input: 'deck.md', to: 'pptx', output: 'Deck.PPTX' });
  });

  it('makes a web page', () => {
    expect(parseArgs(['notes.md', '--to', 'html'])).toEqual({ input: 'notes.md', to: 'html' });
    expect(parseArgs(['notes.md', '--to', 'HTM', '-l', 'ar'])).toEqual({ input: 'notes.md', to: 'html', lang: 'ar' });
    expect(parseArgs(['notes.md', '--to=web'])).toEqual({ input: 'notes.md', to: 'html' });
    expect(parseArgs(['notes.md', '-o', 'page.htm'])).toEqual({ input: 'notes.md', to: 'html', output: 'page.htm' });
  });

  it('reads a file: read <file> [-o out.md]', () => {
    expect(parseArgs(['read', 'تقرير.docx'])).toEqual({ read: true, input: 'تقرير.docx' });
    expect(parseArgs(['read', 'deck.pptx', '-o', 'deck.md'])).toEqual({ read: true, input: 'deck.pptx', output: 'deck.md' });
    expect(parseArgs(['read', '--output=b.md', 'book.xlsx'])).toEqual({ read: true, input: 'book.xlsx', output: 'b.md' });
    expect(parseArgs(['read', 'a.docx', '-o', '-'])).toEqual({ read: true, input: 'a.docx' });
    expect(parseArgs(['read', '--help'])).toEqual({ help: true });
    // a Markdown file named read is still converted
    expect(parseArgs(['./read', '--to', 'pdf'])).toEqual({ input: './read', to: 'pdf' });
  });

  it('takes the target from the output name when --to is left out', () => {
    expect(parseArgs(['notes.md', '-o', 'Report.PDF'])).toEqual({ input: 'notes.md', to: 'pdf', output: 'Report.PDF' });
    expect(parseArgs(['notes.md', '--output=a/b.docx'])).toEqual({ input: 'notes.md', to: 'docx', output: 'a/b.docx' });
  });

  it('asks for help', () => {
    expect(parseArgs(['--help'])).toEqual({ help: true });
    expect(parseArgs(['notes.md', '-h'])).toEqual({ help: true });
  });

  it.each([
    [[], /give the Markdown file/],
    [['notes.md'], /say what to make: --to docx \(Word\), --to pdf, --to pptx \(PowerPoint\) or --to html \(a web page\)/],
    [['notes.md', '-o', 'notes.txt'], /say what to make/],
    [['notes.md', '--to', 'xlsx'], /cannot make "xlsx"; use --to docx, --to pdf, --to pptx or --to html/],
    [['notes.md', '--to', 'pptx', '-o', 'x.pdf'], /ends in \.pdf but --to is pptx/],
    [['notes.md', '--to', 'html', '-o', 'x.docx'], /ends in \.docx but --to is html/],
    [['read'], /give the file to read: labib-doc read <file\.docx\|pptx\|xlsx>/],
    [['read', 'a.docx', 'b.xlsx'], /one file to read, not "a\.docx" and "b\.xlsx"/],
    [['read', 'a.docx', '--to', 'html'], /read takes only a file and -o; it always gives Markdown/],
    [['read', 'a.docx', '--lang', 'ar'], /read takes only a file and -o/],
    [['read', 'a.docx', '-o'], /-o needs a value/],
    [['read', 'a.docx', '--pages', '3'], /unknown option --pages/],
    [['read', '-'], /standard input is not supported/],
    [['notes.md', '--to'], /--to needs a value/],
    [['notes.md', '--to', '--lang'], /--to needs a value/],
    [['notes.md', '--to', 'pdf', '--lang', 'fr'], /unknown language "fr"/],
    [['notes.md', '--to', 'pdf', '-o', 'x.docx'], /ends in \.docx but --to is pdf/],
    [['a.md', 'b.md', '--to', 'pdf'], /one input file/],
    [['notes.md', '--to', 'pdf', '--verbose'], /unknown option --verbose/],
    [['-', '--to', 'pdf'], /standard input is not supported/],
  ])('refuses %j with a usable one-line message', (argv, message) => {
    let err: unknown;
    try { parseArgs(argv as string[]); } catch (e) { err = e; }
    expect(err).toBeInstanceOf(DocError);
    expect((err as DocError).message).toMatch(message);
    expect((err as DocError).message).not.toContain('\n');
    expect((err as DocError & { code: number }).code).toBe(2);
  });
});

describe('detectLang', () => {
  it('reads Arabic and English prose', () => {
    expect(detectLang(AR)).toBe('ar');
    expect(detectLang(EN)).toBe('en');
  });

  it('keeps an Arabic report full of product names Arabic', () => {
    expect(detectLang('# الملخص\n\nتدريب الموظفين على Microsoft 365 و Salesforce CRM و Aramco Digital في الربع الثالث.\n')).toBe('ar');
  });

  it('keeps an English text quoting one Arabic word English', () => {
    expect(detectLang('# Welcome\n\nThe team is called «لبيب» and it helps small businesses across the Kingdom with their paperwork.\n')).toBe('en');
  });

  it('lets the front matter decide', () => {
    expect(detectLang(`---\ntitle: x\nlang: en\n---\n\n${AR}`)).toBe('en');
    expect(detectLang(`---\nlang: "ar-SA"\n---\n\n${EN}`)).toBe('ar');
    expect(detectLang(`---\nlang: fr\n---\n\n${AR}`)).toBe('ar');
  });

  it('does not count code or link targets', () => {
    const text = '# دليل\n\nشغّل الأمر التالي:\n\n```sh\nnpm install --save-dev typescript vitest eslint prettier\n```\n\n[الموقع](https://example.com/very/long/english/path)\n';
    expect(detectLang(text)).toBe('ar');
  });

  it('is English when there is no Arabic at all', () => {
    expect(detectLang('1 2 3')).toBe('en');
  });
});

describe('convert', () => {
  it('makes an Arabic Word file with the Arabic reference, right to left, offline', async () => {
    const input = join(dir, 'تقرير.md');
    writeFileSync(input, AR);
    const f = fakeRunner();
    const out = await convert({ input, to: 'docx' }, opts(f.run));
    expect(out).toBe(join(dir, 'تقرير.docx'));
    expect(f.calls).toHaveLength(1);
    const args = f.calls[0]!.args;
    expect(argOf(args, '--reference-doc')).toMatch(/reference\/labib-ar\.docx$/);
    expect(args).toEqual(expect.arrayContaining(['--to=docx', '--offline', '-M', 'dir=rtl', 'lang=ar-SA']));
    expect(args).not.toContain('--pdf-engine=embedded');
    // the English heading Weavon left unmarked is now left to right
    const doc = readZip(readFileSync(out)).get('word/document.xml')!.toString();
    expect(doc).toContain('<w:pStyle w:val="Heading2" /><w:bidi w:val="0"/>');
  });

  it('always runs Labib\'s direction filter', async () => {
    const input = join(dir, 'notes.md');
    writeFileSync(input, EN);
    const f = fakeRunner();
    await convert({ input, to: 'docx' }, opts(f.run));
    expect(argOf(f.calls[0]!.args, '--lua-filter')).toMatch(/filters\/labib-direction\.lua$/);
    expect(existsSync(argOf(f.calls[0]!.args, '--lua-filter')!)).toBe(true);
  });

  it('makes an Arabic deck: no reference document, the filter, and its paragraphs right to left', async () => {
    const input = join(dir, 'عرض.md');
    writeFileSync(input, AR);
    const f = fakeRunner();
    const out = await convert({ input, to: 'pptx' }, opts(f.run));
    expect(out).toBe(join(dir, 'عرض.pptx'));
    expect(f.calls).toHaveLength(1);
    const args = f.calls[0]!.args;
    expect(args).toEqual(expect.arrayContaining(['--to=pptx', '-M', 'dir=rtl', 'lang=ar-SA']));
    expect(argOf(args, '--reference-doc')).toBeUndefined();
    expect(argOf(args, '--lua-filter')).toMatch(/labib-direction\.lua$/);
    expect(readZip(readFileSync(out)).get('ppt/slides/slide1.xml')!.toString()).toContain('<a:pPr lvl="0" rtl="1" algn="r"/>');
    expect(readdirSync(work)).toEqual([]);
  });

  it('refuses a deck Weavon wrote without slides', async () => {
    const input = join(dir, 'deck.md');
    writeFileSync(input, AR);
    const f = fakeRunner();
    const run: typeof f.run = async (cmd, args, o) => {
      writeFileSync(argOf(args, '--output')!, writeZip([['ppt/presentation.xml', '<p:presentation/>']]));
      return ok;
    };
    await expect(convert({ input, to: 'pptx' }, opts(run))).rejects.toThrow(/deck without slides for .*deck\.md/);
  });

  it('says so when the direction filter is missing', async () => {
    const input = join(dir, 'notes.md');
    writeFileSync(input, EN);
    const f = fakeRunner();
    await expect(convert({ input, to: 'docx' }, { ...opts(f.run), filter: join(dir, 'none.lua') })).rejects.toThrow(/direction filter for Weavon is missing/);
    expect(f.calls).toEqual([]);
  });

  it('makes an English Word file without right to left anywhere', async () => {
    const input = join(dir, 'notes.md');
    writeFileSync(input, `---\ndir: rtl\n---\n\n${EN}`);
    const f = fakeRunner();
    const out = await convert({ input, to: 'docx' }, opts(f.run));
    const args = f.calls[0]!.args;
    expect(argOf(args, '--reference-doc')).toMatch(/labib-en\.docx$/);
    expect(args).toEqual(expect.arrayContaining(['dir=ltr', 'lang=en-US']));
    expect(args).not.toContain('dir=rtl');
    expect(readZip(readFileSync(out)).get('word/document.xml')!.toString()).not.toContain('w:bidi');
  });

  it('follows --lang over the text', async () => {
    const input = join(dir, 'notes.md');
    writeFileSync(input, EN);
    const f = fakeRunner();
    await convert({ input, to: 'docx', lang: 'ar' }, opts(f.run));
    expect(argOf(f.calls[0]!.args, '--reference-doc')).toMatch(/labib-ar\.docx$/);
  });

  it('prints the PDF with LibreOffice from a throwaway profile, and cleans up', async () => {
    const input = join(dir, 'report.md');
    writeFileSync(input, AR);
    const f = fakeRunner();
    const out = await convert({ input, to: 'pdf', output: join(dir, 'share') }, opts(f.run));
    expect(out).toBe(join(dir, 'share.pdf'));
    expect(readFileSync(out, 'utf8')).toBe('%PDF-1.7 fake');
    const lo = f.calls[1]!;
    expect(lo.cmd).toBe('soffice');
    const profile = lo.args.find(a => a.startsWith('-env:UserInstallation=file://'))!;
    expect(profile).toContain(work);
    expect(lo.args).toEqual(expect.arrayContaining(['--headless', '--norestore', '--convert-to', 'pdf:writer_pdf_Export']));
    expect(lo.o.env?.HOME?.startsWith(work)).toBe(true);
    expect(lo.o.timeoutMs).toBe(5_000);
    expect(readdirSync(work)).toEqual([]);
  });

  it('removes the socket a LibreOffice stopped at the time limit leaves behind', async () => {
    const input = join(dir, 'report.md');
    writeFileSync(input, AR);
    const f = fakeRunner({ soffice: { timedOut: true, code: null, signal: 'SIGKILL' } });
    let pipe = '';
    const run: typeof f.run = async (cmd, args, o) => {
      const r = await f.run(cmd, args, o);
      if (cmd === 'soffice') {
        pipe = officePipes(args[0]!.replace('-env:UserInstallation=', ''))[0]!;
        writeFileSync(pipe, '');
      }
      return r;
    };
    await expect(convert({ input, to: 'pdf' }, opts(run))).rejects.toThrow(/was stopped/);
    expect(pipe).toMatch(/^\/tmp\/OSL_PIPE_\d+_SingleOfficeIPC_[0-9a-f]+$/);
    expect(existsSync(pipe)).toBe(false);
  });

  it.each([
    [{ weavon: { missing: true, code: null } }, 'docx', /Weavon is not installed/],
    [{ weavon: { code: 64, stderr: 'warning: something\nerror: cannot parse YAML front matter\nmore detail' } }, 'docx', /Weavon could not convert .*report\.md: error: cannot parse YAML front matter$/],
    [{ weavon: { timedOut: true, code: null, signal: 'SIGKILL' } }, 'docx', /Weavon took longer than 5 s/],
    [{ soffice: { missing: true, code: null } }, 'pdf', /LibreOffice is not installed/],
    [{ soffice: { timedOut: true, code: null, signal: 'SIGKILL' } }, 'pdf', /LibreOffice took longer than 5 s to make the PDF and was stopped/],
    [{ soffice: { code: 1, stderr: 'Error: source file could not be loaded' } }, 'pdf', /LibreOffice could not make the PDF: Error: source file could not be loaded/],
  ])('reports %j on one line, and cleans up', async (fail, to, message) => {
    const input = join(dir, 'report.md');
    writeFileSync(input, AR);
    const f = fakeRunner(fail as Parameters<typeof fakeRunner>[0]);
    const err = await convert({ input, to: to as 'docx' | 'pdf' }, opts(f.run)).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(DocError);
    expect((err as Error).message).toMatch(message);
    expect((err as Error).message).not.toContain('\n');
    expect(readdirSync(work)).toEqual([]);
    expect(existsSync(join(dir, `report.${to}`))).toBe(false);
  });

  it('refuses inputs it cannot use', async () => {
    const f = fakeRunner();
    await expect(convert({ input: join(dir, 'missing.md'), to: 'docx' }, opts(f.run))).rejects.toThrow(/missing\.md does not exist/);
    await expect(convert({ input: dir, to: 'docx' }, opts(f.run))).rejects.toThrow(/is not a file/);
    writeFileSync(join(dir, 'empty.md'), '  \n');
    await expect(convert({ input: join(dir, 'empty.md'), to: 'docx' }, opts(f.run))).rejects.toThrow(/empty\.md is empty/);
    writeFileSync(join(dir, 'a.docx'), EN);
    await expect(convert({ input: join(dir, 'a.docx'), to: 'docx' }, opts(f.run))).rejects.toThrow(/would replace the input/);
    writeFileSync(join(dir, 'b.md'), EN);
    await expect(convert({ input: join(dir, 'b.md'), to: 'docx', output: join(dir, 'nope', 'b.docx') }, opts(f.run))).rejects.toThrow(/folder .*nope does not exist/);
    await expect(convert({ input: join(dir, 'b.md'), to: 'docx' }, { ...opts(f.run), referenceDir: join(dir, 'none') })).rejects.toThrow(/English reference document is missing/);
    if (process.getuid?.() !== 0) {
      const locked = join(dir, 'locked');
      mkdirSync(locked, { mode: 0o555 });
      await expect(convert({ input: join(dir, 'b.md'), to: 'docx', output: join(locked, 'b.docx') }, opts(f.run))).rejects.toThrow(/cannot write to the folder .*locked; give another place with -o/);
    }
    expect(f.calls).toEqual([]);
  });
});

describe('convert to a web page', () => {
  it('runs Weavon to standalone HTML with Labib\'s template, both filters, the pictures embedded, offline', async () => {
    const input = join(dir, 'تقرير.md');
    writeFileSync(input, AR);
    const f = fakeRunner();
    // a web page needs no Word reference document
    const out = await convert({ input, to: 'html' }, { ...opts(f.run), referenceDir: join(dir, 'none') });
    expect(out).toBe(join(dir, 'تقرير.html'));
    expect(f.calls).toHaveLength(1);
    const args = f.calls[0]!.args;
    expect(args).toEqual(expect.arrayContaining(['--from=markdown', '--to=html5', '--standalone', '--embed-resources', '--offline', '-M', 'lang=ar', 'dir=rtl']));
    expect(argOf(args, '--template')).toMatch(/templates\/labib\.html$/);
    expect(existsSync(argOf(args, '--template')!)).toBe(true);
    const filters = args.filter(a => a.startsWith('--lua-filter=')).map(a => a.split('/').pop());
    expect(filters).toEqual(['labib-direction.lua', 'labib-html.lua']);
    expect(argOf(args, '--reference-doc')).toBeUndefined();
    // table alignment made logical
    expect(readFileSync(out, 'utf8')).toContain('<th style="text-align: end;">المبلغ</th><td style="text-align: start;">');
    expect(readdirSync(work)).toEqual([]);
  });

  it('says plain en for an English page', async () => {
    const input = join(dir, 'notes.md');
    writeFileSync(input, EN);
    const f = fakeRunner();
    await convert({ input, to: 'html', output: join(dir, 'page') }, opts(f.run));
    expect(f.calls[0]!.args).toEqual(expect.arrayContaining(['lang=en', 'dir=ltr']));
    expect(argOf(f.calls[0]!.args, '--output')).toMatch(/page\.html$/);
    expect(existsSync(join(dir, 'page.html'))).toBe(true);
  });

  it('says so when the template or the page filter is missing', async () => {
    const input = join(dir, 'notes.md');
    writeFileSync(input, EN);
    const f = fakeRunner();
    await expect(convert({ input, to: 'html' }, { ...opts(f.run), template: join(dir, 'none.html') })).rejects.toThrow(/web page template is missing/);
    await expect(convert({ input, to: 'html' }, { ...opts(f.run), htmlFilter: join(dir, 'none.lua') })).rejects.toThrow(/web page filter for Weavon is missing/);
    expect(f.calls).toEqual([]);
  });
});

describe('logicalAlign', () => {
  it('turns a cell\'s left and right into start and end, and leaves everything else', () => {
    expect(logicalAlign('<td style="text-align: right;">1</td><th style="text-align: left;">a</th><td style="text-align: center;">c</td>'))
      .toBe('<td style="text-align: end;">1</td><th style="text-align: start;">a</th><td style="text-align: center;">c</td>');
    expect(logicalAlign('<p style="text-align: right;">right</p>')).toBe('<p style="text-align: right;">right</p>');
  });
});

describe('read', () => {
  const file = (name: string, data: string | Buffer = 'PK') => { const p = join(dir, name); writeFileSync(p, data); return p; };
  const noPdftotext = { hasProgram: () => false };

  it.each([
    ['report.docx', 'docx'], ['عرض.pptx', 'pptx'], ['Budget.XLSX', 'xlsx'], ['a.odt', 'odt'], ['a.rtf', 'rtf'],
    ['a.epub', 'epub'], ['page.htm', 'html'], ['a.csv', 'csv'], ['a.tsv', 'tsv'],
  ])('reads %s as %s into GitHub Markdown with the reading filter, offline', async (name, from) => {
    const f = fakeRunner();
    const text = await read({ input: file(name) }, opts(f.run));
    expect(text).toBe('## Slide 1: عنوان\n\nنص الشريحة.');
    const args = f.calls[0]!.args;
    expect(args).toEqual(expect.arrayContaining([`--from=${from}`, '--to=gfm-raw_html', '--wrap=none', '--offline']));
    expect(argOf(args, '--lua-filter')).toMatch(/filters\/labib-read\.lua$/);
    expect(existsSync(argOf(args, '--lua-filter')!)).toBe(true);
    expect(f.calls[0]!.o.cwd).not.toBe(dir);
    expect(readdirSync(work)).toEqual([]);
  });

  it('keeps Arabic exactly as Weavon gave it', async () => {
    const md = '# تقرير\n\nقُلْ هُوَ اللَّهُ أَحَدٌ، والإدارة لا تألو جهدًا.\n\n| المنطقة | المبيعات |\n|---|---|\n| الرياض | 1,250,000 |\n';
    const text = await read({ input: file('a.docx') }, opts(fakeRunner({ markdown: md }).run));
    expect(text).toBe(md.trimEnd());
  });

  it('writes to -o, adding .md when the name has no extension', async () => {
    const f = fakeRunner();
    const out = await read({ input: file('a.docx'), output: join(dir, 'notes') }, opts(f.run));
    expect(out).toBe(join(dir, 'notes.md'));
    expect(readFileSync(out, 'utf8')).toBe('## Slide 1: عنوان\n\nنص الشريحة.\n');
    expect(readdirSync(work)).toEqual([]);
  });

  it('refuses a PDF without running anything, suggesting pdftotext only where it is installed', async () => {
    const f = fakeRunner();
    const without = await read({ input: file('scan.pdf', '%PDF-1.7') }, { ...opts(f.run), ...noPdftotext }).catch((e: unknown) => e);
    expect(without).toBeInstanceOf(DocError);
    expect((without as Error).message).toBe('labib-doc read does not read PDFs: Weavon gives their Arabic in reverse order; ask for the Word or PowerPoint file it was made from');
    const withIt = await read({ input: join(dir, 'Scan.PDF') }, { ...opts(f.run), hasProgram: (c: string) => c === 'pdftotext' }).catch((e: unknown) => e);
    expect((withIt as Error).message).toMatch(/^labib-doc read does not read PDFs: Weavon gives their Arabic in reverse order; for its text, run pdftotext -layout ".*Scan\.PDF" - and check the Arabic against the page$/);
    expect(f.calls).toEqual([]);
  });

  it('refuses a file over the size limit before running Weavon', async () => {
    const f = fakeRunner();
    const big = file('big.xlsx', Buffer.alloc(3 * 1024 * 1024));
    await expect(read({ input: big }, { ...opts(f.run), maxReadBytes: 2 * 1024 * 1024 })).rejects.toThrow(/big\.xlsx is 3\.0 MB; labib-doc read takes files up to 2\.0 MB$/);
    expect(f.calls).toEqual([]);
  });

  it('stops Weavon at the time limit and says the file may be too large', async () => {
    const f = fakeRunner({ weavon: { timedOut: true, code: null, signal: 'SIGKILL' } });
    await expect(read({ input: file('a.xlsx') }, opts(f.run))).rejects.toThrow(/Weavon took longer than 5 s to read .*a\.xlsx and was stopped; the file may be too large to read whole$/);
    expect(f.calls[0]!.o.timeoutMs).toBe(5_000);
    expect(readdirSync(work)).toEqual([]);
  });

  it('will not print a text over the print limit, and points to -o', async () => {
    const f = fakeRunner({ markdown: 'ب'.repeat(2000) });
    await expect(read({ input: file('a.docx') }, { ...opts(f.run), maxPrintBytes: 1000 })).rejects.toThrow(/too long to print; write it to a file with -o <name>\.md and read that in parts$/);
    const out = await read({ input: file('b.docx'), output: join(dir, 'b.md') }, { ...opts(f.run), maxPrintBytes: 1000 });
    expect(readFileSync(out, 'utf8')).toHaveLength(2001);
  });

  it.each([
    ['old.doc', /takes the newer \.docx, not \.doc; ask for the file saved as \.docx/],
    ['old.XLS', /takes the newer \.xlsx, not \.xls/],
    ['notes.md', /notes\.md is already text; read it as it is/],
    ['photo.png', /cannot read \.png files; it reads \.docx, \.pptx, \.xlsx, \.odt, \.rtf, \.epub, \.html, \.csv and \.tsv$/],
    ['README', /cannot read .*README \(it has no extension\)/],
  ])('refuses %s with a usable one-line message', async (name, message) => {
    const f = fakeRunner();
    const err = await read({ input: file(name) }, opts(f.run)).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(DocError);
    expect((err as Error).message).toMatch(message);
    expect((err as Error).message).not.toContain('\n');
    expect(f.calls).toEqual([]);
  });

  it('refuses inputs and outputs it cannot use', async () => {
    const f = fakeRunner();
    await expect(read({ input: join(dir, 'missing.docx') }, opts(f.run))).rejects.toThrow(/missing\.docx does not exist/);
    await expect(read({ input: file('empty.docx', '') }, opts(f.run))).rejects.toThrow(/empty\.docx is empty/);
    await expect(read({ input: file('a.docx'), output: join(dir, 'a.docx') }, opts(f.run))).rejects.toThrow(/would replace the input/);
    await expect(read({ input: file('a.docx'), output: join(dir, 'nope', 'a.md') }, opts(f.run))).rejects.toThrow(/folder .*nope does not exist/);
    await expect(read({ input: file('a.docx') }, { ...opts(f.run), readFilter: join(dir, 'none.lua') })).rejects.toThrow(/reading filter for Weavon is missing/);
    expect(f.calls).toEqual([]);
  });

  it.each([
    [{ weavon: { missing: true, code: null } }, /Weavon is not installed/],
    [{ weavon: { code: 1, stderr: 'warning: x\nCould not find document part' } }, /Weavon could not read .*a\.docx: Could not find document part$/],
    [{ markdown: '\n  \n' }, /found no text in .*a\.docx \(it may hold only pictures\)/],
  ])('reports %j on one line, and cleans up', async (fail, message) => {
    const f = fakeRunner(fail as Parameters<typeof fakeRunner>[0]);
    const err = await read({ input: file('a.docx') }, opts(f.run)).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(DocError);
    expect((err as Error).message).toMatch(message);
    expect((err as Error).message).not.toContain('\n');
    expect(readdirSync(work)).toEqual([]);
  });

  it('says how many pictures and charts of a workbook it did not read', async () => {
    const book = file('book.xlsx', writeZip([['xl/workbook.xml', '<w/>'], ['xl/media/image1.png', 'x'], ['xl/media/image2.png', 'x'], ['xl/charts/chart1.xml', '<c/>']]));
    expect(unreadNote(book, 'xlsx')).toBe('\n\n*(This workbook also has 2 pictures and 1 chart, not read.)*');
    const text = await read({ input: book }, opts(fakeRunner({ markdown: '## Sheet 1: الميزانية\n' }).run));
    expect(text).toBe('## Sheet 1: الميزانية\n\n*(This workbook also has 2 pictures and 1 chart, not read.)*');
    const deck = file('d.pptx', writeZip([['ppt/media/image1.png', 'x'], ['ppt/charts/chart3.xml', '<c/>']]));
    // a deck's pictures are marked where they stand (the filter); only its chart is counted
    expect(unreadNote(deck, 'pptx')).toBe('\n\n*(This deck also has 1 chart, not read.)*');
    expect(unreadNote(file('plain.docx', writeZip([['word/document.xml', '<w/>']])), 'docx')).toBe('');
    expect(unreadNote(file('x.csv', 'a,b'), 'csv')).toBe('');
    expect(unreadNote(file('broken.xlsx', 'not a zip'), 'xlsx')).toBe('');
  });
});

describe('officePipes', () => {
  it('names the socket LibreOffice leaves for a profile (as seen on the cloud computer image)', () => {
    expect(officePipes('file:///tmp/w/profile', 1000)).toEqual([
      '/tmp/OSL_PIPE_1000_SingleOfficeIPC_b3aa4232f421ce7bbe86939812fe1629',
      '/var/tmp/OSL_PIPE_1000_SingleOfficeIPC_b3aa4232f421ce7bbe86939812fe1629',
    ]);
  });
});

describe('main', () => {
  it('prints the file it wrote and exits 0', async () => {
    const input = join(dir, 'notes.md');
    writeFileSync(input, EN);
    const out: string[] = [];
    const code = await main([input, '--to', 'docx'], { ...opts(fakeRunner().run), out: s => out.push(s), err: s => out.push(`ERR ${s}`) });
    expect(code).toBe(0);
    expect(out).toEqual([join(dir, 'notes.docx')]);
  });

  it('prints one labib-doc: line on a mistake, exit 2 for usage and 1 for a failed conversion', async () => {
    const err: string[] = [];
    expect(await main(['notes.md', '--to', 'xlsx'], { err: s => err.push(s), out: () => {} })).toBe(2);
    expect(err).toEqual(['labib-doc: cannot make "xlsx"; use --to docx, --to pdf, --to pptx or --to html']);
    err.length = 0;
    expect(await main([join(dir, 'missing.md'), '--to', 'pdf'], { err: s => err.push(s), out: () => {} })).toBe(1);
    expect(err).toHaveLength(1);
    expect(err[0]).toMatch(/^labib-doc: .*missing\.md does not exist$/);
  });

  it('prints what it read, or the file it wrote', async () => {
    const input = join(dir, 'deck.pptx');
    writeFileSync(input, 'PK');
    const out: string[] = [];
    const o = { ...opts(fakeRunner().run), out: (s: string) => out.push(s), err: (s: string) => out.push(`ERR ${s}`) };
    expect(await main(['read', input], o)).toBe(0);
    expect(out).toEqual(['## Slide 1: عنوان\n\nنص الشريحة.']);
    out.length = 0;
    expect(await main(['read', input, '-o', join(dir, 'deck.md')], o)).toBe(0);
    expect(out).toEqual([join(dir, 'deck.md')]);
  });

  it('refuses a PDF with one line and exit 1', async () => {
    const err: string[] = [];
    expect(await main(['read', join(dir, 'scan.pdf')], { err: s => err.push(s), out: () => {}, hasProgram: () => false })).toBe(1);
    expect(err).toEqual(['labib-doc: labib-doc read does not read PDFs: Weavon gives their Arabic in reverse order; ask for the Word or PowerPoint file it was made from']);
  });

  it('prints the usage for --help', async () => {
    const out: string[] = [];
    expect(await main(['--help'], { out: s => out.push(s) })).toBe(0);
    expect(out[0]).toMatch(/^Usage: labib-doc <input\.md> --to docx\|pdf\|pptx\|html/);
    expect(out[0]).toContain('labib-doc read <file>');
    expect(out[0]).toContain('::: {dir=ltr lang=en}');
  });
});
