// @ts-check
/**
 * labib-doc's post-processor: what the direction filter (filters/labib-direction.lua) cannot reach, set in the finished
 * Office files Weavon writes. It reads and writes only standard OOXML (ECMA-376), never anything private to Weavon, so a
 * new Weavon release that writes ordinary Word and PowerPoint files keeps working with it. Every edit is narrow (one
 * attribute or one empty element) and idempotent: running it twice gives the same bytes as running it once.
 *
 * Word (word/document.xml):
 *   - fixDirections: in an Arabic document, a paragraph Weavon left unmarked is marked left to right (the Arabic
 *     reference's styles would otherwise run it right to left); code is always left to right.
 *   - fixTables: a table whose paragraphs all run one way says so with w:bidiVisual, so its columns follow; this is what
 *     lays out an Arabic table inside an English document right to left (the English reference has no RTL table style).
 * PowerPoint (ppt/slides/slideN.xml, ppt/notesSlides/notesSlideN.xml):
 *   - fixSlide: Weavon writes no direction into a deck. Each paragraph gets rtl="1" and right alignment, or rtl="0" and
 *     left alignment, from the mark the filter put at its start (U+200F right to left, U+200E left to right), else from
 *     the deck's language; code (a monospace font throughout) is left to right. A table takes one direction for all its
 *     cells, and an Arabic table's columns are put in right-to-left order (see reverseColumns).
 */

/** @typedef {'rtl' | 'ltr'} Dir */

export const RLM = '‏';
export const LRM = '‎';

// ---------------------------------------------------------------------------------------------------------------- Word

/** title-block styles: Weavon leaves their paragraphs unmarked even in a right-to-left document */
const TITLE_BLOCK = new Set(['Title', 'Subtitle', 'Author', 'Date', 'Abstract', 'AbstractTitle']);
/** pPr children that come after w:bidi in the schema: a new w:bidi goes before the first of them */
const AFTER_BIDI = ['adjustRightInd', 'snapToGrid', 'spacing', 'ind', 'contextualSpacing', 'mirrorIndents', 'suppressOverlap', 'jc',
  'textDirection', 'textAlignment', 'textboxTightWrap', 'outlineLvl', 'divId', 'cnfStyle', 'rPr', 'sectPr', 'pPrChange'];
const LTR = '<w:bidi w:val="0"/>';

/**
 * An Arabic document's paragraphs inherit right to left from the reference's styles. Weavon marks every paragraph of a
 * `dir: rtl` document with `<w:bidi/>`, except the title block and the paragraphs of a `::: {dir=ltr}` block (which the
 * direction filter also uses for English blocks); those left-to-right ones would inherit right to left, so they are
 * marked left to right here. Code blocks are always left to right.
 * @param {string} xml word/document.xml
 * @returns {string}
 */
export function fixDirections(xml) {
  return xml.replace(/<w:p(?=[\s>/])([^>]*?)(\/?)>(\s*<w:pPr>([\s\S]*?)<\/w:pPr>)?/g, (whole, attrs, empty, pPrWhole, pPr) => {
    if (empty) return whole; // <w:p/>: an empty paragraph has no text to lay out
    if (pPrWhole === undefined) return `<w:p${attrs}><w:pPr>${LTR}</w:pPr>`;
    const style = /<w:pStyle w:val="([^"]+)"/.exec(pPr)?.[1];
    let inner = /** @type {string} */ (pPr);
    if (style === 'SourceCode') {
      if (inner.includes(LTR) && !/<w:bidi(?![^>]*w:val="0")[^>]*\/>/.test(inner)) return whole;
      inner = inner.replace(/<w:bidi\b[^>]*\/>/g, '');
    } else if (/<w:bidi\b/.test(inner) || (style && TITLE_BLOCK.has(style))) return whole;
    return `<w:p${attrs}><w:pPr>${insertBidi(inner)}</w:pPr>`;
  });
}

/** @param {string} pPr */
function insertBidi(pPr) {
  let at = pPr.length;
  for (const name of AFTER_BIDI) {
    const i = pPr.search(new RegExp(`<w:${name}[\\s/>]`));
    if (i >= 0 && i < at) at = i;
  }
  return pPr.slice(0, at) + LTR + pPr.slice(at);
}

/** tblPr children that come before w:bidiVisual in the schema */
const BEFORE_VISUAL = /^(?:\s*<w:tblStyle\b[^>]*\/>|\s*<w:tblpPr\b[^>]*\/>|\s*<w:tblOverlap\b[^>]*\/>)*/;

/**
 * The direction a Word paragraph's properties state: 'rtl' for <w:bidi/> (or w:val on/true/1), 'ltr' for w:val off,
 * nothing when it says neither and inherits from its style.
 * @param {string} pPr
 * @returns {Dir | undefined}
 */
