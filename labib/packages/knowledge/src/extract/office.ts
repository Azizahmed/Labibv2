/**
 * Word, PowerPoint, Excel and OpenDocument text into Markdown on the desktop app, written the way `labib-doc read`
 * writes it on the cloud computer (headings as `#`, "Slide N: Title", "Sheet N: Name", tables as pipe tables, pictures
 * named and not read), so both computers split and search files alike. Labib's own code over Node's zlib: no package.
 * Text is never changed letter by letter, so Arabic stays in the order it was stored (logical order).
 */
import { Zip } from './zip';
import { attr, pipeTable, tokens } from './xml';

export interface Read { text: string; images: number }

const join = (lines: string[]): string => lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();

/** a part's path relative to another part ("../media/x" from "ppt/slides/slide1.xml") */
function resolvePart(from: string, target: string): string {
  if (target.startsWith('/')) return target.slice(1);
  const parts = from.split('/').slice(0, -1);
  for (const seg of target.split('/')) {
    if (seg === '..') parts.pop();
    else if (seg !== '.') parts.push(seg);
  }
  return parts.join('/');
}

/** a part's relationships: id → target part */
function rels(zip: Zip, part: string): Map<string, string> {
  const dir = part.split('/').slice(0, -1).join('/');
  const file = `${dir ? `${dir}/` : ''}_rels/${part.split('/').at(-1)}.rels`;
  const out = new Map<string, string>();
  const xml = zip.text(file);
  if (!xml) return out;
  for (const tk of tokens(xml)) {
    if (tk.t === 'open' && tk.name === 'Relationship') {
      const id = attr(tk.attrs, 'Id');
      const target = attr(tk.attrs, 'Target');
      if (id && target && attr(tk.attrs, 'TargetMode') !== 'External') out.set(id, resolvePart(part, target));
    }
  }
  return out;
}

// ---- Word -------------------------------------------------------------------------------------------------------

/** a list style's mark in the styles' map */
const LIST = -1;

/** a style's heading level: "heading 2" → 2, "Title" → 1, or an outline level; `LIST` for a list's */
function headingStyles(zip: Zip): Map<string, number> {
  const out = new Map<string, number>();
  const xml = zip.text('word/styles.xml');
  if (!xml) return out;
  let id: string | undefined;
  let level: number | undefined;
  for (const tk of tokens(xml)) {
    if (tk.t === 'open' && tk.name === 'w:style') { id = attr(tk.attrs, 'w:styleId'); level = undefined; }
    else if (tk.t === 'open' && tk.name === 'w:name' && id) {
      const name = (attr(tk.attrs, 'w:val') ?? '').toLowerCase();
      const h = /^heading\s*(\d)$/.exec(name);
      if (h) level = Math.min(6, Number(h[1]));
      else if (name === 'title') level = 1;
      // a list's style ("List Bullet", "List Paragraph"): its paragraphs are items
      else if (/^list/.test(name)) level = LIST;
    } else if (tk.t === 'open' && tk.name === 'w:outlineLvl' && id && level === undefined) {
      const n = Number(attr(tk.attrs, 'w:val'));
      if (Number.isFinite(n) && n < 9) level = Math.min(6, n + 1);
    } else if (tk.t === 'close' && tk.name === 'w:style') {
      if (id && level) out.set(id, level);
      id = undefined;
    }
  }
  return out;
}

