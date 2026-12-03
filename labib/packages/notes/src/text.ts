/**
 * A note's words as the list and the search read them: Arabic letters folded so «إجتماع» finds «اجتماع», the first
 * words without Markdown's marks, the first picture, and a title when the note has none. Pure.
 */

/** letters folded for search: case, Arabic diacritics and tatweel, the alef, ta marbuta, alef maqsura and hamza forms */
export function fold(s: string): string {
  return s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[ً-ٰٟـ]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي');
}

/** the words of a search, folded */
export const terms = (query: string): string[] => fold(query).split(/\s+/).filter(Boolean);

/** a line of Markdown as plain words */
export function plainLine(line: string): string {
  return line
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^\s{0,3}(#{1,6}\s+|>\s*(\[![a-z]+\]\s*)?|[-*+]\s+(\[[ xX/]\]\s+)?|\d+[.)]\s+(\[[ xX/]\]\s+)?)/, '')
    .replace(/(\*\*|__|~~|`)/g, '')
    .replace(/(^|[\s(])[*_]([^*_\s][^*_]*)[*_]/g, '$1$2')
    .replace(/<[^>]+>/g, '')
    .replace(/\$(?=\S)([^$\n]*?\S)\$(?!\d)/g, (_m, tex: string) => mathWords(tex))
    .trim();
}

const TEX_SIGNS: Record<string, string> = { times: '×', cdot: '·', div: '÷', pm: '±', le: '≤', ge: '≥', ne: '≠', approx: '≈', infty: '∞' };
/** inline math in a line's preview: its signs, no delimiters or backslashes (`$12 \times p$` → `12 × p`) */
function mathWords(tex: string): string {
  return tex.replace(/\\([a-zA-Z]+)/g, (_m, cmd: string) => TEX_SIGNS[cmd] ?? cmd).replace(/[{}]/g, '').trim();
}

const FENCE = /^\s*(```|~~~|\$\$)/;

/** the note's first words: its text lines without the marks, code fences, math, rules or table dividers */
export function previewOf(body: string, max = 200): string {
  const out: string[] = [];
  let len = 0;
  let inFence = false;
  for (const raw of body.split('\n')) {
    if (FENCE.test(raw)) { inFence = !inFence; continue; }
    if (inFence) continue;
    if (/^\s*([-*_]\s*){3,}$/.test(raw) || /^\s*\|?[\s:|-]+\|[\s:|-]*$/.test(raw)) continue;
    const line = plainLine(raw.replace(/\|/g, ' ')).replace(/\s+/g, ' ');
    if (!line) continue;
    out.push(line);
    len += line.length + 1;
    if (len > max) break;
  }
  const text = out.join(' ');
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

/** the first picture in the note (`![…](src)`), its address as written */
export function firstImage(body: string): string | undefined {
  const m = /!\[[^\]]*\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/.exec(body);
  return m?.[1];
}

/** a title for a note with none: its first line of words, short */
export function titleFrom(body: string): string {
  for (const raw of body.split('\n')) {
    if (FENCE.test(raw)) continue;
    const line = plainLine(raw);
    if (line) return line.length > 120 ? `${line.slice(0, 119).trimEnd()}…` : line;
  }
  return '';
}

/** whether every search word is somewhere in the note (title, tags or words) */
export function matches(n: { title: string; body: string; tags: readonly string[] }, words: readonly string[]): boolean {
  if (!words.length) return true;
  const hay = fold(`${n.title}\n${n.tags.join(' ')}\n${n.body}`);
  return words.every((w) => hay.includes(w));
}

/** tags as kept: trimmed, without a leading #, once each whatever the case */
export function cleanTags(tags: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of tags) {
    const t = raw.trim().replace(/^#+/, '').trim().slice(0, 40);
    const k = fold(t);
    if (!t || seen.has(k)) continue;
    seen.add(k);
    out.push(t);
  }
  return out.slice(0, 30);
}
