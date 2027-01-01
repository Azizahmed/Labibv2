// @ts-check
/**
 * Ready-made business documents: a quotation, an invoice or a letter, in Arabic or English. The agent gives what it
 * says as JSON; the look and the sums are made here, so every one comes out finished on the first try (the hands-on
 * review of 2027-01-01, #12: an agent spent twenty minutes drawing one quotation by hand, and its totals were its own).
 *
 * It writes a Word file with nothing but the package's own ZIP writer and the styles of Labib's reference document, so
 * it needs no Weavon; LibreOffice prints it to PDF like any other (cli.mjs). A price, a number or a name that wasn't
 * given is never made up: it shows as «[يحتاج تأكيد]», highlighted, and a total that depends on it does too.
 *
 * Money is counted in halalas (whole numbers), never in fractions of a riyal.
 */
import { readZip, writeZip } from './zip.mjs';

/** @typedef {'ar' | 'en'} Lang */
/** @typedef {'quotation' | 'invoice' | 'letter'} Design */
export const DESIGNS = /** @type {const} */ (['quotation', 'invoice', 'letter']);

/** a mistake in the JSON that the agent can fix */
export class BusinessError extends Error {}

/**
 * @typedef {{ name?: string, tagline?: string, person?: string, cr?: string, vat?: string, address?: string, phone?: string, email?: string, web?: string }} Party
 * @typedef {{ title: string, details?: string, unit?: string, qty: number, price?: number }} Item
 * @typedef {{
 *   design: Design, lang: Lang, number?: string, date?: string, until?: string, currency: string, color: string,
 *   from: Party, to: Party, subject?: string, intro?: string, items: Item[], discount?: number | string, vatRate: number,
 *   pricesIncludeVat: boolean, terms: string[], notes?: string, bank?: { name?: string, account?: string, iban?: string },
 *   body: string[], closing?: string, signer?: { name?: string, title?: string }, signatures: boolean, logo?: string,
 * }} Business
 * @typedef {{ lines: Array<number | undefined>, sub?: number, discount: number, net?: number, vat?: number, total?: number }} Sums
 * @typedef {{ data: Buffer, ext: 'png' | 'jpg', width: number, height: number }} Picture
 */

const WORDS = {
  ar: {
    quotation: 'عرض سعر', invoice: 'فاتورة', letter: 'خطاب', number: 'الرقم', date: 'التاريخ', until: 'صالح حتى', due: 'تاريخ الاستحقاق',
    to: 'مقدم إلى', billTo: 'فاتورة إلى', from: 'من', cr: 'السجل التجاري', vat: 'الرقم الضريبي', item: 'البند', qty: 'الكمية', price: 'سعر الوحدة', amount: 'المبلغ',
    sub: 'المجموع', subIncl: 'المجموع شامل الضريبة', discount: 'الخصم', net: 'الإجمالي قبل الضريبة', vatLine: 'ضريبة القيمة المضافة', vatInside: 'منها ضريبة القيمة المضافة', total: 'الإجمالي المستحق', totalQuote: 'الإجمالي',
    terms: 'الشروط', notes: 'ملاحظات', bank: 'التحويل البنكي', bankName: 'البنك', account: 'اسم الحساب', iban: 'الآيبان',
    accept: 'موافقة العميل', issuer: 'مقدم العرض', name: 'الاسم', signature: 'التوقيع', subject: 'الموضوع', page: 'صفحة', of: 'من',
    confirm: '[يحتاج تأكيد]', attn: 'عناية', colon: ':', greeting: 'السلام عليكم ورحمة الله وبركاته،', closing: 'وتفضلوا بقبول فائق الاحترام والتقدير،',
  },
  en: {
    quotation: 'Quotation', invoice: 'Invoice', letter: 'Letter', number: 'Number', date: 'Date', until: 'Valid until', due: 'Due date',
    to: 'Prepared for', billTo: 'Bill to', from: 'From', cr: 'CR', vat: 'VAT number', item: 'Item', qty: 'Qty', price: 'Unit price', amount: 'Amount',
    sub: 'Subtotal', subIncl: 'Subtotal including VAT', discount: 'Discount', net: 'Total before VAT', vatLine: 'VAT', vatInside: 'Of which VAT', total: 'Total due', totalQuote: 'Total',
    terms: 'Terms', notes: 'Notes', bank: 'Bank transfer', bankName: 'Bank', account: 'Account name', iban: 'IBAN',
    accept: 'Accepted by', issuer: 'Issued by', name: 'Name', signature: 'Signature', subject: 'Subject', page: 'Page', of: 'of',
    confirm: '[to confirm]', attn: 'Attention', colon: ':', greeting: '', closing: 'Sincerely,',
  },
};

// ------------------------------------------------------------------------------------------------------------ reading

/** @param {unknown} v @returns {string | undefined} */
const str = v => {
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  if (typeof v !== 'string') return undefined;
  // a control character would make the Word file unreadable
  const s = v.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '').trim();
  return s || undefined;
};
/** @param {unknown} v @returns {Record<string, unknown>} */
const obj = v => (v && typeof v === 'object' && !Array.isArray(v) ? /** @type {Record<string, unknown>} */ (v) : {});

