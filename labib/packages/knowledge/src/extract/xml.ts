/** Just enough XML (and HTML) reading for the readers here: a flat walk over tags and text, entities decoded. */

export type Tok =
  | { t: 'open'; name: string; attrs: string; self: boolean }
  | { t: 'close'; name: string; attrs: ''; self: false }
  | { t: 'text'; text: string };

const NAMED: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00A0', shy: '', ndash: '–', mdash: '—', hellip: '…',
  lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', laquo: '«', raquo: '»', copy: '©', reg: '®', trade: '™', zwnj: '\u200C', zwj: '\u200D',
  lrm: '\u200E', rlm: '\u200F', bull: '•', middot: '·', times: '×', divide: '÷', deg: '°',
};

export function decodeEntities(s: string): string {
  if (!s.includes('&')) return s;
  return s.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (m, e: string) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m;
    }
    return NAMED[e.toLowerCase()] ?? m;
  });
}

/** every tag and text run, in order (comments, CDATA markers, processing instructions and doctypes skipped) */
export function* tokens(xml: string, lowerNames = false): Generator<Tok> {
  const re = /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<[!?][^>]*>|<(\/?)([A-Za-z_][\w:.-]*)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>|([^<]+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml))) {
    if (m[1] !== undefined) { yield { t: 'text', text: m[1] }; continue; }
    if (m[6] !== undefined) { yield { t: 'text', text: decodeEntities(m[6]) }; continue; }
    if (m[3] === undefined) continue;
    const name = lowerNames ? m[3].toLowerCase() : m[3];
    if (m[2] === '/') yield { t: 'close', name, attrs: '', self: false };
    else yield { t: 'open', name, attrs: m[4] ?? '', self: m[5] === '/' };
  }
}

/** one attribute's value from a tag's attribute text (`w:val`), decoded */
export function attr(attrs: string, name: string): string | undefined {
  const m = new RegExp(`(?:^|\\s)${name.replace(/[.:]/g, '\\$&')}\\s*=\\s*("([^"]*)"|'([^']*)')`).exec(attrs);
  return m ? decodeEntities(m[2] ?? m[3] ?? '') : undefined;
}

/** a cell's text for a pipe table: one line, no pipes of its own */
export const cell = (s: string): string => s.replace(/\s*\n\s*/g, ' / ').replace(/\|/g, '\\|').replace(/[ \t]+/g, ' ').trim();

/** rows into a pipe table (the first row is its header); [] when there is nothing in it */
export function pipeTable(rows: string[][]): string[] {
  const kept = rows.filter((r) => r.some((c) => c.trim()));
  if (!kept.length) return [];
  const width = Math.max(...kept.map((r) => r.length));
  const line = (r: string[]) => `| ${Array.from({ length: width }, (_, i) => cell(r[i] ?? '')).join(' | ')} |`;
  return [line(kept[0]!), `|${' --- |'.repeat(width)}`, ...kept.slice(1).map(line)];
}
