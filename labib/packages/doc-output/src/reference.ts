/**
 * Labib's two reference documents for Weavon's Markdown to Word conversion (`--reference-doc`): one Arabic, right to
 * left, and one English, left to right. Weavon takes the styles, the page and the fonts from them, and only those.
 *
 * Why the Arabic one sets so much (builds/2026-12-06-weavon-spike/REPORT.md): Weavon marks body paragraphs right to left
 * (`w:bidi`) when the document says `dir: rtl`, but not the title block, and never tables (`w:bidiVisual`). So here every
 * paragraph style and the document defaults carry `w:bidi`, the table style carries `w:bidiVisual`, the complex-script
 * font is Noto Naskh Arabic (Weavon's own font pack draws «ريال» as the ﷼ sign) and the complex-script language is
 * ar-SA. An English block inside an Arabic document (`::: {dir=ltr lang=en}`) is put back to left to right by labib-doc
 * after Weavon (`fixDirections` in cli.mjs), since those paragraphs would otherwise inherit right to left from here.
 *
 * Colours come from `@labib/brand`. The committed files (`reference/labib-{ar,en}.docx`) are this module's output:
 * `pnpm --filter @labib/doc-output references` writes them again, and a test fails while they differ.
 */
import { LABIB_TOKENS } from '@labib/brand';
import { writeZip } from './zip.mjs';

export type DocLang = 'ar' | 'en';

/** the fonts the cloud computer has (Debian's fonts-noto-core); a document opened elsewhere falls back as Word does */
export const FONTS = {
  latin: 'Noto Sans',
  arabic: 'Noto Naskh Arabic',
  arabicHeading: 'Noto Sans Arabic',
  mono: 'Noto Sans Mono',
} as const;

const hex = (c: string): string => c.replace('#', '').toUpperCase();
const L = LABIB_TOKENS.light;
const INK = hex(L.ink);
/** the logo's: headings, links, the table's head */
const CHARCOAL = hex(L.moss);
/** what stands beside the text: a subtitle, a date, a caption */
const MUTED = hex(L.inkMuted);
const LINE = hex(L.line);
const SUNKEN = hex(L.surfaceSunken);
/** a marked word's highlight */
const MARKED = hex(L.warningSoft);

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

const fonts = (ascii: string, cs: string): string =>
  `<w:rFonts w:ascii="${ascii}" w:hAnsi="${ascii}" w:eastAsia="${ascii}" w:cs="${cs}"/>`;

interface ParaStyle {
  id: string;
  name: string;
  basedOn?: string;
  next?: string;
  /** pPr children after `w:bidi`, in schema order (spacing, ind, jc, outlineLvl…) */
  pPr?: string;
  /** pPr children that come before `w:bidi` in the schema (keepNext, keepLines, pBdr, shd) */
  pPrHead?: string;
  rPr?: string;
  /** a code block reads left to right in either language */
  ltr?: boolean;
}

/**
 * Every paragraph style Weavon's DOCX writer uses (the list in its own default styles.xml), with Labib's look.
 * Sizes are half-points: `sz` for Latin, `szCs` for Arabic (Naskh reads small, so it is a point larger).
 */
