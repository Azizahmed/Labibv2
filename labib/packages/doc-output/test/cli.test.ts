import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { convert, detectLang, DocError, main, officePipes, parseArgs } from '../src/cli.mjs';
import { readZip, writeZip } from '../src/zip.mjs';

type Call = { cmd: string; args: string[]; o: { cwd?: string; env?: NodeJS.ProcessEnv; timeoutMs: number } };
type Result = { code: number | null; signal: NodeJS.Signals | null; stderr: string; timedOut: boolean; missing: boolean };
const ok: Result = { code: 0, signal: null, stderr: '', timedOut: false, missing: false };

const argOf = (args: string[], name: string): string | undefined => args.find(a => a.startsWith(`${name}=`))?.slice(name.length + 1);

/** a stand-in for Weavon and LibreOffice: records the calls and writes what the real ones would */
function fakeRunner(o: { weavon?: Partial<Result>; soffice?: Partial<Result>; document?: string; slide?: string } = {}) {
  const calls: Call[] = [];
  const run = async (cmd: string, args: string[], opts: Call['o']): Promise<Result> => {
    calls.push({ cmd, args, o: opts });
    if (cmd === 'weavon') {
      const r = { ...ok, ...o.weavon };
      if (r.code === 0 && !r.missing && !r.timedOut && args.includes('--to=pptx')) {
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
    [['notes.md'], /say what to make: --to docx \(Word\), --to pdf or --to pptx \(PowerPoint\)/],
    [['notes.md', '-o', 'notes.txt'], /say what to make/],
    [['notes.md', '--to', 'xlsx'], /cannot make "xlsx"; use --to docx, --to pdf or --to pptx/],
    [['notes.md', '--to', 'pptx', '-o', 'x.pdf'], /ends in \.pdf but --to is pptx/],
    [['notes.md', '--to', 'html'], /cannot make "html"/],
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
    expect(err).toEqual(['labib-doc: cannot make "xlsx"; use --to docx, --to pdf or --to pptx']);
    err.length = 0;
    expect(await main([join(dir, 'missing.md'), '--to', 'pdf'], { err: s => err.push(s), out: () => {} })).toBe(1);
    expect(err).toHaveLength(1);
    expect(err[0]).toMatch(/^labib-doc: .*missing\.md does not exist$/);
  });

  it('prints the usage for --help', async () => {
    const out: string[] = [];
    expect(await main(['--help'], { out: s => out.push(s) })).toBe(0);
    expect(out[0]).toMatch(/^Usage: labib-doc <input\.md> --to docx\|pdf\|pptx/);
    expect(out[0]).toContain('::: {dir=ltr lang=en}');
  });
});