export function readDocx(buf: Buffer): Read {
  const zip = new Zip(buf);
  const xml = zip.text('word/document.xml');
  if (xml === null) throw new Error('not a Word file (no word/document.xml)');
  const styles = headingStyles(zip);
  const out: string[] = [];
  let images = 0;
  // paragraphs inside a paragraph (a text box) join their outer one; tables inside a table join its cell
  let pDepth = 0;
  let para = '';
  let level = 0;
  let list = false;
  let inText = false;
  let skip = 0;
  let tblDepth = 0;
  let rows: string[][] = [];
  let row: string[] = [];
  let cellParts: string[] = [];
  const endPara = () => {
    const text = para.replace(/[ \t]+/g, ' ').trim();
    if (tblDepth > 0) { if (text) cellParts.push(text); }
    else if (text) out.push(level ? `${'#'.repeat(level)} ${text}` : list ? `- ${text}` : text, '');
    para = ''; level = 0; list = false;
  };
  for (const tk of tokens(xml)) {
    if (tk.t === 'text') { if (inText && !skip) para += tk.text; continue; }
    const open = tk.t === 'open';
    switch (tk.name) {
      case 'w:p':
        if (open && !tk.self) { if (pDepth++ > 0) para += ' '; }
        else if (!open && --pDepth === 0) endPara();
        break;
      case 'w:pStyle': if (open && pDepth === 1) { const l = styles.get(attr(tk.attrs, 'w:val') ?? '') ?? 0; if (l === LIST) list = true; else if (l) level = l; } break;
      case 'w:outlineLvl': if (open && pDepth === 1 && !level) { const n = Number(attr(tk.attrs, 'w:val')); if (n < 9) level = Math.min(6, n + 1); } break;
      case 'w:numPr': if (open) list = true; break;
      case 'w:t': inText = open && !tk.self; break;
      case 'w:tab': if (open) para += '\t'; break;
      case 'w:br': case 'w:cr': if (open) para += tblDepth ? ' / ' : ' '; break;
      // deleted text (tracked changes) and field codes are not what the page shows
      case 'w:delText': case 'w:instrText': if (!tk.self) skip += open ? 1 : -1; break;
      case 'wp:docPr':
        if (open) { images++; const d = attr(tk.attrs, 'descr') || attr(tk.attrs, 'title'); para += d ? ` (image, not read: ${d}) ` : ' (image, not read) '; }
        break;
      case 'w:tbl':
        if (open && !tk.self) { if (tblDepth++ === 0) rows = []; }
        else if (!open && --tblDepth === 0) { out.push(...pipeTable(rows), ''); rows = []; }
        break;
      case 'w:tr': if (tblDepth === 1) { if (open) row = []; else rows.push(row); } break;
      case 'w:tc': if (tblDepth === 1) { if (open) cellParts = []; else row.push(cellParts.join(' / ')); } break;
      case 'w:gridSpan':
        if (open && tblDepth === 1) { const n = Number(attr(tk.attrs, 'w:val')); for (let i = 1; i < Math.min(n, 50); i++) row.push(''); }
        break;
    }
  }
  return { text: join(out), images };
}

// ---- PowerPoint -------------------------------------------------------------------------------------------------

/** one slide (or notes page): its title, its other paragraphs and its tables, in order */
function readSlideXml(xml: string, notes = false): { title: string; lines: string[]; images: number } {
  const lines: string[] = [];
  let title = '';
  let images = 0;
  let isTitle = false;
  let skipShape = false;
  let spDepth = 0;
  let para = '';
  let inText = false;
  let tbl = 0;
  let rows: string[][] = [];
  let row: string[] = [];
  let cellParts: string[] = [];
  for (const tk of tokens(xml)) {
    if (tk.t === 'text') { if (inText) para += tk.text; continue; }
    const open = tk.t === 'open';
    switch (tk.name) {
      case 'p:sp': if (open && !tk.self) { if (spDepth++ === 0) { isTitle = false; skipShape = false; } } else if (!open) spDepth--; break;
      case 'p:ph': {
        if (!open) break;
        const type = attr(tk.attrs, 'type') ?? '';
        if (type === 'title' || type === 'ctrTitle') isTitle = true;
        // a notes page repeats the slide's picture and number
        if (notes && (type === 'sldImg' || type === 'sldNum' || type === 'hdr' || type === 'ftr' || type === 'dt')) skipShape = true;
        break;
      }
      case 'p:pic': if (open) images++; break;
      case 'a:t': inText = open && !tk.self; break;
      case 'a:br': if (open) para += ' '; break;
      case 'a:p':
        if (!open) {
          const text = para.replace(/[ \t]+/g, ' ').trim();
          para = '';
          if (!text || skipShape) break;
          if (tbl) cellParts.push(text);
          else if (isTitle && !notes) title = title ? `${title} ${text}` : text;
          else lines.push(text);
        }
        break;
      case 'a:tbl': if (open && !tk.self) { if (tbl++ === 0) rows = []; } else if (!open && --tbl === 0) { const t = pipeTable(rows); if (t.length) lines.push(t.join('\n')); } break;
      case 'a:tr': if (tbl === 1) { if (open) row = []; else rows.push(row); } break;
      case 'a:tc': if (tbl === 1) { if (open) cellParts = []; else row.push(cellParts.join(' / ')); } break;
    }
  }
  return { title, lines, images };
}