function paragraphStyles(lang: DocLang): ParaStyle[] {
  const headingFont = fonts(FONTS.latin, lang === 'ar' ? FONTS.arabicHeading : FONTS.latin);
  const heading = (level: number, size: number, color: string, extra = ''): ParaStyle => ({
    id: `Heading${level}`, name: `heading ${level}`, basedOn: 'Normal', next: 'BodyText',
    pPrHead: `<w:keepNext/><w:keepLines/>${extra}`,
    pPr: `<w:spacing w:before="${level === 1 ? 360 : 240}" w:after="120" w:line="240" w:lineRule="auto"/><w:outlineLvl w:val="${level - 1}"/>`,
    rPr: `${headingFont}<w:b/><w:bCs/><w:color w:val="${color}"/><w:sz w:val="${size}"/><w:szCs w:val="${size}"/>`,
  });
  return [
    { id: 'Normal', name: 'Normal', pPr: '<w:spacing w:after="120" w:line="300" w:lineRule="auto"/>' },
    { id: 'BodyText', name: 'Body Text', basedOn: 'Normal', pPr: '<w:spacing w:before="0" w:after="160"/>' },
    { id: 'FirstParagraph', name: 'First Paragraph', basedOn: 'BodyText', next: 'BodyText' },
    { id: 'Compact', name: 'Compact', basedOn: 'BodyText', pPr: '<w:spacing w:before="40" w:after="40"/>' },
    // a quote: shaded, indented the same on both sides, so it needs no side of its own in either direction
    { id: 'BlockText', name: 'Block Text', basedOn: 'BodyText', next: 'BodyText',
      pPrHead: `<w:shd w:val="clear" w:color="auto" w:fill="${SUNKEN}"/>`,
      pPr: '<w:spacing w:before="120" w:after="120"/><w:ind w:left="360" w:right="360"/>', rPr: `<w:color w:val="${MUTED}"/>` },
    { id: 'Title', name: 'Title', basedOn: 'Normal', next: 'BodyText',
      pPrHead: `<w:keepNext/><w:keepLines/><w:pBdr><w:bottom w:val="single" w:sz="12" w:space="6" w:color="${CHARCOAL}"/></w:pBdr>`,
      pPr: '<w:spacing w:before="0" w:after="200" w:line="240" w:lineRule="auto"/>',
      rPr: `${headingFont}<w:b/><w:bCs/><w:color w:val="${CHARCOAL}"/><w:sz w:val="52"/><w:szCs w:val="52"/>` },
    { id: 'Subtitle', name: 'Subtitle', basedOn: 'Normal', next: 'BodyText',
      pPrHead: '<w:keepNext/><w:keepLines/>', pPr: '<w:spacing w:before="0" w:after="200" w:line="240" w:lineRule="auto"/>',
      rPr: `${headingFont}<w:color w:val="${MUTED}"/><w:sz w:val="32"/><w:szCs w:val="32"/>` },
    { id: 'Author', name: 'Author', basedOn: 'Normal', next: 'BodyText', pPrHead: '<w:keepNext/>',
      pPr: '<w:spacing w:after="40"/>', rPr: `<w:color w:val="${MUTED}"/><w:sz w:val="24"/><w:szCs w:val="26"/>` },
    { id: 'Date', name: 'Date', basedOn: 'Normal', next: 'BodyText', pPrHead: '<w:keepNext/>',
      pPr: '<w:spacing w:after="360"/>', rPr: `<w:color w:val="${MUTED}"/><w:sz w:val="22"/><w:szCs w:val="24"/>` },
    { id: 'Abstract', name: 'Abstract', basedOn: 'Normal', next: 'BodyText',
      pPr: '<w:spacing w:before="120" w:after="240"/><w:ind w:left="360" w:right="360"/>', rPr: `<w:color w:val="${CHARCOAL}"/>` },
    { id: 'AbstractTitle', name: 'Abstract Title', basedOn: 'Abstract', next: 'Abstract', rPr: '<w:b/><w:bCs/>' },
    heading(1, 34, CHARCOAL, `<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="4" w:color="${LINE}"/></w:pBdr>`),
    heading(2, 28, CHARCOAL),
    heading(3, 24, CHARCOAL),
    heading(4, 22, MUTED),
    heading(5, 22, CHARCOAL),
    heading(6, 22, CHARCOAL),
    heading(7, 22, CHARCOAL),
    heading(8, 22, CHARCOAL),
    heading(9, 22, CHARCOAL),
    { id: 'TOCHeading', name: 'TOC Heading', basedOn: 'Heading1', next: 'BodyText', pPr: '<w:outlineLvl w:val="9"/>' },
    { id: 'DefinitionTerm', name: 'Definition Term', basedOn: 'Normal', next: 'Definition', pPrHead: '<w:keepNext/>', rPr: '<w:b/><w:bCs/>' },
    { id: 'Definition', name: 'Definition', basedOn: 'Normal', pPr: '<w:ind w:left="360" w:right="360"/>' },
    { id: 'FootnoteText', name: 'Footnote Text', basedOn: 'Normal', pPr: '<w:spacing w:after="60" w:line="240" w:lineRule="auto"/>',
      rPr: '<w:sz w:val="18"/><w:szCs w:val="20"/>' },
    { id: 'CommentText', name: 'Comment Text', basedOn: 'Normal' },
    { id: 'SourceCode', name: 'Source Code', basedOn: 'Normal', ltr: true,
      pPrHead: `<w:keepLines/><w:shd w:val="clear" w:color="auto" w:fill="${SUNKEN}"/>`,
      pPr: '<w:spacing w:before="120" w:after="120" w:line="240" w:lineRule="auto"/><w:ind w:left="160" w:right="160"/>',
      rPr: `${fonts(FONTS.mono, FONTS.mono)}<w:sz w:val="19"/><w:szCs w:val="19"/>` },
    { id: 'CaptionedFigure', name: 'Captioned Figure', basedOn: 'Normal', pPrHead: '<w:keepNext/>', pPr: '<w:jc w:val="center"/>' },
    { id: 'Figure', name: 'Figure', basedOn: 'Normal', pPr: '<w:jc w:val="center"/>' },
    { id: 'Caption', name: 'caption', basedOn: 'Normal', pPr: '<w:spacing w:before="60" w:after="160"/>',
      rPr: `<w:i/><w:iCs/><w:color w:val="${MUTED}"/><w:sz w:val="19"/><w:szCs w:val="21"/>` },
    { id: 'ImageCaption', name: 'Image Caption', basedOn: 'Caption', pPr: '<w:jc w:val="center"/>' },
    { id: 'TableCaption', name: 'Table Caption', basedOn: 'Caption', pPrHead: '<w:keepNext/>' },
  ];
}

