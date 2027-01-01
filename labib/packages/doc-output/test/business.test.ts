import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { businessDocx, businessNote, money, picture, readBusiness, sums } from '../src/business.mjs';
import { main, USAGE } from '../src/cli.mjs';
import { readZip } from '../src/zip.mjs';

const REFERENCE = join(dirname(fileURLToPath(import.meta.url)), '..', 'reference');
const reference = (lang: string) => readFileSync(join(REFERENCE, `labib-${lang}.docx`));
const quote = (o: object = {}) => readBusiness(JSON.stringify({
  design: 'quotation', number: 'Q-1', date: '2027-01-05', until: '2027-01-20', from: { name: 'شركة واحة', vat: '310123456700003', phone: '+966 11 234 5678' }, to: 'مؤسسة النخيل',
  items: [{ title: 'تصميم', qty: 1, price: 8500 }, { title: 'تدريب', qty: 6, unit: 'ساعة', price: '350' }], ...o,
}));
const xml = (b: ReturnType<typeof quote>, name = 'word/document.xml') => readZip(businessDocx(b, reference(b.lang))).get(name)!.toString('utf8');
const words = (x: string) => x.replace(/<\/w:p>/g, '\n').replace(/<[^>]+>/g, '').replace(/\u200E/g, '');

describe('the sums', () => {
  it('adds the lines, takes the discount off and puts VAT on what is left, in halalas', () => {
    expect(sums(quote({ discount: '5%' }))).toEqual({ lines: [850000, 210000], sub: 1060000, discount: 53000, net: 1007000, vat: 151050, total: 1158050 });
    expect(sums(quote({ discount: 600, vat: 0 }))).toMatchObject({ net: 1000000, vat: 0, total: 1000000 });
  });

  it('takes VAT out of prices that include it, and the parts add up to the total', () => {
    const s = sums(quote({ items: [{ title: 'a', price: 99.99 }], pricesIncludeVat: true }));
    expect(s).toMatchObject({ total: 9999, net: 8695, vat: 1304 });
  });

  it('rounds a half up, also where the computer stores it a hair below', () => {
    expect(sums(quote({ items: [{ title: 'a', qty: 1, price: 1.005 }], vat: 0 })).total).toBe(101);
    expect(money(123456789)).toBe('1,234,567.89');
    expect(money(5)).toBe('0.05');
  });

  it('says no total when a price is missing, and refuses a discount larger than the items', () => {
    expect(sums(quote({ items: [{ title: 'a', price: 10 }, { title: 'b' }] })).total).toBeUndefined();
    expect(() => sums(quote({ discount: 99999 }))).toThrow(/larger than the items/);
  });
});

