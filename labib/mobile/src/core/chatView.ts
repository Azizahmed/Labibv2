/**
 * A thread's messages as the rows the chat draws (and a room's messages likewise): what the person said, what the bot
 * said, and what the bot did meanwhile, compactly. A reply is drawn as the desktop's answers view draws it: its parts
 * in order (`blocks`: words in bubbles, the bot's cards, pictures inline, files as tiles, forms, what it learned), with
 * its tool calls folded into one "Worked for …" line that opens to a list (chat-core's `toolSentence` words each).
 * Pure: the screen only draws rows.
 */
import { translate } from './i18n';
import { learnedLine, type LearnedLine, type LearnedPart } from './learned';
import { isLocalId, messageRawText, sentenceText, splitFileLines, toolSentence, withoutNoReply, groupAuthorName, type ToolCallPart } from '@appubot/chat-core';
import { unreadMark, type FileAttachment, type GroupMessage, type Message, type Part } from '@appubot/protocol';
import { refusalWords, toolLineText } from '@labib/outward';

export interface Step {
  id: string;
  /** "Ran npm test", "Read src/app.ts", in chat-core's words */
  text: string;
  status: 'running' | 'done' | 'failed';
}

export interface Question { id: string; text: string; options: string[]; answered: boolean; answer?: string }

export type QuestionPart = Extract<Part, { type: 'question' }>;
export type CardPart = Extract<Part, { type: 'component' }>;

/** A picture to show as itself: bytes the message carries, or a file on the computer (fetched through the channel). */
export type Picture =
  | { kind: 'data'; mimeType: string; data: string }
  | { kind: 'file'; file: Pick<FileAttachment, 'id' | 'name' | 'mimeType' | 'url' | 'size'> }
  | { kind: 'url'; url: string; mimeType: string };

/** One piece of a reply, in the order the bot gave them. */
export type Block =
  | { kind: 'text'; key: string; text: string }
  | { kind: 'card'; key: string; part: CardPart }
  /** pictures side by side (consecutive ones share one box, as the desktop's `ImageBox`) */
  | { kind: 'pictures'; key: string; pictures: Picture[] }
  | { kind: 'file'; key: string; file: FileAttachment }
  /** a visual reply (`show_page`): an HTML page kept as a file */
  | { kind: 'page'; key: string; title: string; file: FileAttachment }
  | { kind: 'form'; key: string; part: QuestionPart }
  /** a multiple-choice question (`ask_user`), where it was asked */
  | { kind: 'question'; key: string; question: Question }
  /** a connector's app (MCP Apps), as one plain line */
  | { kind: 'app'; key: string; text: string }
  /** a note in the reply; `learned`: what the bot learned from the chat on its own, with Undo, or waits for the person to keep */
  | { kind: 'note'; key: string; text: string; level: 'info' | 'warning' | 'error'; learned?: LearnedLine };

export type Row =
  | {
      kind: 'user';
      id: string;
      text: string;
      /** files named by "Files: /path" lines or attached (not pictures: those are in `pictures`) */
      files: string[];
      pictures: Picture[];
      /** `sent`, or while it is on its way / failed to go (a local copy that the computer has not confirmed yet) */
      state: 'sent' | 'sending' | 'failed';
      /** a spoken message: its length and its waveform's seed (the recording's id), drawn over the words heard (wave 3 #1) */
      voice?: { ms: number; seed: string };
      /** the bot never read it: taken back while it waited, or dropped by a Stop */
      notRead?: boolean;
      createdAt: number;
    }
  | {
      kind: 'agent';
      id: string;
      /** its words (text parts and apps' lines), joined: for previews and copying */
      text: string;
      blocks: Block[];
      steps: Step[];
      /** the reply is still being written */
      streaming: boolean;
      /** it is thinking or working but has said nothing yet */
      working: boolean;
      /** how long it worked, once settled (ms), when it did any work */
      workedMs?: number;
      error?: string;
      stopped: boolean;
      /** the latest multiple-choice question (`ask_user`); it is drawn as a block where it was asked */
      question?: Question;
      /** the bot that wrote it when it is another bot's answer (a hand-off) */
      from?: string;
      /** that bot's id, for its face and colour (wave 3 #1) */
      fromId?: string;
      createdAt: number;
    }
  | { kind: 'notice'; id: string; text: string; level: 'info' | 'warning' | 'error'; learned?: LearnedLine; createdAt: number };

const NONE: ReadonlySet<string> = new Set();
const running = (m: Pick<Message, 'status'>) => m.status === 'streaming';

