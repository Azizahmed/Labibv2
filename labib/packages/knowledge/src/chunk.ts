/**
 * A file's text into the pieces search finds and the outline the agent reads, by line number (1-based, inclusive) in
 * the text as it is kept, so `file_read_section` gives exactly what a hit or the outline points at.
 *
 * - Sections start at headings: Markdown's `#`, and a slide's, sheet's or page's line ("Slide 3: Title", "## Sheet 2:
 *   Costs", "## Page 4"), which is how `labib-doc read` and this package's own readers write them. Code, JSON and CSV
 *   have no headings.
 * - A section longer than `CHUNK_TOKENS` is cut between paragraphs, a table between rows; every piece of a table after
 *   its first carries the table's header row again (in what is indexed), so a figure deep in a sheet is found with its
 *   column's name. A CSV's header is its first line.
 * - Each piece keeps its heading path ("Budget › Salaries").
 */
import { estimateTokens } from './normalize';

/** about how long one piece is */
export const CHUNK_TOKENS = 450;

export type TextKind = 'markdown' | 'text' | 'code' | 'csv';
export type OutlineKind = 'heading' | 'slide' | 'sheet' | 'page';

export interface OutlineItem { kind: OutlineKind; level: number; title: string; startLine: number; endLine: number }
export interface Chunk { heading: string; startLine: number; endLine: number; text: string }
export interface Counts { headings: number; slides: number; sheets: number; pages: number; lines: number }
export interface Chunked { chunks: Chunk[]; outline: OutlineItem[]; counts: Counts }