/** Arabic-Indic digits and separators to the ones a number is read with @param {string} s */
const latin = s => s.replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 0x660)).replace(/٫/g, '.').replace(/٬/g, ',');

/**
 * A number the agent wrote as one, or as text ("1,250.50", «١٢٥٠»). Anything else is a mistake to say, not to guess at.
 * @param {unknown} v @param {string} where
 */
function num(v, where) {
  if (v === undefined || v === null || v === '') return undefined;
  const text = typeof v === 'string' ? latin(v).trim() : '';
  const n = typeof v === 'number' ? v : /^\d{1,3}(?:,\d{3})+(?:\.\d+)?$|^\d+(?:\.\d+)?$/.test(text) ? Number(text.replace(/,/g, '')) : NaN;
  if (!Number.isFinite(n) || n < 0) throw new BusinessError(`${where} is not a number: ${JSON.stringify(v)}`);
  return n;
}

/** @param {unknown} v @returns {Party} */
function party(v) {
  if (typeof v === 'string') return { name: str(v) };
  const o = obj(v);
  return { name: str(o.name), tagline: str(o.tagline), person: str(o.person), cr: str(o.cr), vat: str(o.vat), address: str(o.address), phone: str(o.phone), email: str(o.email), web: str(o.web) };
}

const KNOWN = new Set(['design', 'lang', 'number', 'date', 'until', 'due', 'currency', 'color', 'from', 'to', 'subject', 'intro', 'items', 'discount', 'vat',
  'pricesIncludeVat', 'terms', 'notes', 'bank', 'body', 'closing', 'signer', 'signatures', 'logo']);

/**
 * The JSON as the document it describes. What is missing stays missing (and shows as such); what is wrong is said.
 * @param {string} text @param {Lang} [lang]
 * @returns {Business}
 */