export function readPptx(buf: Buffer): Read {
  const zip = new Zip(buf);
  const pres = zip.text('ppt/presentation.xml');
  if (pres === null) throw new Error('not a PowerPoint file (no ppt/presentation.xml)');
  const r = rels(zip, 'ppt/presentation.xml');
  const order: string[] = [];
  for (const tk of tokens(pres)) {
    if (tk.t === 'open' && tk.name === 'p:sldId') { const t = r.get(attr(tk.attrs, 'r:id') ?? ''); if (t) order.push(t); }
  }
  const out: string[] = [];
  let images = 0;
  order.forEach((part, i) => {
    const xml = zip.text(part);
    if (xml === null) return;
    const s = readSlideXml(xml);
    images += s.images;
    out.push(`## Slide ${i + 1}${s.title ? `: ${s.title}` : ''}`, '');
    for (const l of s.lines) out.push(l, '');
    if (s.images && !s.lines.length && !s.title) out.push('(image, not read)', '');
    const notesPart = [...rels(zip, part).values()].find((t) => /notesSlides\/notesSlide\d+\.xml$/.test(t));
    const notesXml = notesPart ? zip.text(notesPart) : null;
    if (notesXml) {
      const n = readSlideXml(notesXml, true);
      if (n.lines.length) out.push(`> **Speaker notes:** ${n.lines.join(' / ')}`, '');
    }
  });
  return { text: join(out), images };
}

// ---- Excel ------------------------------------------------------------------------------------------------------

/** "BC12" → column 54 (0-based 54) */
function columnOf(ref: string): number {
  let n = 0;
  for (const ch of ref) {
    const c = ch.charCodeAt(0);
    if (c < 65 || c > 90) break;
    n = n * 26 + (c - 64);
  }
  return n - 1;
}

const ROWS_MAX = 100_000;
const COLS_MAX = 200;

/** a number as a sheet shows it: a whole number stored as 12.0 reads 12, float noise trimmed */
function numberText(v: string): string {
  const n = Number(v);
  if (!Number.isFinite(n) || v.trim() === '') return v;
  if (Number.isInteger(n)) return String(n);
  return String(Number(n.toPrecision(15)));
}