/** character styles Weavon uses; none of them has a direction of its own */
function characterStyles(): string {
  const c = (id: string, name: string, rPr = ''): string =>
    `<w:style w:type="character" w:styleId="${id}"><w:name w:val="${name}"/>${rPr ? `<w:rPr>${rPr}</w:rPr>` : ''}</w:style>`;
  return [
    c('BodyTextChar', 'Body Text Char'),
    c('VerbatimChar', 'Verbatim Char', `${fonts(FONTS.mono, FONTS.mono)}<w:color w:val="${CHARCOAL}"/><w:sz w:val="20"/>`),
    c('Hyperlink', 'Hyperlink', `<w:color w:val="${CHARCOAL}"/><w:u w:val="single"/>`),
    c('FootnoteReference', 'Footnote Reference', '<w:vertAlign w:val="superscript"/>'),
    c('CommentReference', 'Comment Reference'),
    c('SectionNumber', 'Section Number'),
    c('Mark', 'Mark', `<w:shd w:val="clear" w:color="auto" w:fill="${MARKED}"/>`),
  ].join('');
}

function paragraphStyleXml(s: ParaStyle, lang: DocLang): string {
  // the Arabic document's styles all read right to left, a code block excepted; the English one's have no direction
  const bidi = lang === 'ar' ? (s.ltr ? '<w:bidi w:val="0"/>' : '<w:bidi/>') : '';
  const pPr = `${s.pPrHead ?? ''}${bidi}${s.pPr ?? ''}`;
  return `<w:style w:type="paragraph"${s.id === 'Normal' ? ' w:default="1"' : ''} w:styleId="${s.id}">`
    + `<w:name w:val="${s.name}"/>${s.basedOn ? `<w:basedOn w:val="${s.basedOn}"/>` : ''}${s.next ? `<w:next w:val="${s.next}"/>` : ''}`
    + '<w:qFormat/>'
    + (pPr ? `<w:pPr>${pPr}</w:pPr>` : '')
    + (s.rPr ? `<w:rPr>${s.rPr}</w:rPr>` : '')
    + '</w:style>';
}

/** Weavon's tables use the style "Table" (and "FigureTable" around a captioned figure) */
function tableStyles(lang: DocLang): string {
  const border = (side: string, color: string, sz = 4): string => `<w:${side} w:val="single" w:sz="${sz}" w:space="0" w:color="${color}"/>`;
  const visual = lang === 'ar' ? '<w:bidiVisual/>' : '';
  const cellPara = lang === 'ar' ? '<w:pPr><w:bidi/><w:spacing w:before="0" w:after="0"/></w:pPr>' : '<w:pPr><w:spacing w:before="0" w:after="0"/></w:pPr>';
  return `<w:style w:type="table" w:styleId="Table"><w:name w:val="Table"/><w:qFormat/>${cellPara}`
    + `<w:tblPr>${visual}<w:tblInd w:w="0" w:type="dxa"/>`
    + `<w:tblBorders>${border('top', CHARCOAL, 8)}${border('bottom', CHARCOAL, 8)}${border('insideH', LINE)}</w:tblBorders>`
    + '<w:tblCellMar><w:top w:w="80" w:type="dxa"/><w:left w:w="120" w:type="dxa"/><w:bottom w:w="80" w:type="dxa"/><w:right w:w="120" w:type="dxa"/></w:tblCellMar>'
    + '</w:tblPr>'
    + `<w:tblStylePr w:type="firstRow"><w:rPr><w:b/><w:bCs/><w:color w:val="FFFFFF"/></w:rPr><w:tcPr><w:shd w:val="clear" w:color="auto" w:fill="${CHARCOAL}"/></w:tcPr></w:tblStylePr>`
    + '</w:style>'
    + `<w:style w:type="table" w:styleId="FigureTable"><w:name w:val="Figure Table"/><w:tblPr>${visual}</w:tblPr></w:style>`;
}

