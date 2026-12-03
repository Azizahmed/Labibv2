/**
 * A GitHub table in a note: read into rows and cells, drawn as a table while the cursor is elsewhere, and a new one
 * for the slash menu. Pure, so the tests read it without a window. (gonote's spreadsheet-style grid comes later.)
 */

export type Align = 'left' | 'center' | 'right' | null;
export interface TableData { head: string[]; align: Align[]; rows: string[][] }

/** one row's cells: split on `|` that aren't escaped or inside `code` */
export function splitRow(line: string): string[] {
  let s = line.trim();
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1);
  const cells: string[] = [];
  let cur = '';
  let code = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    if (c === '\\' && s[i + 1] === '|') { cur += '|'; i++; continue; }
    if (c === '`') code = !code;
    if (c === '|' && !code) { cells.push(cur.trim()); cur = ''; continue; }
    cur += c;
  }
  cells.push(cur.trim());
  return cells;
}

const DIVIDER = /^\s*\|?\s*:?-{1,}:?\s*(\|\s*:?-{1,}:?\s*)*\|?\s*$/;

/** a table's rows, or null when the text isn't one (a header row, then the divider) */
export function parseTable(src: string): TableData | null {
  const lines = src.split('\n').filter((l) => l.trim());
  if (lines.length < 2 || !DIVIDER.test(lines[1]!)) return null;
  const head = splitRow(lines[0]!);
  const align = splitRow(lines[1]!).map((c): Align => (c.startsWith(':') && c.endsWith(':') ? 'center' : c.endsWith(':') ? 'right' : c.startsWith(':') ? 'left' : null));
  const rows = lines.slice(2).map((l) => {
    const cells = splitRow(l);
    return head.map((_, i) => cells[i] ?? '');
  });
  return { head, align: head.map((_, i) => align[i] ?? null), rows };
}

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** a cell's words as HTML: escaped first, then `code`, **bold**, *italic* and ~~strike~~ (nothing else is let through) */
export function inlineHtml(s: string): string {
  const parts = s.split(/(`[^`]+`)/g);
  return parts.map((p) => {
    if (/^`[^`]+`$/.test(p)) return `<code>${esc(p.slice(1, -1))}</code>`;
    return esc(p)
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/__([^_]+)__/g, '<strong>$1</strong>')
      .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>')
      .replace(/~~([^~]+)~~/g, '<s>$1</s>');
  }).join('');
}

/** a new table for the slash menu: a header of `cols` named columns and two empty rows */
export function newTableMarkdown(colName: (n: number) => string, cols = 3, rows = 2): string {
  const head = Array.from({ length: cols }, (_, i) => colName(i + 1));
  const line = (cells: string[]) => `| ${cells.join(' | ')} |`;
  return [line(head), line(head.map(() => '---')), ...Array.from({ length: rows }, () => line(head.map(() => '   ')))].join('\n');
}
