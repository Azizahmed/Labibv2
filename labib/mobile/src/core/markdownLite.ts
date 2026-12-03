/**
 * A small reader for what a bot writes (Markdown), enough for a phone chat: paragraphs, headings, lists, checklists,
 * quotes, code blocks, and bold / code / links inside a line. Anything else stays as the text it is. No HTML, nothing executed:
 * a block is data for the screen to draw.
 */
import { TASK_MARK_RE } from '@labib/notes';

export type Inline = { kind: 'text' | 'bold' | 'italic' | 'code'; text: string } | { kind: 'link'; text: string; url: string };

export type Block =
  | { kind: 'paragraph'; inline: Inline[] }
  | { kind: 'heading'; level: 1 | 2 | 3; inline: Inline[] }
  | { kind: 'bullet'; inline: Inline[] }
  /**
   * a checklist's item (`- [ ]`, `- [x]`), as a note keeps it: `line` is its line in the text (Send to Tasks marks it),
   * `task` the task it was sent as (`<!-- task:<id> -->`, never drawn as words)
   */
  | { kind: 'check'; done: boolean; inline: Inline[]; line: number; task?: string }
  | { kind: 'number'; n: number; inline: Inline[] }
  | { kind: 'quote'; inline: Inline[] }
  | { kind: 'code'; text: string; lang: string }
  | { kind: 'rule' };

const INLINE = /(`[^`\n]+`)|(\*\*[^*\n]+\*\*)|(__[^_\n]+__)|(\[[^\]\n]+\]\((?:[^()\s]|\([^()\s]*\))+\))|(\*[^*\s][^*\n]*\*)/g;

/** A line's words with its bold, italic, code and links picked out. */
export function inline(text: string): Inline[] {
  const out: Inline[] = [];
  let at = 0;
  for (const m of text.matchAll(INLINE)) {
    const i = m.index ?? 0;
    if (i > at) out.push({ kind: 'text', text: text.slice(at, i) });
    const s = m[0];
    if (m[1]) out.push({ kind: 'code', text: s.slice(1, -1) });
    else if (m[2] || m[3]) out.push({ kind: 'bold', text: s.slice(2, -2) });
    else if (m[4]) {
      const link = /^\[([^\]]+)\]\((.+)\)$/.exec(s)!;
      // only web links are links; anything else (javascript:, intent:, a file) stays as its words
      out.push(/^https?:\/\//i.test(link[2]!) ? { kind: 'link', text: link[1]!, url: link[2]! } : { kind: 'text', text: link[1]! });
    } else out.push({ kind: 'italic', text: s.slice(1, -1) });
    at = i + s.length;
  }
  if (at < text.length) out.push({ kind: 'text', text: text.slice(at) });
  return out.length ? out : [{ kind: 'text', text }];
}

/** The text as blocks, in order. A code fence left open (the reply is still streaming) is a code block so far. */
export function blocks(markdown: string): Block[] {
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
  const out: Block[] = [];
  let para: string[] = [];
  const flush = () => {
    if (para.length) out.push({ kind: 'paragraph', inline: inline(para.join(' ')) });
    para = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const fence = /^\s*```\s*([\w+-]*)\s*$/.exec(line);
    if (fence) {
      flush();
      const code: string[] = [];
      i++;
      while (i < lines.length && !/^\s*```\s*$/.test(lines[i]!)) code.push(lines[i++]!);
      out.push({ kind: 'code', text: code.join('\n'), lang: fence[1] ?? '' });
      continue;
    }
    if (!line.trim()) { flush(); continue; }
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) { flush(); out.push({ kind: 'heading', level: Math.min(3, heading[1]!.length) as 1 | 2 | 3, inline: inline(heading[2]!.trim()) }); continue; }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) { flush(); out.push({ kind: 'rule' }); continue; }
    const check = /^\s*[-*+]\s+\[([ xX])\]\s+(.*)$/.exec(line);
    if (check) {
      flush();
      const sent = TASK_MARK_RE.exec(check[2]!);
      const words = sent ? `${check[2]!.slice(0, sent.index)}${check[2]!.slice(sent.index + sent[0].length)}`.trim() : check[2]!;
      out.push({ kind: 'check', done: check[1] !== ' ', inline: inline(words), line: i, ...(sent ? { task: sent[1]! } : {}) });
      continue;
    }
    const bullet = /^\s*[-*+]\s+(.*)$/.exec(line);
    if (bullet) { flush(); out.push({ kind: 'bullet', inline: inline(bullet[1]!) }); continue; }
    const number = /^\s*(\d+)[.)]\s+(.*)$/.exec(line);
    if (number) { flush(); out.push({ kind: 'number', n: Number(number[1]), inline: inline(number[2]!) }); continue; }
    const quote = /^\s*>\s?(.*)$/.exec(line);
    // a callout's head (`> [!tip] Decision`, as notes write them) reads as its title in bold
    const callout = quote && /^\[!\w+\][+-]?\s*(.*)$/.exec(quote[1]!);
    if (callout) { flush(); out.push({ kind: 'quote', inline: callout[1] ? [{ kind: 'bold', text: callout[1] }] : [] }); continue; }
    if (quote) { flush(); out.push({ kind: 'quote', inline: inline(quote[1]!) }); continue; }
    para.push(line.trim());
  }
  flush();
  return out;
}