export function readBusiness(text, lang) {
  /** @type {unknown} */
  let raw;
  try { raw = JSON.parse(text.replace(/^\uFEFF/, '')); } catch (e) { throw new BusinessError(`the JSON can't be read: ${e instanceof Error ? e.message : String(e)}`); }
  const o = obj(raw);
  const design = /** @type {Design} */ (str(o.design));
  if (!DESIGNS.includes(design)) throw new BusinessError(`"design" must be one of ${DESIGNS.join(', ')}`);
  const unknown = Object.keys(o).filter(k => !KNOWN.has(k));
  if (unknown.length) throw new BusinessError(`unknown field${unknown.length > 1 ? 's' : ''} ${unknown.join(', ')}; the fields are ${[...KNOWN].join(', ')}`);
  const said = str(o.lang)?.toLowerCase().slice(0, 2);
  const l = lang ?? (said === 'ar' || said === 'en' ? said : /[\u0600-\u06FF]/.test(text) ? 'ar' : 'en');
  const items = Array.isArray(o.items) ? o.items.map((v, i) => {
    const it = obj(v);
    const title = str(it.title) ?? str(it.name);
    if (!title) throw new BusinessError(`item ${i + 1} has no "title"`);
    return { title, details: str(it.details), unit: str(it.unit), qty: num(it.qty, `the "qty" of item ${i + 1}`) ?? 1, price: num(it.price, `the "price" of item ${i + 1}`) };
  }) : [];
  if (design !== 'letter' && !items.length) throw new BusinessError('"items" is empty: give at least one, as { "title", "details", "qty", "price" }');
  const body = (Array.isArray(o.body) ? o.body : typeof o.body === 'string' ? o.body.split(/\n\s*\n/) : []).map(str).filter(x => x !== undefined);
  if (design === 'letter' && !body.length) throw new BusinessError('a letter needs a "body": its paragraphs, as a list of texts');
  const vatRate = o.vat === false ? 0 : num(o.vat, '"vat" (a percentage, 15 unless you say otherwise)') ?? 15;
  if (vatRate > 100) throw new BusinessError('"vat" is a percentage: 15 for 15%');
  const discount = typeof o.discount === 'string' && /%\s*$|٪\s*$/.test(o.discount)
    ? `${num(o.discount.replace(/[%٪]\s*$/, ''), '"discount"') ?? 0}%` : num(o.discount, '"discount" (an amount, or a percentage like "10%")');
  if (typeof discount === 'string' && Number(discount.slice(0, -1)) > 100) throw new BusinessError('"discount" is more than 100%');
  const color = (str(o.color) ?? '#1F2937').replace(/^#/, '').toUpperCase();
  if (!/^[0-9A-F]{6}$/.test(color)) throw new BusinessError('"color" must be like "#0F766E"');
  const terms = (Array.isArray(o.terms) ? o.terms : typeof o.terms === 'string' ? o.terms.split('\n') : []).map(str).filter(x => x !== undefined);
  const bank = obj(o.bank);
  const signer = typeof o.signer === 'string' ? { name: o.signer } : obj(o.signer);
  return {
    design, lang: l, number: str(o.number), date: str(o.date), until: str(o.until) ?? str(o.due), currency: str(o.currency) ?? 'SAR', color,
    from: party(o.from), to: party(o.to), subject: str(o.subject), intro: str(o.intro), items, discount, vatRate, pricesIncludeVat: o.pricesIncludeVat === true,
    terms, notes: str(o.notes), ...(o.bank ? { bank: { name: str(bank.name), account: str(bank.account), iban: str(bank.iban) } } : {}),
    body, closing: str(o.closing), ...(o.signer ? { signer: { name: str(signer.name), title: str(signer.title) } } : {}),
    signatures: o.signatures === undefined ? design === 'quotation' : o.signatures === true, logo: str(o.logo),
  };
}

// --------------------------------------------------------------------------------------------------------------- sums

/** halalas, rounded half up; the nudge undoes binary fractions (1.005 * 100 is 100.49999…) @param {number} riyals */
const halalas = riyals => Math.round(riyals * 100 + 1e-7);

/**
 * The sums. With a price missing, its line and everything after it is left unsaid rather than wrong.
 * @param {Pick<Business, 'items' | 'discount' | 'vatRate' | 'pricesIncludeVat'>} b
 * @returns {Sums}
 */
export function sums(b) {
  const lines = b.items.map(i => (i.price === undefined ? undefined : halalas(i.qty * i.price)));
  if (lines.includes(undefined)) return { lines, discount: 0 };
  const sub = lines.reduce((/** @type {number} */ a, x) => a + /** @type {number} */ (x), 0);
  const discount = typeof b.discount === 'string' ? Math.round(sub * Number(b.discount.slice(0, -1)) / 100) : halalas(b.discount ?? 0);
  if (discount > sub) throw new BusinessError('the discount is larger than the items together');
  const after = sub - discount;
  if (b.pricesIncludeVat) {
    const net = Math.round(after * 100 / (100 + b.vatRate));
    return { lines, sub, discount, net, vat: after - net, total: after };
  }
  const vat = Math.round(after * b.vatRate / 100);
  return { lines, sub, discount, net: after, vat, total: after + vat };
}

/** 1,250.00 @param {number} h halalas */
export const money = h => `${String(Math.floor(h / 100)).replace(/\B(?=(\d{3})+$)/g, ',')}.${String(h % 100).padStart(2, '0')}`;

/** a quantity as it is said: 3, 2.5 @param {number} n */
const quantity = n => String(Number(n.toFixed(3))).replace(/^\d+/, d => d.replace(/\B(?=(\d{3})+$)/g, ','));

// ------------------------------------------------------------------------------------------------------------- picture

/**
 * A PNG or JPEG logo with its size.
 * @param {Buffer} data @returns {Picture}
 */
export function picture(data) {
  if (data.length > 24 && data.readUInt32BE(0) === 0x89504E47) return { data, ext: 'png', width: data.readUInt32BE(16), height: data.readUInt32BE(20) };
  if (data.length > 4 && data.readUInt16BE(0) === 0xFFD8) {
    for (let i = 2; i + 9 < data.length;) {
      if (data[i] !== 0xFF) break;
      const marker = /** @type {number} */ (data[i + 1]);
      if (marker === 0xFF) { i++; continue; }
      // a frame header: every SOF but the three markers that only look like one
      if (marker >= 0xC0 && marker <= 0xCF && marker !== 0xC4 && marker !== 0xC8 && marker !== 0xCC) return { data, ext: 'jpg', width: data.readUInt16BE(i + 7), height: data.readUInt16BE(i + 5) };
      i += 2 + data.readUInt16BE(i + 2);
    }
  }
  throw new BusinessError('the logo must be a PNG or a JPEG picture');
}

// ------------------------------------------------------------------------------------------------------------ drawing

const LRM = '\u200E';
const MUTED = '6B7280';
const INK = '1B1D20';
const LINE = 'E5E7EB';
const SOFT = 'F6F7F8';
/** the width between the margins, in twentieths of a point (A4 less 2 cm on each side) */
const WIDTH = 9638;

/** @param {string} s */
const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** is this colour too dark for dark words? @param {string} hex */
const dark = hex => {
  const [r, g, b] = [0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16));
  return (/** @type {number} */ (r) * 299 + /** @type {number} */ (g) * 587 + /** @type {number} */ (b) * 114) / 1000 < 150;
};

/**
 * @typedef {{ size?: number, bold?: boolean, color?: string, mark?: boolean, ltr?: boolean }} RunLook
 * @typedef {{ align?: 'start' | 'end' | 'center', before?: number, after?: number, line?: number, keep?: boolean, rule?: string, style?: string, indent?: number, clear?: number }} ParaLook
 */