export function readXlsx(buf: Buffer): Read {
  const zip = new Zip(buf);
  const wb = zip.text('xl/workbook.xml');
  if (wb === null) throw new Error('not an Excel file (no xl/workbook.xml)');
  const r = rels(zip, 'xl/workbook.xml');
  const shared: string[] = [];
  const sst = zip.text('xl/sharedStrings.xml');
  if (sst) {
    let cur: string | null = null;
    let inT = false;
    let inRph = 0;
    for (const tk of tokens(sst)) {
      if (tk.t === 'text') { if (inT && cur !== null && !inRph) cur += tk.text; continue; }
      if (tk.name === 'si') { if (tk.t === 'open') cur = ''; else { shared.push(cur ?? ''); cur = null; } }
      else if (tk.name === 'rPh' && !(tk.t === 'open' && tk.self)) inRph += tk.t === 'open' ? 1 : -1; // phonetic guides
      else if (tk.name === 't') inT = tk.t === 'open' && !tk.self;
    }
  }
  const sheets: { name: string; part: string }[] = [];
  for (const tk of tokens(wb)) {
    if (tk.t === 'open' && tk.name === 'sheet') {
      const part = r.get(attr(tk.attrs, 'r:id') ?? '');
      if (part) sheets.push({ name: attr(tk.attrs, 'name') ?? '', part });
    }
  }
  const out: string[] = [];
  let images = 0;
  sheets.forEach((sh, i) => {
    const xml = zip.text(sh.part);
    out.push(`## Sheet ${i + 1}${sh.name ? `: ${sh.name}` : ''}`, '');
    if (xml === null) return;
    images += [...rels(zip, sh.part).values()].filter((t) => /drawings\//.test(t)).length;
    const grid: string[][] = [];
    let rowIdx = -1;
    let col = -1;
    let type = '';
    let value = '';
    let inV = false;
    let inIs = false;
    for (const tk of tokens(xml)) {
      if (tk.t === 'text') { if (inV) value += tk.text; continue; }
      const open = tk.t === 'open';
      if (tk.name === 'row' && open) {
        const n = Number(attr(tk.attrs, 'r'));
        rowIdx = Number.isFinite(n) && n > 0 ? n - 1 : rowIdx + 1;
        col = -1;
      } else if (tk.name === 'c') {
        if (open) {
          const ref = attr(tk.attrs, 'r');
          col = ref ? columnOf(ref) : col + 1;
          type = attr(tk.attrs, 't') ?? '';
          value = '';
          if (tk.self) continue;
        } else if (rowIdx >= 0 && rowIdx < ROWS_MAX && col >= 0 && col < COLS_MAX) {
          const text = type === 's' ? shared[Number(value)] ?? '' : type === 'b' ? (value === '1' ? 'TRUE' : 'FALSE') : type === 'str' || type === 'inlineStr' || type === 'e' ? value : numberText(value);
          if (text !== '') (grid[rowIdx] ??= [])[col] = text;
        }
      } else if (tk.name === 'v') inV = open && !tk.self;
      else if (tk.name === 'is') inIs = open && !tk.self;
      else if (tk.name === 't' && inIs) inV = open && !tk.self;
    }
    const rows = grid.filter(Boolean).map((r) => Array.from(r, (c) => c ?? ''));
    // empty columns at the end of every row are left out
    out.push(...pipeTable(rows), '');
  });
  return { text: join(out), images };
}

// ---- OpenDocument text --------------------------------------------------------------------------------------------

export function readOdt(buf: Buffer): Read {
  const zip = new Zip(buf);
  const xml = zip.text('content.xml');
  if (xml === null) throw new Error('not an OpenDocument file (no content.xml)');
  const out: string[] = [];
  let images = 0;
  let para: string | null = null;
  let depth = 0;
  let level = 0;
  let listDepth = 0;
  let tbl = 0;
  let rows: string[][] = [];
  let row: string[] = [];
  let cellParts: string[] = [];
  let inBody = false;
  const end = () => {
    const text = (para ?? '').replace(/[ \t]+/g, ' ').trim();
    if (tbl) { if (text) cellParts.push(text); }
    else if (text) out.push(level ? `${'#'.repeat(level)} ${text}` : listDepth ? `- ${text}` : text, '');
    para = null; level = 0;
  };
  for (const tk of tokens(xml)) {
    if (tk.t === 'text') { if (para !== null) para += tk.text; continue; }
    const open = tk.t === 'open';
    switch (tk.name) {
      case 'office:body': inBody = open; break;
      case 'text:h': case 'text:p':
        if (!inBody) break;
        if (open && !tk.self) {
          if (depth++ === 0) { para = ''; level = tk.name === 'text:h' ? Math.min(6, Number(attr(tk.attrs, 'text:outline-level') ?? 1) || 1) : 0; }
          else para += ' ';
        } else if (!open && --depth === 0) end();
        break;
      case 'text:s': if (open && para !== null) para += ' '.repeat(Math.min(Number(attr(tk.attrs, 'text:c') ?? 1) || 1, 20)); break;
      case 'text:tab': if (open && para !== null) para += '\t'; break;
      case 'text:line-break': if (open && para !== null) para += ' '; break;
      case 'text:list': if (!tk.self) listDepth += open ? 1 : -1; break;
      case 'draw:image': if (open) images++; break;
      case 'table:table': if (open && !tk.self) { if (tbl++ === 0) rows = []; } else if (!open && --tbl === 0) out.push(...pipeTable(rows), ''); break;
      case 'table:table-row': if (tbl === 1) { if (open) row = []; else rows.push(row); } break;
      case 'table:table-cell': if (tbl === 1) { if (open && !tk.self) cellParts = []; else if (open) row.push(''); else row.push(cellParts.join(' / ')); } break;
    }
  }
  return { text: join(out), images };
}
