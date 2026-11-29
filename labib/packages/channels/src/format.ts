/**
 * A bot's Markdown in each platform's own format, cut to its length limit.
 *
 *  - Slack (mrkdwn): *bold*, _italic_, ~strike~, <url|text>, "• " lists, headings as bold; &, < and > escaped.
 *  - WhatsApp: *bold*, _italic_, ~strike~, "text (url)", "• " lists, headings as bold.
 *  - Discord: Markdown as it is (it reads it), headings beyond ### as bold.
 *  - Teams: Markdown as it is (`textFormat: markdown`), headings as bold.
 * Code (fenced and inline) is never touched but for Slack's escaping, and tables go in a code block everywhere, so
 * their columns line up. A cut never leaves a code block open: it is closed and opened again in the next message.
 */
export type Flavor = 'slack' | 'discord' | 'whatsapp' | 'teams';

/** Each platform's most per message (Slack's is its advice for `text`; Teams' is well under its 28 KB). */
export const LIMITS: Record<Flavor, number> = { slack: 3900, discord: 2000, whatsapp: 4096, teams: 7000 };

const FENCE = /^\s*(```|~~~)/;
const TABLE_ROW = /^\s*\|.*\|\s*$/;

export const escapeSlack = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** One line's inline Markdown (outside code spans) in Slack's or WhatsApp's marks. */
function inlineMarks(s: string, flavor: 'slack' | 'whatsapp'): string {
  return s.split(/(`[^`\n]+`)/).map((seg, i) => {
    if (i % 2 === 1) return flavor === 'slack' ? escapeSlack(seg) : seg;
    const links: string[] = [];
    let t = seg.replace(/\[([^\]\n]+)\]\((https?:\/\/[^)\s]+)\)/g, (_m, text: string, url: string) => {
      links.push(flavor === 'slack' ? `<${url}|${escapeSlack(text).replace(/\|/g, '¦')}>` : text === url ? url : `${text} (${url})`);
      return `\u0000${links.length - 1}\u0000`;
    });
    if (flavor === 'slack') t = escapeSlack(t);
    t = t
      .replace(/\*\*(?=\S)(.+?)(?<=\S)\*\*/g, '\u0001$1\u0001')
      .replace(/__(?=\S)(.+?)(?<=\S)__/g, '\u0001$1\u0001')
      .replace(/(^|[^\w*])\*(?=[^\s*])([^*\n]*?[^\s*])\*(?![\w*])/g, '$1_$2_')
      .replace(/~~(?=\S)(.+?)(?<=\S)~~/g, '~$1~')
      .replace(/\u0001/g, '*');
    return t.replace(/\u0000(\d+)\u0000/g, (_m, n: string) => links[Number(n)] ?? '');
  }).join('');
}