function docxParagraphDir(pPr) {
  const bidi = /<w:bidi\b([^>]*)\/>/.exec(pPr);
  if (!bidi) return undefined;
  const val = /w:val="([^"]*)"/.exec(/** @type {string} */ (bidi[1]))?.[1];
  return val === undefined || val === '1' || val === 'true' || val === 'on' ? 'rtl' : 'ltr';
}

/**
 * A table whose paragraphs all state the same direction gets that direction for its columns too: <w:bidiVisual/> for
 * right to left (an Arabic table, in an Arabic document or inside a `dir=rtl` block of an English one), w:val="0" for
 * left to right (an English table in an Arabic document, against the Arabic reference's table style). A table that
 * already says, a mixed one, or one with a table inside it is left as it is.
 * @param {string} xml word/document.xml
 * @returns {string}
 */
export function fixTables(xml) {
  return xml.replace(/<w:tbl>(\s*<w:tblPr>)([\s\S]*?)(<\/w:tblPr>)([\s\S]*?)<\/w:tbl>/g, (whole, open, tblPr, close, rest) => {
    if (rest.includes('<w:tbl>') || /<w:bidiVisual\b/.test(tblPr)) return whole;
    const paras = rest.match(/<w:p(?=[\s>])[^>]*>[\s\S]*?<\/w:p>/g) ?? [];
    const dirs = new Set(paras.map((/** @type {string} */ p) => docxParagraphDir(/<w:pPr>([\s\S]*?)<\/w:pPr>/.exec(p)?.[1] ?? '')));
    if (dirs.size !== 1) return whole;
    const [dir] = dirs;
    if (!dir) return whole;
    const head = BEFORE_VISUAL.exec(tblPr)?.[0] ?? '';
    const visual = dir === 'rtl' ? '<w:bidiVisual/>' : '<w:bidiVisual w:val="0"/>';
    return `<w:tbl>${open}${head}${visual}${tblPr.slice(head.length)}${close}${rest}</w:tbl>`;
  });
}

/**
 * Word: every fix for a document in this language. English documents get only the table fix (an Arabic block in one).
 * @param {string} xml word/document.xml
 * @param {'ar' | 'en'} lang
 * @returns {string}
 */
export function fixDocument(xml, lang) {
  return fixTables(lang === 'ar' ? fixDirections(xml) : xml);
}

// ---------------------------------------------------------------------------------------------------------- PowerPoint

/** fonts that make a run code; Weavon writes Courier for code, and these are the other usual ones */
const MONOSPACE = /^(?:Courier(?: New)?|Consolas|Menlo|Monaco|Lucida Console|monospace|Source Code Pro|Fira (?:Code|Mono)|JetBrains Mono|DejaVu Sans Mono|Liberation Mono|Noto Sans Mono|.* Mono)$/i;

/** @param {string} s */
const unescapeXml = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

/**
 * The direction a slide paragraph asks for: the mark it starts with, 'ltr' for code, or nothing (the deck decides).
 * @param {string} p an <a:p>…</a:p>
 * @returns {Dir | undefined}
 */