const PICTURE_EXT = /\.(png|jpe?g|gif|webp|heic|heif|bmp)$/i;
/** A file that is a picture (shown as itself, not as a tile). SVG isn't: the phone's image view can't draw it. */
export const isPictureFile = (f: Pick<FileAttachment, 'mimeType' | 'name'>): boolean =>
  (/^image\//.test(f.mimeType) && !/svg/.test(f.mimeType)) || (!f.mimeType && PICTURE_EXT.test(f.name));

function stepOf(part: ToolCallPart, live: boolean): Step {
  const isRunning = live && (part.status === 'pending' || part.status === 'in_progress');
  return {
    id: part.toolCallId,
    text: sentenceText(toolSentence(part, isRunning)),
    status: isRunning ? 'running' : part.status === 'failed' ? 'failed' : 'done',
  };
}

/**
 * A connector's app (MCP Apps, an `app` part) where it can't be drawn: one plain line naming it (its connector and its
 * tool, no words of either language), then the tool's own words.
 */
export function appLine(p: Extract<Part, { type: 'app' }>): string {
  const words = p.text.replace(/\s+/g, ' ').trim();
  const head = `[${p.connector} · ${p.title ?? p.tool}]`;
  return words ? `${head} ${words.length > 600 ? `${words.slice(0, 599)}…` : words}` : head;
}

function pictureOf(p: Part): Picture | null {
  if (p.type === 'image') {
    if (p.data) return { kind: 'data', mimeType: p.mimeType, data: p.data };
    if (p.url) return { kind: 'url', url: p.url, mimeType: p.mimeType };
    if (p.fileId) return { kind: 'url', url: `/files/${p.fileId}`, mimeType: p.mimeType };
    return null;
  }
  if (p.type === 'file' && isPictureFile(p.file)) return { kind: 'file', file: p.file };
  return null;
}

/** A reply's parts as blocks, in order; consecutive pictures share one block. */
export function blocksOf(parts: readonly Part[]): Block[] {
  const out: Block[] = [];
  parts.forEach((p, i) => {
    const key = String(i);
    const pic = pictureOf(p);
    if (pic) {
      const last = out[out.length - 1];
      if (last?.kind === 'pictures') last.pictures.push(pic);
      else out.push({ kind: 'pictures', key, pictures: [pic] });
      return;
    }
    switch (p.type) {
      case 'text': if (p.text.trim()) out.push({ kind: 'text', key, text: p.text.trim() }); return;
      case 'component': out.push({ kind: 'card', key: `c-${p.id}`, part: p }); return;
      case 'file': out.push({ kind: 'file', key, file: p.file }); return;
      case 'page': out.push({ kind: 'page', key, title: p.title, file: p.file }); return;
      case 'question':
        out.push(p.form
          ? { kind: 'form', key: `q-${p.questionId}`, part: p }
          : { kind: 'question', key: `q-${p.questionId}`, question: { id: p.questionId, text: p.question, options: p.options, answered: p.answer !== undefined, ...(p.answer !== undefined ? { answer: p.answer } : {}) } });
        return;
      case 'app': out.push({ kind: 'app', key, text: appLine(p) }); return;
      case 'system':
        out.push({ kind: 'note', key, text: p.text, level: p.level, ...(p.learned ? { learned: learnedLine({ ...p, learned: p.learned }) } : {}) });
        return;
      default: return;
    }
  });
  return out;
}

/** The text a reply shows: its text parts in order (a thought is not shown; the "working" line stands for it), and its apps' lines. */
function visibleText(parts: readonly Part[]): string {
  return parts.map((p) => (p.type === 'text' ? p.text : p.type === 'app' ? appLine(p) : '')).filter(Boolean).join('\n\n').trim();
}

/** How long a settled reply worked: its tools' first start to their last end, else the message's own life. */
export function workedFor(m: Pick<Message, 'parts' | 'createdAt' | 'updatedAt'>): number | undefined {
  const tools = m.parts.filter((p): p is ToolCallPart => p.type === 'tool_call');
  if (!tools.length) return undefined;
  const starts = tools.map((t) => t.startedAt).filter((x): x is number => typeof x === 'number');
  const ends = tools.map((t) => t.endedAt).filter((x): x is number => typeof x === 'number');
  const from = starts.length ? Math.min(...starts, m.createdAt) : m.createdAt;
  const to = Math.max(m.updatedAt, ...ends);
  return to > from ? to - from : undefined;
}

/** A message as a row, or null when there is nothing to draw (a reply's empty shell that isn't working). `failed`: ids of sends that did not go. */
export function rowOf(m: Message, failed: ReadonlySet<string> = NONE): Row | null {
  if (m.role === 'user') {
    const raw = messageRawText(m);
    const { body, paths } = splitFileLines(raw);
    const pictures = m.parts.flatMap((p) => { const pic = pictureOf(p); return pic ? [pic] : []; });
    const files = [
      ...paths.map((p) => p.split(/[\\/]/).pop() ?? p),
      ...m.parts.flatMap((p) => (p.type === 'file' && !isPictureFile(p.file) ? [p.file.name] : [])),
    ];
    const voice = m.parts.find((p) => p.type === 'voice');
    const text = body || (voice && voice.type === 'voice' ? voice.transcript ?? '' : '');
    if (!text && !files.length && !pictures.length) return null;
    return {
      kind: 'user', id: m.id, text, files, pictures, state: failed.has(m.id) ? 'failed' : isLocalId(m.id) ? 'sending' : 'sent',
      // LABIB: a spoken message shows as its words alone: voices stay out of the chat (feedback 2026-12-21)
      createdAt: m.createdAt,
    };
  }
  const live = running(m);
  const steps = m.parts.flatMap((p) => (p.type === 'tool_call' ? [stepOf(p, live)] : []));
  const text = visibleText(m.parts);
  const blocks = blocksOf(m.parts);
  const asked = m.parts.flatMap((p) => (p.type === 'question' && !p.form ? [p] : [])).at(-1);
  const system = m.parts.flatMap((p) => (p.type === 'system' ? [p] : []));
  if (m.via === 'system' && !text && system.length) {
    const learned = system.find((s): s is LearnedPart => !!s.learned);
    return {
      kind: 'notice', id: m.id, text: system.map((s) => s.text).join('\n'),
      level: system.some((s) => s.level === 'error') ? 'error' : system.some((s) => s.level === 'warning') ? 'warning' : 'info',
      ...(learned ? { learned: learnedLine(learned) } : {}),
      createdAt: m.createdAt,
    };
  }
  const question: Question | undefined = asked ? { id: asked.questionId, text: asked.question, options: asked.options, answered: asked.answer !== undefined, ...(asked.answer !== undefined ? { answer: asked.answer } : {}) } : undefined;
  // asking the person (a question, a form) isn't working: the card says what it waits for
  const working = live && !text && !blocks.length && !question;
  if (!blocks.length && !steps.length && !working && !question && !m.error) return null;
  const worked = live ? undefined : workedFor(m);
  return {
    kind: 'agent', id: m.id, text, blocks, steps, streaming: live, working,
    ...(worked !== undefined ? { workedMs: worked } : {}),
    ...(m.status === 'error' ? { error: m.error ?? '' } : {}),
    stopped: m.status === 'cancelled',
    ...(question ? { question } : {}),
    ...(m.from ? { from: m.from.name, fromId: m.from.botId } : {}),
    createdAt: m.createdAt,
  };
}

/** The thread's rows, oldest first. */
export function rowsOf(messages: readonly Message[], failed: ReadonlySet<string> = NONE): Row[] {
  // an empty stopped reply says which message it is about (protocol `unreadMark`)
  const notRead = new Set(messages.flatMap((m) => unreadMark(m) ?? []));
  return messages.flatMap((m) => {
    const r = rowOf(m, failed);
    return !r ? [] : r.kind === 'user' && notRead.has(r.id) ? [{ ...r, notRead: true }] : [r];
  });
}

/** Whether a turn is running in the thread: its latest reply is still being written. */
export function isBusy(messages: readonly Message[]): boolean {
  return messages.some((m) => m.role === 'agent' && m.status === 'streaming');
}

/**
 * Whether what runs is the agent's own opening (a new agent's greeting), in a chat the person hasn't written in: the box
 * keeps its usual button then, not Stop (the desktop's lib/actions.ts `onlyOpening`).
 */
export function onlyOpening(chat: { messages: readonly Message[]; loaded: boolean; hasMore: boolean }): boolean {
  return chat.loaded && !chat.hasMore && !chat.messages.some((m) => m.role === 'user');
}

/** The steps' one line: how many, and how many failed or still run. Words come from the screen (it has the language). */
export function stepsTally(steps: readonly Step[]): { count: number; running: number; failed: number } {
  return { count: steps.length, running: steps.filter((s) => s.status === 'running').length, failed: steps.filter((s) => s.status === 'failed').length };
}

/** The step that runs now (the newest one), for the live line ("Running npm test…"). */
export const liveStep = (steps: readonly Step[]): Step | undefined => [...steps].reverse().find((s) => s.status === 'running');

/**
 * A failed turn's own words under "The bot couldn't finish": what the core refused in Arabic when it is one of its own
 * refusals (the cloud computer's network hold full, its agents at once; @labib/outward refusals.ts), else the agent's
 * words as they came.
 */
/**
 * A step's line in the app's language: chat-core writes it in English ("Ran npm test"); in Arabic its verb is said as the
 * window says it (@labib/outward toolVerbs.ts), the command or path kept in its own order. A verb Labib doesn't know
 * keeps its English line.
 */
export function stepWords(text: string, lang: 'ar' | 'en'): string {
  return toolLineText(text, lang);
}

export function failedWords(error: string, lang: 'ar' | 'en'): string {
  return refusalWords(error, lang);
}

/**
 * A chat's last line in a list. The core writes a failed turn's as "Error: …" in English; it is said here as the chat
 * itself says it, in the app's language when the reason is one Labib knows.
 */
export function previewLine(preview: string, lang: 'ar' | 'en', turnFailed: boolean): string {
  const failed = turnFailed ? /^Error: (.+)$/s.exec(preview) : null;
  return failed ? `${translate(lang, 'chat.failed')}: ${failedWords(failed[1]!, lang)}` : preview;
}

/**
 * A duration as the "Worked for" line says it: seconds under a minute, minutes and seconds under an hour, then hours
 * and minutes; Latin digits in both languages (the app's habit), the units in the language.
 */
export function durationText(ms: number, lang: 'ar' | 'en'): string {
  const s = Math.max(1, Math.round(ms / 1000));
  const u = lang === 'ar' ? { h: 'س', m: 'د', s: 'ث' } : { h: 'h', m: 'm', s: 's' };
  const sep = lang === 'ar' ? ' ' : '';
  if (s < 60) return `${s}${sep}${u.s}`;
  const m = Math.floor(s / 60);
  if (m < 60) return s % 60 ? `${m}${sep}${u.m} ${s % 60}${sep}${u.s}` : `${m}${sep}${u.m}`;
  const h = Math.floor(m / 60);
  return m % 60 ? `${h}${sep}${u.h} ${m % 60}${sep}${u.m}` : `${h}${sep}${u.h}`;
}

/**
 * Where a bubble sits in its run (the desktop's `BUBBLE_CORNERS`): bubbles of one run join like a messaging app's,
 * the corners between them on the sender's side tightened.
 */
export type BubbleSpot = 'only' | 'first' | 'middle' | 'last';
export function spotIn(i: number, n: number): BubbleSpot {
  return n <= 1 ? 'only' : i === 0 ? 'first' : i === n - 1 ? 'last' : 'middle';
}

/* ---------- rooms ---------- */

export interface RoomRow {
  id: string;
  author: 'you' | 'bot' | 'system';
  /** the bot's name (the name it had when it wrote, as the message kept it) */
  name: string;
  /** the bot that wrote it (its face) */
  botId?: string;
  text: string;
  createdAt: number;
  sending: boolean;
}

/** A room's messages as rows: a bot that decided to stay quiet (NO_REPLY) leaves nothing. `you`: the word for the person. */
export function roomRows(messages: readonly GroupMessage[], you = 'You'): RoomRow[] {
  return messages.flatMap((m): RoomRow[] => {
    const text = m.from.kind === 'bot' ? withoutNoReply(m.text) : m.text;
    if (!text.trim()) return [];
    return [{
      id: m.id, author: m.from.kind === 'user' ? 'you' : m.from.kind, name: groupAuthorName(m.from, you), text, createdAt: m.createdAt,
      ...(m.from.kind === 'bot' ? { botId: m.from.botId } : {}),
      sending: m.id.startsWith('local:'),
    }];
  });
}

/* ---------- the chat's look of wave 3 (the desktop's features/chat/ReplyHead.tsx, @labib/ui/chatLook) ---------- */

/**
 * The agent replies that start a run of one agent's replies, by row id: its face and name go over them. The chat's first
 * reply, and one from another agent than the reply before it (a hand-off's answer); the person's messages between two
 * replies of the same agent don't start a new run.
 */
export function replyHeads(rows: readonly Row[]): Set<string> {
  const heads = new Set<string>();
  let last: string | null = null;
  for (const r of rows) {
    if (r.kind !== 'agent') continue;
    const who = r.from ?? '';
    if (who !== last) heads.add(r.id);
    last = who;
  }
  return heads;
}

/** A room's bot messages that start a run of one bot's messages (its face and name over them), by row id. */
export function roomHeads(rows: readonly RoomRow[]): Set<string> {
  const heads = new Set<string>();
  rows.forEach((r, i) => {
    const prev = rows[i - 1];
    if (r.author === 'bot' && !(prev?.author === 'bot' && prev.botId === r.botId)) heads.add(r.id);
  });
  return heads;
}

/** A spoken message's waveform, drawn from its recording's id (the sound isn't stored): `n` bar heights from 0.2 to 1. */
export function waveBars(seed: string, n = 28): number[] {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return Array.from({ length: n }, () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507) >>> 0;
    return 0.2 + ((h % 1000) / 1000) * 0.8;
  });
}

/** "0:04": a spoken message's length. */
export function clipLength(ms: number): string {
  const s = Math.max(1, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