/** Markdown → the platform's format (before cutting). */
export function toPlatform(md: string, flavor: Flavor): string {
  const out: string[] = [];
  const lines = md.replace(/\r\n?/g, '\n').split('\n');
  let fence = false;
  let table = false;
  const marks = flavor === 'slack' || flavor === 'whatsapp';
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (FENCE.test(line)) {
      // Slack and WhatsApp show a fence's language as the code's first line: it goes
      out.push(fence || !marks ? line.trimEnd() : line.replace(/^(\s*)(```|~~~).*$/, '$1$2'));
      fence = !fence;
      continue;
    }
    if (fence) { out.push(flavor === 'slack' ? escapeSlack(line) : line); continue; }
    if (TABLE_ROW.test(line)) {
      if (!table) { out.push('```'); table = true; }
      out.push(flavor === 'slack' ? escapeSlack(line.trim()) : line.trim());
      if (!TABLE_ROW.test(lines[i + 1] ?? '')) { out.push('```'); table = false; }
      continue;
    }
    const h = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
    if (h) {
      const level = h[1]!.length;
      const text = h[2]!;
      if (flavor === 'discord' && level <= 3) out.push(line);
      else if (marks) out.push(`*${inlineMarks(text.replace(/\*\*/g, ''), flavor)}*`);
      else out.push(`**${text.replace(/\*\*/g, '')}**`);
      continue;
    }
    if (marks && /^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) { out.push('———'); continue; }
    const bullet = /^(\s*)[-*+]\s+(.*)$/.exec(line);
    if (marks && bullet) { out.push(`${bullet[1]}• ${inlineMarks(bullet[2]!, flavor)}`); continue; }
    if (marks) {
      const quote = /^(\s*>\s?)(.*)$/.exec(line);
      out.push(quote ? `${flavor === 'slack' ? '>' : '> '}${inlineMarks(quote[2]!, flavor)}` : inlineMarks(line, flavor));
      continue;
    }
    out.push(line);
  }
  if (fence || table) out.push('```');
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** A line too long for one message, cut at spaces where it can. */
function hardSplit(line: string, max: number): string[] {
  const out: string[] = [];
  let rest = line;
  while (rest.length > max) {
    const at = rest.lastIndexOf(' ', max);
    const cut = at > max / 2 ? at : max;
    out.push(rest.slice(0, cut));
    rest = rest.slice(cut).replace(/^ /, '');
  }
  out.push(rest);
  return out;
}

/**
 * Text cut into messages of at most `max` characters, between lines (a blank line when there is one near the end),
 * a code block that runs across a cut closed and opened again.
 */
export function chunk(text: string, max: number): string[] {
  const t = text.trim();
  if (!t) return [];
  if (t.length <= max) return [t];
  const out: string[] = [];
  let cur: string[] = [];
  let len = 0;
  /** the opening line of the code block `cur` ends inside, if any */
  let fence: string | null = null;
  const push = (lines: string[], open: string | null) => {
    const body = lines.join('\n');
    if (body.trim() && body.trim() !== open) out.push(open ? `${body}\n\`\`\`` : body);
  };
  const flush = () => {
    // prefer to cut at the last blank line outside code in the second half of what is gathered
    let at = -1;
    let inside = false;
    for (let i = 0; i < cur.length; i++) {
      if (FENCE.test(cur[i]!)) inside = !inside;
      else if (!inside && cur[i] === '' && i > cur.length / 2) at = i;
    }
    if (at > 0) {
      const keep = cur.slice(at + 1);
      push(cur.slice(0, at), null);
      cur = keep;
      len = keep.reduce((n, l) => n + l.length + 1, 0);
      return;
    }
    push(cur, fence);
    cur = fence ? [fence] : [];
    len = fence ? fence.length + 1 : 0;
  };
  for (const line of t.split('\n')) {
    const room = max - 8 - (fence ? fence.length + 1 : 0);
    for (const piece of line.length > room ? hardSplit(line, room) : [line]) {
      while (len + piece.length + 1 + (fence ? 4 : 0) > max && cur.length && !(cur.length === 1 && cur[0] === fence)) flush();
      cur.push(piece);
      len += piece.length + 1;
    }
    if (FENCE.test(line)) fence = fence ? null : line.trim();
  }
  push(cur, null);
  return out.map((m) => m.trim()).filter(Boolean);
}

/** Markdown as the platform's messages. */
export const platformChunks = (md: string, flavor: Flavor): string[] => chunk(toPlatform(md, flavor), LIMITS[flavor]);

/** What a platform's own formatting in a message says, as plain words for the bot (Slack's <url|text>, &amp;…). */
export function fromSlack(text: string): string {
  return text
    .replace(/<(https?:\/\/[^|>]+)\|([^>]+)>/g, (_m, url: string, label: string) => (label === url ? url : `${label} (${url})`))
    .replace(/<(https?:\/\/[^>]+)>/g, '$1')
    .replace(/<mailto:([^|>]+)\|[^>]+>/g, '$1')
    .replace(/<#[A-Z0-9]+\|([^>]+)>/g, '#$1')
    .replace(/<!(here|channel|everyone)>/g, '@$1')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
}

/** Teams' HTML-ish text (its mentions are `<at>Name</at>`) as plain words. */
export function fromTeamsHtml(text: string): string {
  return text
    .replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>\s*<p>/gi, '\n\n').replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
    .trim();
}