export function slideParagraphDir(p) {
  const runs = [...p.matchAll(/<a:r>([\s\S]*?)<\/a:r>/g)].map(m => /** @type {string} */ (m[1]));
  const text = runs.map(r => unescapeXml(/<a:t>([\s\S]*?)<\/a:t>/.exec(r)?.[1] ?? '')).join('');
  const first = text.trimStart()[0];
  if (first === RLM) return 'rtl';
  if (first === LRM) return 'ltr';
  const withText = runs.filter(r => /<a:t>[\s\S]*?\S[\s\S]*?<\/a:t>/.test(r));
  if (withText.length && withText.every(r => MONOSPACE.test(/<a:latin typeface="([^"]*)"/.exec(r)?.[1] ?? ''))) return 'ltr';
  return undefined;
}

/**
 * Sets one attribute of a start tag (replacing its value if it has one).
 * @param {string} tag e.g. `<a:pPr lvl="0" />` or `<a:pPr>`
 * @param {string} name @param {string} value
 */
function setAttr(tag, name, value) {
  const re = new RegExp(`(\\s${name}=")[^"]*(")`);
  if (re.test(tag)) return tag.replace(re, `$1${value}$2`);
  return tag.replace(/\s*(\/?)>$/, ` ${name}="${value}"$1>`);
}

/**
 * One paragraph laid out in this direction: rtl="1" (or "0"), and right (or left) alignment unless it has its own.
 * @param {string} p an <a:p>…</a:p>
 * @param {Dir} dir
 * @returns {string}
 */
function directParagraph(p, dir) {
  const algn = dir === 'rtl' ? 'r' : 'l';
  const edit = (/** @type {string} */ tag) => {
    let t = setAttr(tag, 'rtl', dir === 'rtl' ? '1' : '0');
    if (!/\salgn="/.test(t)) t = setAttr(t, 'algn', algn);
    return t;
  };
  const pPr = /^<a:p>(\s*)(<a:pPr\b[^>]*?\/?>)/.exec(p);
  if (pPr) return `<a:p>${pPr[1]}${edit(/** @type {string} */ (pPr[2]))}${p.slice(pPr[0].length)}`;
  return `<a:p>${edit('<a:pPr/>')}${p.slice('<a:p>'.length)}`;
}

/**
 * Every paragraph of a slide (or of its notes) in its direction, and every table in one direction. Paragraphs take the
 * filter's mark or the deck's direction; a table takes the direction its paragraphs agree on, else the deck's.
 * @param {string} xml ppt/slides/slideN.xml
 * @param {'ar' | 'en'} lang the deck's language
 * @returns {string}
 */
export function fixSlide(xml, lang) {
  /** @type {Dir} */
  const deck = lang === 'ar' ? 'rtl' : 'ltr';
  /** @param {string} p @param {Dir} [forced] */
  const paragraph = (p, forced) => {
    const dir = forced ?? slideParagraphDir(p) ?? deck;
    // an English deck's own paragraphs stay exactly as Weavon wrote them
    if (dir === 'ltr' && deck === 'ltr' && !forced && slideParagraphDir(p) === undefined) return p;
    return directParagraph(p, dir);
  };
  /** @param {string} s @param {Dir} [forced] */
  const paragraphs = (s, forced) => s.replace(/<a:p>[\s\S]*?<\/a:p>/g, p => paragraph(p, forced));

  // tables first, as wholes; the rest of the slide is cut around them
  const out = [];
  let at = 0;
  for (const m of xml.matchAll(/<a:tbl>[\s\S]*?<\/a:tbl>/g)) {
    out.push(paragraphs(xml.slice(at, m.index)));
    const tbl = m[0];
    const asked = new Set((tbl.match(/<a:p>[\s\S]*?<\/a:p>/g) ?? []).map(p => slideParagraphDir(p) ?? deck));
    /** @type {Dir} */
    const dir = asked.size === 1 ? /** @type {Dir} */ ([...asked][0]) : deck;
    let t = paragraphs(tbl, dir);
    // a table that already states its direction (rtl="0" is how this function marks one it has turned) is left as is
    const tblPr = /<a:tblPr\b[^>]*?\/?>/.exec(t)?.[0];
    if (!tblPr || !/\srtl="/.test(tblPr)) t = dir === 'rtl' ? rightToLeftTable(t, tblPr) : t;
    out.push(t);
    at = /** @type {number} */ (m.index) + tbl.length;
  }
  out.push(paragraphs(xml.slice(at)));
  return out.join('');
}

/**
 * An Arabic table, first column on the right. PowerPoint reads <a:tblPr rtl="1"> for that, but LibreOffice Impress
 * ignores it (checked with 26.8.3: the columns stay left to right), so the columns are reversed in the file instead and
 * the table is marked rtl="0", which shows the same in both and says the direction is settled. A table with merged
 * cells cannot be reversed cell by cell; it gets rtl="1" alone.
 * @param {string} tbl <a:tbl>…</a:tbl>, its paragraphs already right to left
 * @param {string | undefined} tblPr its <a:tblPr …> start tag, if it has one
 * @returns {string}
 */
export function rightToLeftTable(tbl, tblPr) {
  const merged = /<a:tc\b[^>]*\s(?:gridSpan|rowSpan|hMerge|vMerge)="/.test(tbl);
  const withPr = (/** @type {string} */ value) => {
    if (tblPr) return tbl.replace(tblPr, setAttr(tblPr, 'rtl', value));
    return tbl.replace(/^<a:tbl>/, `<a:tbl><a:tblPr rtl="${value}"/>`);
  };
  if (merged) return withPr('1');
  tbl = withPr('0');
  // first and last column styling swap sides with the columns
  tbl = tbl.replace(/<a:tblPr\b[^>]*?\/?>/, tag => tag.replace(/\s(firstCol|lastCol)="/g, (_, n) => ` ${n === 'firstCol' ? 'lastCol' : 'firstCol'}="`));
  tbl = tbl.replace(/(<a:tblGrid>)([\s\S]*?)(<\/a:tblGrid>)/, (_, a, cols, b) => a + (cols.match(/<a:gridCol\b[^>]*?(?:\/>|>[\s\S]*?<\/a:gridCol>)/g) ?? []).reverse().join('') + b);
  return tbl.replace(/(<a:tr\b[^>]*>)([\s\S]*?)(<\/a:tr>)/g, (whole, a, row, b) => {
    const cells = row.match(/<a:tc\b[^>]*?(?:\/>|>[\s\S]*?<\/a:tc>)/g) ?? [];
    if (cells.join('') !== row.trim()) return whole; // something besides cells in the row: leave it in order
    return a + cells.reverse().join('') + b;
  });
}

/** the parts of a deck that hold its text */
export const isSlidePart = (/** @type {string} */ name) => /^ppt\/(?:slides\/slide|notesSlides\/notesSlide)\d+\.xml$/.test(name);