describe('reading the JSON', () => {
  it('takes Arabic digits and thousands commas, and says what is wrong in plain words', () => {
    expect(quote({ items: [{ title: 'a', qty: '٢', price: '١٬٢٥٠' }] }).items[0]).toMatchObject({ qty: 2, price: 1250 });
    expect(() => quote({ items: [{ title: 'a', price: 'about 500' }] })).toThrow(/"price" of item 1 is not a number/);
    expect(() => quote({ items: [{ title: 'a', price: '1,2' }] })).toThrow(/not a number/);
    expect(() => quote({ items: [] })).toThrow(/"items" is empty/);
    expect(() => quote({ total: 5 })).toThrow(/unknown field total/);
    expect(() => readBusiness('{oops')).toThrow(/JSON can't be read/);
    expect(() => readBusiness('{"design":"poster"}')).toThrow(/quotation, invoice, letter/);
  });

  it('takes the language from the words unless it is said', () => {
    expect(quote().lang).toBe('ar');
    expect(quote({ lang: 'en' }).lang).toBe('en');
  });
});

describe('the Word file', () => {
  it('lays an Arabic quotation out right to left, with its sums and the phone number in order', () => {
    const doc = xml(quote());
    expect(doc).not.toMatch(/<w:tblPr>(?!<w:bidiVisual\/>)/);
    expect(doc).toContain('\u200E+966 11 234 5678\u200E');
    expect(words(doc)).toMatch(/عرض سعر[\s\S]*مقدم إلى[\s\S]*12,190\.00/);
    expect(words(doc)).not.toContain('[يحتاج تأكيد]');
    // no tanween in Labib's own words
    expect(words(doc)).not.toMatch(/[\u064B-\u064D]/);
  });

  it('marks what was not given instead of making it up', () => {
    const b = readBusiness(JSON.stringify({ design: 'quotation', lang: 'en', to: 'Palm', items: [{ title: 'Photos', qty: 20 }] }));
    expect(words(xml(b)).match(/\[to confirm\]/g)!.length).toBeGreaterThanOrEqual(8);
    expect(businessNote(b)).toMatch(/No total yet.*from\.name, date, until, from\.vat, the price of item 1/);
  });

  it('keeps every part valid: text escaped, the parts it names present, one of each content type', () => {
    const b = quote({ subject: 'A & B <x> "y"', from: { name: 'شركة & أبناؤه' } });
    const parts = readZip(businessDocx(b, reference('ar')));
    expect(parts.get('word/document.xml')!.toString()).toContain('A &amp; B &lt;x&gt; &quot;y&quot;');
    for (const [, t] of parts.get('word/_rels/document.xml.rels')!.toString().matchAll(/Target="([^"]+)"/g)) expect(parts.has(`word/${t}`)).toBe(true);
    for (const [name, data] of parts) {
      if (!name.endsWith('.xml')) continue;
      // every element that opens closes
      const open = [...data.toString().matchAll(/<(\/?)([\w:]+)[^>]*?(\/?)>/g)].reduce((n, m) => n + (m[1] ? -1 : m[3] ? 0 : 1), 0);
      expect(open, name).toBe(0);
    }
  });

  it('writes a letter with its greeting once, and an invoice says it is not an electronic tax invoice', () => {
    const l = (body: string[]) => words(xml(readBusiness(JSON.stringify({ design: 'letter', from: 'واحة', to: 'النخيل', subject: 'تمديد', body }))));
    expect(l(['نود إفادتكم.']).match(/السلام عليكم/g)).toHaveLength(1);
    expect(l(['السلام عليكم ورحمة الله', 'نود إفادتكم.']).match(/السلام عليكم/g)).toHaveLength(1);
    expect(businessNote(quote({ design: 'invoice' }))).toMatch(/not an electronic tax invoice/);
  });

  it('puts a logo in, and refuses a file that is not a picture', () => {
    const png = Buffer.alloc(33);
    png.writeUInt32BE(0x89504E47, 0); png.writeUInt32BE(300, 16); png.writeUInt32BE(100, 20);
    const logo = picture(png);
    expect(logo).toMatchObject({ ext: 'png', width: 300, height: 100 });
    const parts = readZip(businessDocx(quote(), reference('ar'), logo));
    expect(parts.get('word/media/logo.png')).toEqual(png);
    expect(parts.get('[Content_Types].xml')!.toString()).toContain('Extension="png"');
    expect(() => picture(Buffer.from('<svg/>'))).toThrow(/PNG or a JPEG/);
  });
});

describe('labib-doc <file.json>', () => {
  let dir: string;
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'labib-business-')); mkdirSync(join(dir, 'tmp')); });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));
  const go = async (json: object, ...args: string[]) => {
    const file = join(dir, 'q.json');
    writeFileSync(file, JSON.stringify(json));
    const said: string[] = [];
    const code = await main([file, ...args], { tmpDir: join(dir, 'tmp'), out: (s: string) => said.push(s), err: (s: string) => said.push(s), run: async () => { throw new Error('no program should run for a Word file'); } });
    return { code, said: said.join('\n') };
  };

  it('makes the Word file with no other program, and says the total', async () => {
    const r = await go({ design: 'quotation', from: { name: 'A', vat: '1' }, to: 'B', date: 'd', until: 'u', items: [{ title: 'x', price: 100 }] }, '--to', 'docx');
    expect(r).toMatchObject({ code: 0, said: expect.stringContaining('Total 115.00 SAR, of it VAT 15.00.') });
    expect(readZip(readFileSync(join(dir, 'q.docx'))).has('word/footer1.xml')).toBe(true);
  });

  it('says a mistake in one line, and only makes Word and PDF', async () => {
    expect(await go({ design: 'quotation', items: [{ price: 5 }] }, '--to', 'docx')).toMatchObject({ code: 1, said: expect.stringMatching(/^labib-doc: item 1 has no "title"/) });
    expect(await go({ design: 'letter', body: ['x'] }, '--to', 'pptx')).toMatchObject({ code: 2 });
    expect(USAGE).toContain('"design": "quotation"');
  });
});