/** the drawing tools for one language @param {Lang} lang */
function pen(lang) {
  const ar = lang === 'ar';
  const w = WORDS[lang];

  /**
   * One run of text. Noto Sans Arabic has no brackets or percent sign, so inside Arabic those come from Noto Sans (left
   * to the program, they came from whatever font it found first).
   * @param {string} text @param {RunLook} [o] @returns {string}
   */
  const run = (text, o = {}) => (ar && !o.ltr ? text.split(/([()[\]%|/+–-]+)/).filter(Boolean).map(x => piece(x, o, /^[()[\]%|/+–-]/.test(x))).join('') : piece(text, o, true));
  /** @param {string} text @param {RunLook} o @param {boolean} latinFont */
  const piece = (text, o, latinFont) => {
    const size = Math.round((o.size ?? 10) * 2);
    const color = o.color ?? INK;
    // a phone number, an email or an IBAN reads left to right also inside Arabic: the marks keep its parts in order
    const shown = ar && o.ltr ? `${LRM}${text}${LRM}` : text;
    const rPr = `<w:rFonts w:ascii="Noto Sans" w:hAnsi="Noto Sans" w:cs="${latinFont ? 'Noto Sans' : 'Noto Sans Arabic'}"/>`
      + (o.bold ? '<w:b/><w:bCs/>' : '') + `<w:color w:val="${color}"/><w:sz w:val="${size}"/><w:szCs w:val="${size}"/>`
      + (o.mark ? '<w:shd w:val="clear" w:color="auto" w:fill="FEF3C7"/>' : '')
      + (ar && !o.ltr ? '<w:rtl/>' : '') + `<w:lang w:val="${ar ? 'ar-SA' : 'en-US'}" w:bidi="ar-SA"/>`;
    return shown.split('\n').map((part, i) => `<w:r><w:rPr>${rPr}</w:rPr>${i ? '<w:br/>' : ''}<w:t xml:space="preserve">${esc(part)}</w:t></w:r>`).join('');
  };
  /** what was given, or the mark that it wasn't; a mark inside a text is highlighted too @param {string | undefined} text @param {RunLook} [o] */
  const say = (text, o = {}) => {
    if (text === undefined) return run(w.confirm, { ...o, ltr: false, mark: true, color: '92400E' });
    return text.split(/(\[[^\]\n]*(?:تأكيد|to confirm)[^\]\n]*\])/i).filter(Boolean)
      .map(part => (/^\[[^\]]*(?:تأكيد|to confirm)/i.test(part) ? run(part, { ...o, ltr: false, mark: true, color: '92400E' }) : run(part, o))).join('');
  };
  /**
   * The line's height is said exactly, from its largest letters: Arabic and Latin fonts are of different heights, and a
   * price would otherwise sit higher than the words beside it. A picture makes its own height.
   * @param {string} runs @param {ParaLook} [o]
   */
  const height = (runs, o = {}) => {
    if (runs.includes('<w:drawing>')) return 'w:line="240" w:lineRule="auto"';
    const size = Math.max(0, ...[...runs.matchAll(/<w:sz w:val="(\d+)"/g)].map(m => Number(m[1]) / 2)) || 10;
    return `w:line="${Math.round(size * 20 * ((o.line ?? 276) / 276) * (ar ? 1.75 : 1.45))}" w:lineRule="exact"`;
  };
  /** @param {string} runs @param {ParaLook} [o] */
  const para = (runs, o = {}) => `<w:p><w:pPr>${o.style ? `<w:pStyle w:val="${o.style}"/>` : ''}${o.keep ? '<w:keepNext/>' : ''}`
    + `<w:pBdr><w:bottom ${o.rule ? `w:val="single" w:sz="6" w:space="4" w:color="${o.rule}"` : 'w:val="nil"'}/></w:pBdr>`
    + `<w:bidi${ar ? '' : ' w:val="0"'}/><w:spacing w:before="${o.before ?? 0}" w:after="${o.after ?? 0}" ${height(runs, o)}/>`
    // `clear`: room at the line's end for a large last letter, which the cell would cut
    + (o.clear ? `<w:ind w:end="${o.clear}"/>` : '')
    + (o.indent ? `<w:ind w:start="${o.indent}" w:hanging="${o.indent}"/>` : '')
    + `<w:jc w:val="${o.align ?? 'start'}"/></w:pPr>${runs}</w:p>`;
  /**
   * @param {string[]} paras @param {number} width
   * @param {{ fill?: string, top?: string, bottom?: string, pad?: number, side?: number, middle?: boolean, span?: number }} [o]
   */
  const cell = (paras, width, o = {}) => `<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/>${o.span ? `<w:gridSpan w:val="${o.span}"/>` : ''}`
    + `<w:tcBorders>${o.top ? `<w:top w:val="single" w:sz="6" w:space="0" w:color="${o.top}"/>` : ''}${o.bottom ? `<w:bottom w:val="single" w:sz="6" w:space="0" w:color="${o.bottom}"/>` : ''}</w:tcBorders>`
    + (o.fill ? `<w:shd w:val="clear" w:color="auto" w:fill="${o.fill}"/>` : '')
    + `<w:tcMar><w:top w:w="${o.pad ?? 0}" w:type="dxa"/><w:left w:w="${o.side ?? 0}" w:type="dxa"/><w:bottom w:w="${o.pad ?? 0}" w:type="dxa"/><w:right w:w="${o.side ?? 0}" w:type="dxa"/></w:tcMar>`
    + `<w:vAlign w:val="${o.middle ? 'center' : 'top'}"/></w:tcPr>${paras.join('')}</w:tc>`;
  /** @param {string[]} cells @param {{ head?: boolean }} [o] */
  const row = (cells, o = {}) => `<w:tr><w:trPr><w:cantSplit/>${o.head ? '<w:tblHeader/>' : ''}</w:trPr>${cells.join('')}</w:tr>`;
  /** @param {string[]} rows @param {number[]} widths */
  const table = (rows, widths) => `<w:tbl><w:tblPr>${ar ? '<w:bidiVisual/>' : '<w:bidiVisual w:val="0"/>'}<w:tblW w:w="${widths.reduce((a, b) => a + b, 0)}" w:type="dxa"/>`
    + `<w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="0" w:type="dxa"/><w:right w:w="0" w:type="dxa"/></w:tblCellMar></w:tblPr>`
    + `<w:tblGrid>${widths.map(x => `<w:gridCol w:w="${x}"/>`).join('')}</w:tblGrid>${rows.join('')}</w:tbl>`;
  return { ar, w, run, say, para, cell, row, table };
}

