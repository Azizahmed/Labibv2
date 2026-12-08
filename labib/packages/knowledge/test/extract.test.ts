import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { extractFile, isSecretName, pdfPages, type Run } from '../src/extract';
import { readDocx, readPptx, readXlsx } from '../src/extract/office';
import { readHtml, readRtf } from '../src/extract/markup';

/** labib-doc's own fixtures: the Word, PowerPoint and Excel files its golden test reads with Weavon */
const READ = resolve(__dirname, '../../doc-output/test/fixtures/read');
const fixture = (n: string) => readFileSync(join(READ, n));
const expected = (n: string) => JSON.parse(readFileSync(join(READ, `${n}.expected.json`), 'utf8')) as { contains?: string[]; order?: string[] };

describe('the desktop app\'s readers give what labib-doc read gives', () => {
  it.each([['report-ar.docx', readDocx], ['report-en.docx', readDocx], ['mixed.docx', readDocx], ['deck-ar.pptx', readPptx], ['deck-en.pptx', readPptx], ['budget-ar.xlsx', readXlsx], ['budget-en.xlsx', readXlsx]] as const)('%s', (name, read) => {
    const text = read(fixture(name)).text;
    const exp = expected(name.replace(/\.\w+$/, ''));
    for (const s of exp.contains ?? []) if (!/image, not read|also has/.test(s)) expect(text, s).toContain(s.replace(/\|-+/g, '| ---').replace(/-+\|/g, '--- |').replace(/\s{2,}/g, ' '));
    let at = -1;
    for (const s of exp.order ?? []) { const i = text.indexOf(s, at + 1); expect(i, s).toBeGreaterThan(at); at = i; }
  });
  it('Word: headings by style, lists, tables as pipe tables, pictures named', () => {
    const t = readDocx(fixture('report-ar.docx')).text;
    expect(t).toMatch(/^# تقرير المبيعات للربع الثالث/);
    expect(t).toContain('## المبيعات حسب المنطقة');
    expect(t).toContain('- رفع رضا العملاء إلى ٩٠٪');
    expect(t).toContain('| الرياض | 1,250,000 | 12% |');
    expect(t).toContain('(image, not read)');
  });
  it('PowerPoint: "Slide N: Title", tables, in the deck\'s order', () => {
    const t = readPptx(fixture('deck-ar.pptx')).text;
    expect(t.indexOf('## Slide 1: تقرير المبيعات')).toBeLessThan(t.indexOf('## Slide 3: المبيعات حسب المنطقة'));
    expect(t).toContain('| المنطقة | المبيعات (ريال) | النمو |\n| --- | --- | --- |\n| الرياض |');
  });
  it('Excel: "Sheet N: Name", whole numbers whole', () => {
    const t = readXlsx(fixture('budget-ar.xlsx')).text;
    expect(t).toContain('## Sheet 1: الميزانية');
    expect(t).toContain('| الاستضافة | 12500 | 1 | لا تشمل النسخ الاحتياطي |');
  });
});

describe('HTML and RTF', () => {
  it('HTML: headings, paragraphs, tables; scripts and styles dropped', () => {
    const t = readHtml('<html><head><title>x</title><style>p{}</style></head><body><h1>سياسة &amp; إجراءات</h1><p>نص<br>ثانٍ</p><script>alert(1)</script><table><tr><th>A</th><th>B</th></tr><tr><td>1</td><td>2</td></tr></table></body></html>').text;
    expect(t).toBe('# سياسة & إجراءات\n\nنص\n\nثانٍ\n\n| A | B |\n| --- | --- |\n| 1 | 2 |');
  });
  it('RTF: Arabic in code page 1256 and \\u escapes, paragraphs, no font table', () => {
    const rtf = '{\\rtf1\\ansi\\ansicpg1256{\\fonttbl{\\f0 Arial;}}\\f0 \\\'e3\\\'d1\\\'cd\\\'c8\\\'c7\\par \\u1587?\\u1604?\\u1575?\\u1605? world\\par}';
    expect(readRtf(rtf).text).toBe('مرحبا\n\nسلام world');
  });
});

describe('extractFile', () => {
  const dir = mkdtempSync(join(tmpdir(), 'knowledge-x-'));
  const put = (name: string, data: string | Buffer) => { const p = join(dir, name); writeFileSync(p, data); return p; };

  it('never reads a secret\'s kind of file, nor one that holds a private key', async () => {
    for (const n of ['.env', '.env.local', 'prod.env', 'server.key', 'cert.pem', 'id_rsa', 'credentials.json', 'vault.json']) expect(isSecretName(n), n).toBe(true);
    for (const n of ['budget.xlsx', 'environment.md', 'keynote.pptx', 'keys-to-success.docx']) expect(isSecretName(n), n).toBe(false);
    expect((await extractFile(put('.env', 'TOKEN=sk-test-0000'), '.env', { extractor: 'desktop' })).status).toBe('blocked');
    expect((await extractFile(put('notes.txt', '-----BEGIN RSA PRIVATE KEY-----\nAAAA'), 'notes.txt', { extractor: 'desktop' })).status).toBe('blocked');
    expect((await extractFile(put('x.txt', 'hi'), 'x.txt', { extractor: 'desktop' }))).toMatchObject({ status: 'ready' });
    expect((await extractFile(join(dir, 'vault-keys', 'a.txt'), 'a.txt', { extractor: 'desktop' })).status).toBe('blocked');
  });
  it('text files as they are; binary as not searchable; pictures as image-only', async () => {
    expect(await extractFile(put('a.md', '\uFEFF# T\nx'), 'a.md', { extractor: 'desktop' })).toMatchObject({ status: 'ready', kind: 'markdown', text: '# T\nx' });
    expect(await extractFile(put('a.csv', 'a,b\n1,2'), 'a.csv', { extractor: 'desktop' })).toMatchObject({ status: 'ready', kind: 'csv' });
    expect(await extractFile(put('a.json', '{"a":1}'), 'a.json', { extractor: 'desktop' })).toMatchObject({ status: 'ready', kind: 'code' });
    expect((await extractFile(put('bin.txt', Buffer.from([1, 0, 2, 3])), 'bin.txt', { extractor: 'desktop' })).status).toBe('unsupported');
    expect((await extractFile(put('p.png', 'x'), 'p.png', { extractor: 'desktop' })).status).toBe('image_only');
    expect((await extractFile(put('a.zip', 'x'), 'a.zip', { extractor: 'desktop' })).status).toBe('unsupported');
  });
  it('a PDF is not searchable on the desktop app (no reader there passed the Arabic test)', async () => {
    expect(await extractFile(put('a.pdf', '%PDF-1.4'), 'a.pdf', { extractor: 'desktop' })).toMatchObject({ status: 'unsupported' });
  });
  it('the cloud computer reads Office files with labib-doc read, as the agents\' user, from a copy', async () => {
    const calls: { cmd: string; args: string[] }[] = [];
    const owned: string[] = [];
    const run: Run = async (cmd, args) => {
      calls.push({ cmd, args });
      expect(readFileSync(args[1]!).equals(fixture('report-en.docx'))).toBe(true);
      writeFileSync(args[3]!, '# From Weavon\n\nText');
      return { code: 0, stdout: '', stderr: '' };
    };
    const p = put('r.docx', fixture('report-en.docx'));
    const x = await extractFile(p, 'Report.docx', { extractor: 'cloud', run, own: (f) => owned.push(f) });
    expect(x).toMatchObject({ status: 'ready', via: 'labib-doc', text: '# From Weavon\n\nText' });
    expect(calls[0]!.cmd).toBe('labib-doc');
    expect(calls[0]!.args.slice(0, 1)).toEqual(['read']);
    expect(calls[0]!.args[1]).toMatch(/input\.docx$/);
    expect(owned.length).toBe(2);
  });
  it('and falls back to its own readers where labib-doc isn\'t installed', async () => {
    const run: Run = async () => ({ code: null, stdout: '', stderr: '', missing: true });
    const x = await extractFile(put('r2.docx', fixture('report-en.docx')), 'r2.docx', { extractor: 'cloud', run });
    expect(x).toMatchObject({ status: 'ready', via: 'labib' });
  });
  it('the cloud computer reads PDFs with pdftotext, page by page; a scan is image-only', async () => {
    const text = '\u202Bسياسة الإجازات السنوية\u202C\nفقرة أولى من السياسة\f\u202Bالصفحة الثانية من الملف\u202C\n\f';
    const run: Run = async (cmd) => ({ code: 0, stdout: cmd === 'pdftotext' ? text : '', stderr: '' });
    const x = await extractFile(put('p.pdf', '%PDF'), 'p.pdf', { extractor: 'cloud', run });
    expect(x).toMatchObject({ status: 'ready', via: 'pdftotext' });
    expect(x.text).toBe('## Page 1\n\nسياسة الإجازات السنوية\nفقرة أولى من السياسة\n\n## Page 2\n\nالصفحة الثانية من الملف');
    const scan: Run = async () => ({ code: 0, stdout: '\f\f\f', stderr: '' });
    expect((await extractFile(put('s.pdf', '%PDF'), 's.pdf', { extractor: 'cloud', run: scan })).status).toBe('image_only');
    expect(pdfPages('a\fb').pages).toBe(2);
  });
});