export function stylesXml(lang: DocLang): string {
  const ar = lang === 'ar';
  const defaults = '<w:docDefaults>'
    + `<w:rPrDefault><w:rPr>${fonts(FONTS.latin, FONTS.arabic)}<w:color w:val="${INK}"/><w:sz w:val="22"/><w:szCs w:val="${ar ? 24 : 22}"/>`
    + `<w:lang w:val="${ar ? 'ar-SA' : 'en-US'}" w:eastAsia="en-US" w:bidi="ar-SA"/></w:rPr></w:rPrDefault>`
    + `<w:pPrDefault><w:pPr>${ar ? '<w:bidi/>' : ''}<w:spacing w:after="120" w:line="300" w:lineRule="auto"/></w:pPr></w:pPrDefault>`
    + '</w:docDefaults>';
  return `${XML}<w:styles xmlns:w="${W}">${defaults}`
    + paragraphStyles(lang).map(s => paragraphStyleXml(s, lang)).join('')
    + characterStyles()
    + tableStyles(lang)
    + '</w:styles>';
}

/** a page of sample text, so a person who opens the reference itself sees what it is; Weavon reads only its styles */
function documentXml(lang: DocLang): string {
  const ar = lang === 'ar';
  const p = (style: string, text: string): string =>
    `<w:p><w:pPr><w:pStyle w:val="${style}"/></w:pPr><w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;
  const body = ar
    ? [p('Title', 'نموذج مستندات لبيب'), p('Author', 'لبيب'), p('Heading1', 'عنوان رئيسي'), p('Heading2', 'عنوان فرعي'),
      p('FirstParagraph', 'نص الفقرة بخط Noto Naskh Arabic، من اليمين إلى اليسار.')]
    : [p('Title', 'Labib document template'), p('Author', 'Labib'), p('Heading1', 'Heading'), p('Heading2', 'Subheading'),
      p('FirstParagraph', 'Body text in Noto Sans, left to right.')];
  // A4 with 2 cm margins; an Arabic section also runs right to left (page numbers, columns)
  const sect = `<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="567" w:footer="567" w:gutter="0"/>${ar ? '<w:bidi/>' : ''}</w:sectPr>`;
  return `${XML}<w:document xmlns:w="${W}" xmlns:r="${R}"><w:body>${body.join('')}${sect}</w:body></w:document>`;
}

function settingsXml(lang: DocLang): string {
  return `${XML}<w:settings xmlns:w="${W}"><w:defaultTabStop w:val="720"/><w:characterSpacingControl w:val="doNotCompress"/>`
    + `<w:themeFontLang w:val="${lang === 'ar' ? 'ar-SA' : 'en-US'}" w:bidi="ar-SA"/><w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat></w:settings>`;
}

const CONTENT_TYPES = `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">`
  + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
  + '<Default Extension="xml" ContentType="application/xml"/>'
  + '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'
  + '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>'
  + '<Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/>'
  + '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>'
  + '</Types>';

const ROOT_RELS = `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">`
  + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>'
  + '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>'
  + '</Relationships>';

const DOC_RELS = `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">`
  + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>'
  + '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings" Target="settings.xml"/>'
  + '</Relationships>';

const coreXml = (lang: DocLang): string => `${XML}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/">`
  + `<dc:title>${lang === 'ar' ? 'نموذج مستندات لبيب' : 'Labib document template'}</dc:title><dc:creator>Labib</dc:creator><dc:language>${lang === 'ar' ? 'ar-SA' : 'en-US'}</dc:language></cp:coreProperties>`;

/** the parts of the reference document, in the order they are written */
export function referenceParts(lang: DocLang): Array<[string, string]> {
  return [
    ['[Content_Types].xml', CONTENT_TYPES],
    ['_rels/.rels', ROOT_RELS],
    ['docProps/core.xml', coreXml(lang)],
    ['word/document.xml', documentXml(lang)],
    ['word/_rels/document.xml.rels', DOC_RELS],
    ['word/styles.xml', stylesXml(lang)],
    ['word/settings.xml', settingsXml(lang)],
  ];
}

/** the reference document's bytes: stored, not deflated, so they depend on the contents alone */
export function referenceDocx(lang: DocLang): Buffer {
  return writeZip(referenceParts(lang), { store: true });
}

/** the committed file's name for a language, inside `reference/` */
export const referenceFileName = (lang: DocLang): string => `labib-${lang}.docx`;