/** the party's own lines under its name @param {ReturnType<typeof pen>} p @param {Party} x @param {boolean} asks say a missing VAT number */
function partyLines(p, x, asks) {
  const look = { size: 9, color: MUTED };
  /** @type {string[]} */
  const out = [];
  const add = (/** @type {string} */ runs) => out.push(p.para(runs, { line: 264 }));
  if (x.person) add(p.run(`${p.w.attn}${p.w.colon} `, look) + p.say(x.person, look));
  if (x.address) add(p.say(x.address, look));
  if (x.cr) add(p.run(`${p.w.cr}${p.w.colon} `, look) + p.say(x.cr, { ...look, ltr: true }));
  if (x.vat || asks) add(p.run(`${p.w.vat}${p.w.colon} `, look) + p.say(x.vat, { ...look, ltr: true }));
  if (x.phone) add(p.say(x.phone, { ...look, ltr: true }));
  if (x.email) add(p.say(x.email, { ...look, ltr: true }));
  return out;
}

/** the letterhead: the logo or the name on one side, the document's name on the other @param {ReturnType<typeof pen>} p @param {Business} b @param {Picture} [logo] */
function head(p, b, logo) {
  /** @type {string[]} */
  const brand = [];
  if (logo) {
    // at most 4.5 cm by 1.8 cm, in EMU
    const scale = Math.min(1620000 / logo.width, 648000 / logo.height);
    const [cx, cy] = [Math.max(1, Math.round(logo.width * scale)), Math.max(1, Math.round(logo.height * scale))];
    brand.push(p.para('<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0">'
      + `<wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="1" name="Logo" descr="${esc(b.from.name ?? 'Logo')}"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic>`
      + '<pic:nvPicPr><pic:cNvPr id="1" name="Logo"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rIdLogo"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>'
      + `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`, { line: 240, after: 60 }));
  }
  brand.push(p.para(p.say(b.from.name, { size: logo ? 11 : 17, bold: true, color: logo ? INK : b.color }), { line: 252 }));
  if (b.from.tagline) brand.push(p.para(p.say(b.from.tagline, { size: 9.5, color: MUTED }), { line: 252 }));
  const title = b.design === 'letter' ? p.para('') : p.para(p.run(p.w[b.design], { size: 24, bold: true }), { align: 'end', line: 240, style: 'Title', clear: 60 });
  const number = b.design !== 'letter' && b.number ? [p.para(p.say(b.number, { size: 10, color: MUTED, ltr: true }), { align: 'end' })] : [];
  const widths = [WIDTH - 4000, 4000];
  return p.table([p.row([p.cell(brand, widths[0] ?? 0, { middle: true }), p.cell([title, ...number], 4000, { middle: true })])], widths)
    + p.para('', { rule: b.color, line: 120, after: 200 });
}

