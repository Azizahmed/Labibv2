/**
 * A team's room as a person reads it (owner, 2026-12-28): what the agents say to each other folds into rows ("Hind →
 * Mansour" and the message in one line, opened for the rest), and what is meant for the person stands apart as a card.
 * What's here has no React and no words: which message is which, and what a row says. The desktop's room draws it
 * (apps/desktop features/groups/RoomTalk.tsx).
 */
import { groupRecipients, type GroupBot } from '@appubot/chat-core';
import type { GroupMessage } from '@appubot/protocol';

/** the longest line a row makes up from a message that brought none of its own */
const LINE_MAX = 120;
/** a first sentence shorter than this ("Thanks.") says too little alone: the next one joins it */
const LINE_MIN = 16;
/** the longest heading that stands as a card's title */
const TITLE_MAX = 90;

const LETTER = /[\p{L}\p{N}_]/u;

/** Markdown as plain words, on one line. */
export function plainLine(md: string): string {
  return md
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/(^|\n)\s*(?:#{1,6}|>|[-*•]|\d+[.)])\s+/g, '$1')
    .replace(/\*\*|__|~~|`/g, '')
    .replace(/(^|\s)@(?=\p{L})/gu, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

/** A text that opens by naming a member ("@Hind: check it", "- **@Hind** check it"): who, and what follows. */
export function leadMention<B extends GroupBot>(text: string, members: readonly B[]): { bot: B; rest: string } | null {
  const open = /^\s*(?:(?:[-•*]|\d+[.)])\s+)?(\*\*)?@/.exec(text);
  if (!open) return null;
  const after = text.slice(open[0].length);
  const bot = [...members].sort((a, b) => b.name.length - a.name.length)
    .find((b) => b.name && after.toLowerCase().startsWith(b.name.toLowerCase()) && !LETTER.test(after.charAt(b.name.length)));
  if (!bot) return null;
  let rest = after.slice(bot.name.length);
  if (open[1]) {
    const shut = /^\s*[:،,]?\s*\*\*/.exec(rest);
    if (!shut) return null;
    rest = rest.slice(shut[0].length);
  }
  // "@Hind's numbers", "@Hind.": the name is part of the sentence and stays
  if (rest && !/^[\s:،,–—-]/.test(rest)) return null;
  rest = rest.replace(/^\s*[:،,–—-]?\s*/, '');
  return { bot, rest };
}

/** what a row shows folded (`gist`) and what it opens to (`body`, '' when the line is all there is) */
export interface RoomWords { gist: string; body: string }

/** A message's line made from its own first words, for one that brought none (an older message, an older computer). */
export function firstWords(text: string): RoomWords {
  const t = text.trim();
  const nl = t.indexOf('\n');
  const line = (nl < 0 ? t : t.slice(0, nl)).trim();
  const rest = nl < 0 ? '' : t.slice(nl + 1).trim();
  const cut = (s: string): RoomWords => {
    const p = plainLine(s);
    return p.length <= LINE_MAX ? { gist: p, body: t } : { gist: `${p.slice(0, LINE_MAX).replace(/\s+\S*$/, '')}…`, body: t };
  };
  const heading = /^#{1,6}\s+(.+)$/.exec(line);
  if (heading && plainLine(heading[1]!).length <= LINE_MAX) return { gist: plainLine(heading[1]!), body: rest };
  // a list, a table, a quote or code opens it: its words in short, the whole of it under them
  if (heading || /^(?:[-*•>|]|\d+[.)]\s|```)/.test(line)) return cut(t);
  let end = 0;
  for (const m of line.matchAll(/[.!?؟…]+(?=\s|$)/g)) { end = m.index + m[0].length; if (end >= LINE_MIN) break; }
  if (end < LINE_MIN) end = line.length;
  let first = line.slice(0, end);
  // never cut inside bold or code
  if ((first.match(/\*\*/g)?.length ?? 0) % 2 || (first.match(/`/g)?.length ?? 0) % 2) { first = line; end = line.length; }
  const gist = plainLine(first).replace(/(?<![.])[.:]$/, '');
  if (gist.length > LINE_MAX) return cut(t);
  return { gist, body: [line.slice(end).trim(), rest].filter(Boolean).join('\n\n') };
}

/** A message under the line it came with: without its first sentence when that says the same line again. */
function underLine(gist: string, text: string): string {
  const own = firstWords(text);
  const same = (s: string) => plainLine(s).replace(/[.:!؟?،,\s]+$/, '').toLowerCase();
  return same(own.gist) === same(gist) ? own.body : text;
}

/** One agent's words to one or more others, as a row of the talk. */
export interface TalkRow extends RoomWords { key: string; m: GroupMessage; to: GroupBot[]; /** the row's own words, for Copy */ text: string }

/**
 * A message between agents as rows: one, or one for each it gives a part to when every paragraph group opens with
 * another member's name ("@Hind … @Sultan …" on lines of their own), so each reads as said to that one.
 */
export function talkRows(m: GroupMessage, to: GroupBot[], members: readonly GroupBot[]): TalkRow[] {
  if (to.length > 1) {
    const parts: { bot: GroupBot; lines: string[] }[] = [];
    let loose = false;
    for (const line of m.text.trim().split('\n')) {
      const lead = leadMention(line, members);
      if (lead && !parts.some((p) => p.bot.id === lead.bot.id)) parts.push({ bot: lead.bot, lines: [lead.rest] });
      else if (parts.length) parts[parts.length - 1]!.lines.push(line);
      else if (line.trim()) loose = true;
    }
    if (!loose && parts.length === to.length && parts.every((p) => to.some((b) => b.id === p.bot.id) && p.lines.join('').trim())) {
      return parts.map((p) => { const text = p.lines.join('\n').trim(); return { key: `${m.id}:${p.bot.id}`, m, to: [p.bot], text, ...firstWords(text) }; });
    }
  }
  const lead = to.length === 1 ? leadMention(m.text, members) : null;
  const text = (lead && lead.bot.id === to[0]!.id && lead.rest.trim() ? lead.rest : m.text).trim();
  const words = m.gist ? { gist: m.gist, body: underLine(m.gist, text) } : text ? firstWords(text) : { gist: (m.files ?? []).map((f) => f.name).join('، '), body: '' };
  return [{ key: m.id, m, to, text, ...words }];
}

/** The agents' message for the person, as a card: a title when it has one (its line, or the heading it opens with). */
export function cardWords(m: Pick<GroupMessage, 'text' | 'gist'>): { title: string; body: string } {
  const text = m.text.trim();
  if (m.gist) return { title: m.gist, body: underLine(m.gist, text) };
  const heading = /^#{1,6}\s+(.+?)\s*(?:\n|$)/.exec(text);
  const title = heading ? plainLine(heading[1]!) : '';
  return title && title.length <= TITLE_MAX ? { title, body: text.slice(heading![0].length).trim() } : { title: '', body: text };
}

/** The core's note that the agents reached their limit (services/groups.ts `note`): after how many messages. */
export function pausedAfter(m: Pick<GroupMessage, 'from' | 'text'>): number | null {
  if (m.from.kind !== 'system') return null;
  const hit = /^Paused: the bots have sent each other (\d+) messages since you last wrote\./.exec(m.text);
  return hit ? Number(hit[1]) : null;
}

const CARRY_ON = /^(?:متابعة|تابعوا|تابع|أكملوا|اكملوا|أكمل|اكمل|كملوا|كمل|استمروا|استمر|واصلوا|واصل|continue|carry on|go on|keep going|proceed)$/i;
/** A message that only sends the agents on ("متابعة", "continue"). */
export const isCarryOn = (m: Pick<GroupMessage, 'from' | 'text' | 'files'>): boolean =>
  m.from.kind === 'user' && !m.files?.length && CARRY_ON.test(m.text.replace(/[.!،,\s]+$/, '').trim());

export type TalkPart =
  | { kind: 'row'; row: TalkRow }
  /** the agents reached their limit; `went`: the person sent them on */
  | { kind: 'pause'; key: string; count: number; went: boolean }
  /** another line of Labib's own, between the agents' messages */
  | { kind: 'note'; key: string; m: GroupMessage };

export type RoomItem =
  | { kind: 'date'; key: string; label: string }
  | { kind: 'mine'; key: string; m: GroupMessage }
  | { kind: 'card'; key: string; m: GroupMessage }
  | { kind: 'note'; key: string; m: GroupMessage }
  | { kind: 'talk'; key: string; parts: TalkPart[] };

/**
 * The room's messages, oldest first and each with its date line when it has one, as what is drawn: the person's own,
 * the cards meant for them, and between those the agents' talk, a stretch of it together. A pause the person only
 * answered with "continue" is one line of that talk, not a note and a message.
 */
export function roomItems(rows: readonly { m: GroupMessage; label: string | null }[], members: readonly GroupBot[], lead?: GroupBot): RoomItem[] {
  const out: RoomItem[] = [];
  let talk: Extract<RoomItem, { kind: 'talk' }> | null = null;
  const inTalk = (key: string): TalkPart[] => {
    if (!talk) { talk = { kind: 'talk', key: `talk:${key}`, parts: [] }; out.push(talk); }
    return talk.parts;
  };
  for (let i = 0; i < rows.length; i++) {
    const { m, label } = rows[i]!;
    if (label) { talk = null; out.push({ kind: 'date', key: `date:${m.id}`, label }); }
    if (m.from.kind === 'user') { talk = null; out.push({ kind: 'mine', key: m.id, m }); continue; }
    if (m.from.kind === 'system') {
      const count = pausedAfter(m);
      if (count !== null) {
        const next = rows[i + 1];
        const went = !!next && !next.label && isCarryOn(next.m);
        inTalk(m.id).push({ kind: 'pause', key: m.id, count, went });
        if (went) i++;
      } else if (talk) inTalk(m.id).push({ kind: 'note', key: m.id, m });
      else out.push({ kind: 'note', key: m.id, m });
      continue;
    }
    const named = m.mentions.flatMap((id) => members.filter((b) => b.id === id));
    const to = groupRecipients({ from: m.from, mentions: named, members, lead });
    // it named someone who has left the team since: still said to an agent, not to the person
    if (!to.length && !m.mentions.some((id) => id !== m.from.botId)) { talk = null; out.push({ kind: 'card', key: m.id, m }); continue; }
    for (const row of talkRows(m, to, members)) inTalk(m.id).push({ kind: 'row', row });
  }
  return out;
}

/** a path's link in a room message's Markdown (a fragment, as a mention's is), drawn as a chip with the file's name */
export const PATH_HREF = '#labib-path:';
const PATH = String.raw`(?:[A-Za-z]:[\\/]|/(?:home|Users|root|mnt|data|tmp|workspace|workspaces|srv|var|opt)/)`;
const IN_CODE = new RegExp(`^${PATH}[^\`\\n]*\\.[A-Za-z0-9]{1,8}$`);
const BARE = new RegExp(`(^|[\\s«"'])(${PATH}[^\\s\`"'<>()«»،؛]+\\.[A-Za-z0-9]{1,8})(?![\\w/\\\\])`, 'g');

/** A file's whole path in a message as just its name (the chip keeps the path); code blocks stay as written. */
export function linkPaths(text: string): string {
  if (!/[\\/]/.test(text)) return text;
  const link = (path: string) => `[${path.split(/[\\/]/).pop()!.replace(/[[\]\\*_`]/g, '\\$&')}](${PATH_HREF}${encodeURIComponent(path).replace(/[()]/g, (c) => `%${c.charCodeAt(0).toString(16)}`)})`;
  return text.split(/(```[\s\S]*?(?:```|$)|`[^`\n]*`)/).map((piece, i) => {
    if (i % 2) return !piece.startsWith('```') && IN_CODE.test(piece.slice(1, -1)) ? link(piece.slice(1, -1)) : piece;
    return piece.replace(BARE, (_, before: string, path: string) => `${before}${link(path)}`);
  }).join('');
}

/** The path a link of `linkPaths` carries, or null for any other link. */
export function pathOfHref(href: string | undefined): string | null {
  if (!href?.startsWith(PATH_HREF)) return null;
  try { return decodeURIComponent(href.slice(PATH_HREF.length)); } catch { return null; }
}