const MD_HEADING = /^(#{1,6})[ \t]+(.+?)[ \t]*#*[ \t]*$/;
const PLAIN_MARK = /^(Slide|Sheet|Page)[ \t]+(\d+)(?::[ \t]*(.*))?$/;
const MARK_KIND: Record<string, OutlineKind> = { slide: 'slide', sheet: 'sheet', page: 'page' };

/** the line's heading, when it is one */
function headingOf(line: string): { level: number; title: string; kind: OutlineKind } | null {
  const md = MD_HEADING.exec(line);
  const title = md ? md[2]!.replace(/[*_`]/g, '').trim() : PLAIN_MARK.test(line.trim()) ? line.trim() : null;
  if (!title) return null;
  const mark = /^(Slide|Sheet|Page)[ \t]+\d+\b/.exec(title);
  const kind = mark ? MARK_KIND[mark[1]!.toLowerCase()]! : 'heading';
  // a slide, sheet or page opens a part of its own: nothing outside it is above it
  return { level: md && kind === 'heading' ? md[1]!.length : 1, title: title.slice(0, 200), kind };
}

/** splits a text into lines the way every reader here numbers them */
export const splitLines = (text: string): string[] => text.split(/\r\n|\r|\n/);

const isTableRow = (l: string): boolean => /^\s*\|/.test(l);
const isTableRule = (l: string): boolean => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(l);

interface Block { start: number; end: number; table: boolean }

/** a section's lines (0-based, inclusive) as paragraphs and tables */
function blocksOf(lines: string[], from: number, to: number, kind: TextKind): Block[] {
  const out: Block[] = [];
  if (kind === 'csv') {
    // one table of rows, below the header row (which every piece repeats)
    return to >= from ? [{ start: from, end: to, table: true }] : [];
  }
  let i = from;
  while (i <= to) {
    if (!lines[i]!.trim()) { i++; continue; }
    const table = kind !== 'code' && isTableRow(lines[i]!);
    let j = i;
    if (table) while (j + 1 <= to && isTableRow(lines[j + 1]!)) j++;
    else while (j + 1 <= to && lines[j + 1]!.trim() && !(kind !== 'code' && isTableRow(lines[j + 1]!))) j++;
    out.push({ start: i, end: j, table });
    i = j + 1;
  }
  return out;
}

/** the header rows of a table starting at `start` (its first row, and the rule under it when there is one) */
function tableHeader(lines: string[], start: number, end: number): { text: string; rows: number } {
  const rows = start + 1 <= end && isTableRule(lines[start + 1]!) ? 2 : 1;
  return { text: lines.slice(start, start + rows).join('\n'), rows };
}

export function chunkText(text: string, kind: TextKind = 'markdown', maxTokens = CHUNK_TOKENS): Chunked {
  const lines = splitLines(text);
  // a final newline is not a line of its own
  if (lines.length > 1 && lines.at(-1) === '') lines.pop();
  const counts: Counts = { headings: 0, slides: 0, sheets: 0, pages: 0, lines: lines.length };
  const outline: OutlineItem[] = [];
  /** where each section starts (0-based) with its heading path */
  const starts: { line: number; path: string }[] = [];
  const stack: { level: number; title: string }[] = [];

  if (kind === 'markdown' || kind === 'text') {
    let fence = false;
    lines.forEach((line, i) => {
      if (/^\s*(```|~~~)/.test(line)) fence = !fence;
      if (fence) return;
      const h = headingOf(line);
      if (!h) return;
      if (h.kind === 'heading') counts.headings++;
      else counts[`${h.kind}s` as 'slides' | 'sheets' | 'pages']++;
      while (stack.length && stack.at(-1)!.level >= h.level) stack.pop();
      stack.push({ level: h.level, title: h.title });
      outline.push({ kind: h.kind, level: h.level, title: h.title, startLine: i + 1, endLine: lines.length });
      starts.push({ line: i, path: stack.map((s) => s.title).join(' › ') });
    });
  }
  // each item runs to the line before the next one at its level or above
  for (let k = 0; k < outline.length; k++) {
    const it = outline[k]!;
    for (let m = k + 1; m < outline.length; m++) {
      if (outline[m]!.level <= it.level) { it.endLine = outline[m]!.startLine - 1; break; }
    }
  }
  if (!starts.length || starts[0]!.line > 0) starts.unshift({ line: 0, path: '' });

  const chunks: Chunk[] = [];
  const csvHeader = kind === 'csv' && lines.length ? { text: lines[0]!, line: 0 } : null;
  for (let s = 0; s < starts.length; s++) {
    const from = starts[s]!.line;
    const to = (s + 1 < starts.length ? starts[s + 1]!.line : lines.length) - 1;
    if (to < from) continue;
    const path = starts[s]!.path;
    const blocks = blocksOf(lines, csvHeader ? Math.max(from, 1) : from, to, kind);
    let cur: { start: number; end: number; parts: string[]; tokens: number } | null = null;
    const flush = () => {
      if (cur && cur.parts.length) chunks.push({ heading: path, startLine: cur.start + 1, endLine: cur.end + 1, text: cur.parts.join('\n') });
      cur = null;
    };
    const add = (start: number, end: number, body: string, repeat?: string) => {
      const tokens = estimateTokens(body);
      if (cur && cur.tokens + tokens > maxTokens) flush();
      if (!cur) cur = { start, end, parts: repeat ? [repeat] : [], tokens: repeat ? estimateTokens(repeat) : 0 };
      cur.parts.push(body);
      cur.end = end;
      cur.tokens += tokens;
    };
    for (const b of blocks) {
      const body = lines.slice(b.start, b.end + 1).join('\n');
      if (estimateTokens(body) <= maxTokens && !csvHeader) { add(b.start, b.end, body); continue; }
      // too long for one piece: row by row (a table, repeating its header), or line by line
      const header = csvHeader ? { text: csvHeader.text, rows: 0 } : b.table ? tableHeader(lines, b.start, b.end) : null;
      const first = csvHeader ? b.start : b.start + (header?.rows ?? 0);
      if (header && header.rows) add(b.start, first - 1, header.text);
      // a new piece of a table starts at its row, with the header in what is indexed
      for (let i = first; i <= b.end; i++) add(i, i, lines[i]!, header ? header.text : undefined);
      if (b.table) flush();
    }
    flush();
  }
  if (csvHeader && !chunks.length && lines.length) chunks.push({ heading: '', startLine: 1, endLine: 1, text: lines[0]! });
  return { chunks, outline, counts };
}

/**
 * The header row of the table a line is in, when the table starts above `startLine` (1-based), with its line number:
 * `file_read_section` puts it before rows read from the middle of a table. A CSV's is its first line.
 */
export function headerAbove(lines: string[], startLine: number, kind: TextKind): { text: string; line: number } | null {
  if (kind === 'csv') return startLine > 1 && lines.length ? { text: lines[0]!, line: 1 } : null;
  let i = startLine - 1;
  if (i <= 0 || !isTableRow(lines[i] ?? '')) return null;
  while (i - 1 >= 0 && isTableRow(lines[i - 1]!)) i--;
  if (i === startLine - 1) return null;
  const rows = i + 1 < lines.length && isTableRule(lines[i + 1]!) ? 2 : 1;
  if (i + rows > startLine - 1) return null;
  return { text: lines.slice(i, i + rows).join('\n'), line: i + 1 };
}