/** @param {ReturnType<typeof pen>} p @param {Business} b @param {Sums} s */
function offer(p, b, s) {
  const { w } = p;
  const quote = b.design === 'quotation';
  const label = (/** @type {string} */ t) => p.para(p.run(t, { size: 8.5, bold: true, color: MUTED }), { after: 30, keep: true });
  const currency = p.ar && b.currency.toUpperCase() === 'SAR' ? 'ر.س' : b.currency;
  const amount = (/** @type {number | undefined} */ h, /** @type {RunLook} */ o = {}) => (h === undefined ? p.say(undefined, o) : p.run(money(h), { ...o, ltr: true }));

  // who it is for, who it is from, and its dates
  const third = [3700, 3300, WIDTH - 7000];
  const dates = [label(w.date), p.para(p.say(b.date, { size: 10, ltr: !!b.date && !/[\u0600-\u06FF]/.test(b.date) }), { after: 100 }),
    ...(quote || b.until ? [label(quote ? w.until : w.due), p.para(p.say(b.until, { size: 10, ltr: !!b.until && !/[\u0600-\u06FF]/.test(b.until) }))] : [])];
  const parties = p.table([p.row([
    p.cell([label(quote ? w.to : w.billTo), p.para(p.say(b.to.name, { size: 11, bold: true })), ...partyLines(p, b.to, false)], third[0] ?? 0),
    p.cell([label(w.from), p.para(p.say(b.from.name, { size: 11, bold: true })), ...partyLines(p, b.from, b.vatRate > 0)], third[1] ?? 0),
    p.cell(dates, third[2] ?? 0),
  ])], third);

  const words = (b.subject ? p.para(p.say(b.subject, { size: 13, bold: true }), { before: 280, after: b.intro ? 60 : 0, keep: true, style: 'Heading2' }) : '')
    + (b.intro ? p.para(p.say(b.intro, { size: 10.5 }), { before: b.subject ? 0 : 280, line: 300 }) : '') + p.para('', { line: 160, after: 80 });

  // the items
  const cols = [WIDTH - 4900, 1200, 1800, 1900];
  const th = (/** @type {string} */ t, /** @type {number} */ i) => p.cell([p.para(p.run(t, { size: 9, bold: true, color: dark(b.color) ? 'FFFFFF' : INK }), { align: i ? 'end' : 'start', keep: true })], cols[i] ?? 0, { fill: b.color, pad: 90, side: 120, middle: true });
  const rows = [p.row([th(w.item, 0), th(w.qty, 1), th(`${w.price} (${currency})`, 2), th(`${w.amount} (${currency})`, 3)], { head: true }),
    ...b.items.map((it, i) => p.row([
      p.cell([p.para(p.say(it.title, { size: 10, bold: true })), ...(it.details ? [p.para(p.say(it.details, { size: 9, color: MUTED }), { line: 264 })] : [])], cols[0] ?? 0, { bottom: LINE, pad: 100, side: 120 }),
      p.cell([p.para(p.run(quantity(it.qty), { ltr: true }) + (it.unit ? p.run(` ${it.unit}`, { size: 9, color: MUTED }) : ''), { align: 'end' })], cols[1] ?? 0, { bottom: LINE, pad: 100, side: 120 }),
      p.cell([p.para(amount(it.price === undefined ? undefined : halalas(it.price)), { align: 'end' })], cols[2] ?? 0, { bottom: LINE, pad: 100, side: 120 }),
      p.cell([p.para(amount(s.lines[i]), { align: 'end' })], cols[3] ?? 0, { bottom: LINE, pad: 100, side: 120 }),
    ]))];

  // the sums
  // at the line's end, by an empty first column: Word and LibreOffice don't agree on where the end of an Arabic table is
  const sumCols = [WIDTH - 4800, 2900, 1900];
  const line = (/** @type {string} */ t, /** @type {string} */ value, last = false) => p.row([
    p.cell([p.para('', { keep: !last })], sumCols[0] ?? 0),
    p.cell([p.para(p.run(t, last ? { size: 11, bold: true, color: INK } : { size: 9.5, color: MUTED }), { keep: !last })], sumCols[1] ?? 0, { pad: last ? 110 : 60, side: 120, middle: true, ...(last ? { fill: SOFT, top: b.color } : {}) }),
    p.cell([p.para(value, { align: 'end', keep: !last })], sumCols[2] ?? 0, { pad: last ? 110 : 60, side: 120, middle: true, ...(last ? { fill: SOFT, top: b.color } : {}) }),
  ]);
  const vatLabel = `${b.pricesIncludeVat ? w.vatInside : w.vatLine} (${quantity(b.vatRate)}%)`;
  const off = typeof b.discount === 'string' ? `${w.discount} (${b.discount})` : w.discount;
  const sumRows = [
    ...(b.vatRate > 0 || b.discount ? [line(b.pricesIncludeVat && b.vatRate > 0 ? w.subIncl : w.sub, amount(s.sub, { size: 9.5 }))] : []),
    ...(b.discount ? [line(off, s.sub === undefined ? amount(undefined, { size: 9.5 }) : p.run(`\u2212${money(s.discount)}`, { size: 9.5, ltr: true }))] : []),
    ...(b.discount && b.vatRate > 0 && !b.pricesIncludeVat ? [line(w.net, amount(s.net, { size: 9.5 }))] : []),
    ...(b.vatRate > 0 ? [line(vatLabel, amount(s.vat, { size: 9.5 }))] : []),
    line(`${quote ? w.totalQuote : w.total} (${currency})`, amount(s.total, { size: 12, bold: true }), true),
  ];

  /** @type {string[]} */
  const after = [];
  const title = (/** @type {string} */ t) => p.para(p.run(t, { size: 11, bold: true }), { before: 300, after: 70, keep: true, style: 'Heading3' });
  if (b.bank) {
    after.push(title(w.bank));
    for (const [k, v, ltr] of /** @type {Array<[string, string | undefined, boolean]>} */ ([[w.bankName, b.bank.name, false], [w.account, b.bank.account, false], [w.iban, b.bank.iban, true]])) {
      after.push(p.para(p.run(`${k}${w.colon} `, { size: 9.5, color: MUTED }) + p.say(v, { size: 9.5, ltr })));
    }
  }
  if (b.terms.length) {
    after.push(title(w.terms));
    b.terms.forEach((t, i) => after.push(p.para(p.run(`${i + 1}.`, { size: 9.5, color: MUTED }) + '<w:r><w:tab/></w:r>' + p.say(t, { size: 9.5 }), { after: 40, indent: 340 })));
  }
  if (b.notes) after.push(title(w.notes), p.para(p.say(b.notes, { size: 9.5 }), { line: 288 }));
  if (b.signatures) {
    const half = [4500, WIDTH - 9000, 4500];
    const sign = (/** @type {string} */ t, /** @type {string | undefined} */ name) => p.cell([
      p.para(p.run(t, { size: 10, bold: true }), { keep: true, after: 120 }),
      p.para(p.run(`${w.name}${w.colon} `, { size: 9.5, color: MUTED }) + (name ? p.say(name, { size: 9.5 }) : ''), { keep: true, after: 360 }),
      p.para(p.run(`${w.signature}${w.colon}`, { size: 9.5, color: MUTED }), { rule: LINE }),
    ], half[0] ?? 0);
    after.push(p.para('', { before: 360, keep: true }), p.table([p.row([sign(w.issuer, b.signer?.name ?? b.from.name), p.cell([p.para('')], half[1] ?? 0), sign(w.accept, undefined)])], half));
  }
  return parties + words + p.table(rows, cols) + p.para('', { line: 120, after: 60, keep: true }) + p.table(sumRows, sumCols) + after.join('');
}

