/**
 * A thread's messages as the rows the chat draws (and a room's messages likewise): what the person said, what the bot
 * said (its words, as they stream in), and what the bot did meanwhile, compactly: the tool calls of a reply fold into
 * one "steps" line that opens to a list (chat-core's `toolSentence` words each). Pure: the screen only draws rows.
 */
import { isLocalId, messageRawText, sentenceText, splitFileLines, toolSentence, withoutNoReply, groupAuthorName, type ToolCallPart } from '@appubot/chat-core';
import type { GroupMessage, Message, Part } from '@appubot/protocol';

export interface Step {
  id: string;
  /** "Ran npm test", "Read src/app.ts", in chat-core's words */
  text: string;
  status: 'running' | 'done' | 'failed';
}

export interface Question { id: string; text: string; options: string[]; answered: boolean }

export type Row =
  | {
      kind: 'user';
      id: string;
      text: string;
      /** files named by "Files: /path" lines or attached */
      files: string[];
      /** `sent`, or while it is on its way / failed to go (a local copy that the computer has not confirmed yet) */
      state: 'sent' | 'sending' | 'failed';
      createdAt: number;
    }
  | {
      kind: 'agent';
      id: string;
      text: string;
      steps: Step[];
      /** the reply is still being written */
      streaming: boolean;
      /** it is thinking or working but has said nothing yet */
      working: boolean;
      error?: string;
      stopped: boolean;
      question?: Question;
      /** files and pages the bot sent (names only; opening them is the computer's page) */
      files: string[];
      /** the bot that wrote it when it is another bot's answer (a hand-off) */
      from?: string;
      createdAt: number;
    }
  | { kind: 'notice'; id: string; text: string; level: 'info' | 'warning' | 'error'; createdAt: number };

const NONE: ReadonlySet<string> = new Set();
const running = (m: Pick<Message, 'status'>) => m.status === 'streaming';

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

/** The text a reply shows: its text parts in order (a thought is not shown; the "working" line stands for it), and its apps' lines. */
function visibleText(parts: readonly Part[]): string {
  return parts.map((p) => (p.type === 'text' ? p.text : p.type === 'app' ? appLine(p) : p.type === 'component' ? p.text /* a bot's card (show_component), in its words */ : '')).filter(Boolean).join('\n\n').trim();
}

/** A message as a row, or null when there is nothing to draw (a reply's empty shell that isn't working). `failed`: ids of sends that did not go. */
export function rowOf(m: Message, failed: ReadonlySet<string> = NONE): Row | null {
  if (m.role === 'user') {
    const raw = messageRawText(m);
    const { body, paths } = splitFileLines(raw);
    const files = [...paths.map((p) => p.split(/[\\/]/).pop() ?? p), ...m.parts.flatMap((p) => (p.type === 'file' ? [p.file.name] : []))];
    const voice = m.parts.find((p) => p.type === 'voice');
    const text = body || (voice && voice.type === 'voice' ? voice.transcript ?? '' : '');
    if (!text && !files.length) return null;
    return { kind: 'user', id: m.id, text, files, state: failed.has(m.id) ? 'failed' : isLocalId(m.id) ? 'sending' : 'sent', createdAt: m.createdAt };
  }
  const live = running(m);
  const steps = m.parts.flatMap((p) => (p.type === 'tool_call' ? [stepOf(p, live)] : []));
  const text = visibleText(m.parts);
  const files = m.parts.flatMap((p) => (p.type === 'file' ? [p.file.name] : p.type === 'page' ? [p.title] : []));
  const asked = m.parts.flatMap((p) => (p.type === 'question' ? [p] : [])).at(-1);
  const system = m.parts.flatMap((p) => (p.type === 'system' ? [p] : []));
  if (m.via === 'system' && !text && system.length) return { kind: 'notice', id: m.id, text: system.map((s) => s.text).join('\n'), level: system.some((s) => s.level === 'error') ? 'error' : system.some((s) => s.level === 'warning') ? 'warning' : 'info', createdAt: m.createdAt };
  const question: Question | undefined = asked && !asked.form ? { id: asked.questionId, text: asked.question, options: asked.options, answered: asked.answer !== undefined } : undefined;
  const working = live && !text;
  if (!text && !steps.length && !files.length && !working && !question && !m.error) return null;
  return {
    kind: 'agent', id: m.id, text, steps, streaming: live, working,
    ...(m.status === 'error' ? { error: m.error ?? '' } : {}),
    stopped: m.status === 'cancelled',
    ...(question ? { question } : {}),
    files,
    ...(m.from ? { from: m.from.name } : {}),
    createdAt: m.createdAt,
  };
}

/** The thread's rows, oldest first. */
export function rowsOf(messages: readonly Message[], failed: ReadonlySet<string> = NONE): Row[] {
  return messages.flatMap((m) => { const r = rowOf(m, failed); return r ? [r] : []; });
}

/** Whether a turn is running in the thread: its latest reply is still being written. */
export function isBusy(messages: readonly Message[]): boolean {
  return messages.some((m) => m.role === 'agent' && m.status === 'streaming');
}

/** The steps' one line: how many, and how many failed or still run. Words come from the screen (it has the language). */
export function stepsTally(steps: readonly Step[]): { count: number; running: number; failed: number } {
  return { count: steps.length, running: steps.filter((s) => s.status === 'running').length, failed: steps.filter((s) => s.status === 'failed').length };
}

/* ---------- rooms ---------- */

export interface RoomRow {
  id: string;
  author: 'you' | 'bot' | 'system';
  /** the bot's name (the name it had when it wrote, as the message kept it) */
  name: string;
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
      sending: m.id.startsWith('local:'),
    }];
  });
}