/** @param {ReturnType<typeof pen>} p @param {Business} b */
function letter(p, b) {
  const look = { size: 11 };
  const meta = [b.date ? p.para(p.say(b.date, { size: 10, color: MUTED }), { after: 40 }) : p.para(p.say(undefined, { size: 10 }), { after: 40 }),
    ...(b.number ? [p.para(p.run(`${p.w.number}${p.w.colon} `, { size: 10, color: MUTED }) + p.say(b.number, { size: 10, color: MUTED, ltr: true }))] : [])];
  return meta.join('')
    + p.para(p.say(b.to.name, { size: 12, bold: true }), { before: 280 }) + partyLines(p, b.to, false).join('')
    + (b.subject ? p.para(p.run(`${p.w.subject}${p.w.colon} `, { size: 12, bold: true }) + p.say(b.subject, { size: 12, bold: true }), { before: 300, style: 'Heading2' }) : '')
    + (p.w.greeting && !/السلام عليكم|^تحية/.test(b.body[0] ?? '') ? p.para(p.run(p.w.greeting, look), { before: 220 }) : '')
    + b.body.map(t => p.para(p.say(t, look), { before: 180, line: 340 })).join('')
    + p.para(p.say(b.closing ?? p.w.closing, look), { before: 320, keep: true })
    + p.para(p.say(b.signer?.name ?? b.from.name, { size: 11, bold: true }), { before: 700, keep: !!b.signer?.title })
    + (b.signer?.title ? p.para(p.say(b.signer.title, { size: 10, color: MUTED })) : '');
}

/** the company's contact line and the page number, on every page @param {ReturnType<typeof pen>} p @param {Business} b */
function footer(p, b) {
  const look = { size: 8, color: MUTED };
  const contact = [b.from.phone, b.from.email, b.from.web].filter(x => x !== undefined);
  const field = (/** @type {string} */ name) => {
    const rPr = `<w:rPr><w:rFonts w:ascii="Noto Sans" w:hAnsi="Noto Sans" w:cs="Noto Sans Arabic"/><w:color w:val="${MUTED}"/><w:sz w:val="16"/><w:szCs w:val="16"/></w:rPr>`;
    return `<w:r>${rPr}<w:fldChar w:fldCharType="begin"/></w:r><w:r>${rPr}<w:instrText xml:space="preserve"> ${name} </w:instrText></w:r><w:r>${rPr}<w:fldChar w:fldCharType="separate"/></w:r><w:r>${rPr}<w:t>1</w:t></w:r><w:r>${rPr}<w:fldChar w:fldCharType="end"/></w:r>`;
  };
  const widths = [WIDTH - 2000, 2000];
  return p.table([p.row([
    p.cell([p.para(contact.map(c => p.run(c, { ...look, ltr: true })).join(p.run('   |   ', { ...look, color: 'C4C8CE' })))], widths[0] ?? 0, { top: LINE, pad: 80 }),
    p.cell([p.para(p.run(`${p.w.page} `, look) + field('PAGE') + p.run(` ${p.w.of} `, look) + field('NUMPAGES'), { align: 'end' })], 2000, { top: LINE, pad: 80 }),
  ])], widths) + p.para('', { line: 120 });
}

const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" '
  + 'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"';
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml';

/** fonts Word uses where Noto isn't installed: ones that come with Windows and have good Arabic */
const FONTS = `${XML}<w:fonts ${NS}><w:font w:name="Noto Sans Arabic"><w:altName w:val="Segoe UI"/><w:charset w:val="B2"/><w:family w:val="swiss"/><w:pitch w:val="variable"/></w:font>`
  + '<w:font w:name="Noto Sans"><w:altName w:val="Segoe UI"/><w:charset w:val="00"/><w:family w:val="swiss"/><w:pitch w:val="variable"/></w:font></w:fonts>';

/**
 * The Word file.
 * @param {Business} b @param {Buffer} reference Labib's reference document for the language @param {Picture} [logo]
 * @returns {Buffer}
 */
export function businessDocx(b, reference, logo) {
  const p = pen(b.lang);
  const parts = readZip(reference);
  const body = head(p, b, logo) + (b.design === 'letter' ? letter(p, b) : offer(p, b, sums(b)));
  const section = `<w:sectPr><w:footerReference w:type="default" r:id="rIdFooter"/><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="567" w:footer="454" w:gutter="0"/>${p.ar ? '<w:bidi/>' : ''}</w:sectPr>`;
  const text = (/** @type {string} */ name) => {
    const part = parts.get(name);
    if (!part) throw new BusinessError(`Labib's reference document has no ${name}`);
    return part.toString('utf8');
  };
  parts.set('word/document.xml', Buffer.from(`${XML}<w:document ${NS}><w:body>${body}${p.para('', { line: 120 })}${section}</w:body></w:document>`, 'utf8'));
  parts.set('word/footer1.xml', Buffer.from(`${XML}<w:ftr ${NS}>${footer(p, b)}</w:ftr>`, 'utf8'));
  parts.set('word/fontTable.xml', Buffer.from(FONTS, 'utf8'));
  if (logo) parts.set(`word/media/logo.${logo.ext}`, logo.data);
  parts.set('word/_rels/document.xml.rels', Buffer.from(text('word/_rels/document.xml.rels').replace('</Relationships>', `<Relationship Id="rIdFooter" Type="${REL}/footer" Target="footer1.xml"/>`
    + `<Relationship Id="rIdFonts" Type="${REL}/fontTable" Target="fontTable.xml"/>${logo ? `<Relationship Id="rIdLogo" Type="${REL}/image" Target="media/logo.${logo.ext}"/>` : ''}</Relationships>`), 'utf8'));
  parts.set('[Content_Types].xml', Buffer.from(text('[Content_Types].xml').replace('</Types>', `<Override PartName="/word/footer1.xml" ContentType="${TYPE}.footer+xml"/>`
    + `<Override PartName="/word/fontTable.xml" ContentType="${TYPE}.fontTable+xml"/></Types>`)
    .replace('<Override', () => `${logo ? `<Default Extension="${logo.ext}" ContentType="image/${logo.ext === 'jpg' ? 'jpeg' : 'png'}"/>` : ''}<Override`), 'utf8'));
  const named = [p.w[b.design], b.number, b.subject ?? b.to.name].filter(Boolean).join(' - ');
  parts.set('docProps/core.xml', Buffer.from(text('docProps/core.xml').replace(/<dc:title>[^<]*<\/dc:title>/, () => `<dc:title>${esc(named)}</dc:title>`)
    .replace(/<dc:creator>[^<]*<\/dc:creator>/, () => `<dc:creator>${esc(b.from.name ?? '')}</dc:creator>`), 'utf8'));
  return writeZip(parts);
}

/**
 * What the agent is told when the file is made: the sums, to say in its reply, and what is still to be confirmed.
 * @param {Business} b
 */
export function businessNote(b) {
  const missing = [];
  if (!b.from.name) missing.push('from.name');
  if (!b.to.name) missing.push('to.name');
  if (!b.date) missing.push('date');
  if (b.design === 'letter') return missing.length ? `Still to confirm (marked in the file): ${missing.join(', ')}.` : '';
  if (b.design === 'quotation' && !b.until) missing.push('until');
  if (b.vatRate > 0 && !b.from.vat) missing.push('from.vat');
  b.items.forEach((it, i) => { if (it.price === undefined) missing.push(`the price of item ${i + 1}`); });
  const s = sums(b);
  return [s.total === undefined ? 'No total yet: a price is missing.' : `Total ${money(s.total)} ${b.currency}${b.vatRate > 0 ? `, of it VAT ${money(s.vat ?? 0)}` : ''}.`,
    missing.length ? `Still to confirm (marked in the file): ${missing.join(', ')}.` : '',
    b.design === 'invoice' && b.vatRate > 0 ? 'This is not an electronic tax invoice: a VAT-registered business in Saudi Arabia must issue those from a system approved for ZATCA e-invoicing. Tell the user.' : ''].filter(Boolean).join(' ');
}
