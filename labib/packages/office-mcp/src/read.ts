/**
 * What the Office manager sees: the overview, every bot's conversations, and any conversation's latest messages. Reads
 * only. Nothing here returns a key, a password or a vault value: the stores that hold them are not reached, a provider
 * is only "key set" or not, and every line someone wrote goes through `redact` and is fenced as data.
 */
import { permissionChoice } from '@appubot/agent-runtime';
import { currentChat, type Bot, type Message, type Provider, type Thread } from '@appubot/protocol';
import { fence, line, plain, clip, redact } from './redact';
import type { OfficeWorkspaceItem, ReadView } from './workspaces';

const MESSAGE_CHARS = 2000;
const READ_CHARS = 12_000;
const LATEST_LINE = 160;

export const READ_DEFAULT = 15;
export const READ_MAX = 40;

/** The words of a message: its text, and its error when it ended in one (reasoning, tools and files are left out). */
export function textOf(m: Message): string {
  const texts = m.parts.flatMap((p) => (p.type === 'text' ? [p.text] : p.type === 'question' ? [`[question] ${p.question}${p.answer ? ` -> ${p.answer}` : ''}`] : []));
  if (m.error) texts.push(`[error] ${m.error}`);
  return texts.join('\n').trim();
}

/** Who wrote it, as the Office manager reads it: never by an id of a person. */
function whoWrote(m: Message): string {
  if (m.role === 'user') {
    if (m.via === 'bot') return `the bot ${m.from?.name ?? '(unknown)'}`;
    if (m.via === 'routine') return `the routine ${m.routine?.name ?? ''}`.trim();
    return 'the person';
  }
  return m.from ? `the bot ${m.from.name} (a hand-off)` : 'the agent of that conversation';
}

const iso = (t: number): string => new Date(t).toISOString();

/** Looks a bot up by id or name (an exact name first, then a prefix); undefined when there is none. */
export function lookUpBot(view: { bots: { list(): Bot[] } }, ref: string): Bot | undefined {
  const q = ref.trim().toLowerCase();
  const all = view.bots.list();
  return all.find((b) => b.id === ref) ?? all.find((b) => b.name.toLowerCase() === q) ?? all.find((b) => b.name.toLowerCase().startsWith(q));
}

/** Looks a bot up by id or name (an exact name first, then a prefix). */
export function findBot(view: { bots: { list(): Bot[] } }, ref: string): Bot {
  const bot = lookUpBot(view, ref);
  if (!bot) throw new Error(`No bot "${ref}". office_overview lists them.`);
  return bot;
}

/** The approval mode as a word of the app's four choices (none: Claude Code or Codex on the mode it starts on, which asks first). */
export type ModeWord = 'ask-first' | 'accept-edits' | 'auto' | 'full-access';
export function modeWord(providerId: string, modeId: string | undefined): ModeWord {
  const c = permissionChoice(providerId, modeId);
  return c === 'bypassPermissions' ? 'full-access' : c === 'auto' ? 'auto' : c === 'acceptEdits' ? 'accept-edits' : 'ask-first';
}

/** Questions the person has not answered yet (a card or an ask), found in the threads that are waiting. */
function openQuestions(view: ReadView, threads: readonly Thread[]): { threadId: string; botId: string; questionId: string; question: string; since: number }[] {
  const out: { threadId: string; botId: string; questionId: string; question: string; since: number }[] = [];
  for (const t of threads) {
    if (t.status !== 'waiting') continue;
    for (const m of view.threads.messages(t.id, { limit: 30 })) {
      for (const p of m.parts) {
        if (p.type === 'question' && p.answer === undefined && !p.declined) out.push({ threadId: t.id, botId: t.botId, questionId: p.questionId, question: p.question, since: m.updatedAt });
      }
    }
  }
  return out;
}

/** Where an overview looks: the workspace it shows, and every workspace (when there are several). */
export interface OverviewScope {
  /** the engines are the computer's, the same in every workspace */
  providers: Provider[];
  workspace?: OfficeWorkspaceItem;
  workspaces?: OfficeWorkspaceItem[];
}

export function overview(view: ReadView, managerId: string, scope: OverviewScope): string {
  const s = view;
  const bots = s.bots.list();
  const threads = s.threads.list({ limit: 100_000 });
  const nameOf = (id: string) => bots.find((b) => b.id === id)?.name ?? id;
  const permissions = s.chat.listPermissions();
  const questions = openQuestions(view, threads);
  const settings = s.settings.get();
  const providers = scope.providers;
  const shown = scope.workspace;

  const data = {
    ...(shown ? {
      workspace: {
        id: shown.id, name: shown.name, open: shown.current,
        ...(shown.current ? {} : { note: 'This workspace is not open: this is what its files say, and nothing in it runs. To change anything there, the person opens it first.' }),
      },
    } : {}),
    bots: bots.map((b) => {
      const mine = threads.filter((t) => t.botId === b.id);
      const chat = currentChat(mine, b.id);
      return {
        id: b.id, name: b.name, job: line(b.job, 200), engine: b.providerId, model: b.modelId ?? null, effort: b.effort,
        approval_mode: modeWord(b.providerId, b.modeId), status: chat?.status ?? 'idle', chief: b.chief, pinned: b.pinned,
        conversations: mine.length, requests_waiting: permissions.filter((p) => p.botId === b.id).length + questions.filter((q) => q.botId === b.id).length,
        ...(b.id === managerId ? { office_manager: true } : {}),
      };
    }),
    waiting_for_the_person: [
      ...permissions.map((p) => ({ kind: 'permission', id: p.id, bot: nameOf(p.botId), conversation: p.threadId, tool: line(p.title, 160), since: iso(p.createdAt) })),
      ...questions.map((q) => ({ kind: 'question', id: q.questionId, bot: nameOf(q.botId), conversation: q.threadId, summary: line(q.question, 200), since: iso(q.since) })),
    ],
    rooms: s.groups.list().map((g) => ({ id: g.id, name: g.name, members: g.botIds.map(nameOf), working: g.working.map(nameOf), latest: line(g.lastMessagePreview, LATEST_LINE) })),
    automation: {
      routines: s.routines.list().map((r) => ({
        id: r.id, bot: nameOf(r.botId), name: line(r.name, 120), schedule: r.schedule, enabled: r.enabled,
        ...(r.lastRunAt ? { last_run: iso(r.lastRunAt) } : {}), ...(r.nextRunAt ? { next_run: iso(r.nextRunAt) } : {}),
      })),
    },
    engines: providers.map((p) => ({ id: p.id, name: p.name, enabled: p.enabled, installed: p.installed, sign_in: p.authStatus, key_set: p.keysSaved.length > 0 })),
    default_engine: settings.defaultProviderId,
    default_model: settings.defaultModelId || null,
    default_approval_mode_for_new_bots: modeWord(settings.defaultProviderId, settings.defaultModeId),
    ...(scope.workspaces && scope.workspaces.length > 1 ? {
      workspaces: scope.workspaces.map((w) => ({
        id: w.id, name: w.name, open: w.current, ...(w.kind === 'team' ? { team: true } : {}), ...(w.archived ? { archived: true } : {}),
      })),
    } : {}),
  };
  return fence('overview', JSON.stringify(data, null, 2));
}

export function conversations(view: ReadView, ref: string, bot: Bot = findBot(view, ref)): string {
  const list = view.threads.list({ botId: bot.id, limit: 100_000 });
  const rows = list
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .map((t) => {
      const msgs = view.threads.messages(t.id, { limit: 500 });
      const last = [...msgs].reverse().find((m) => textOf(m));
      return {
        id: t.id, title: line(t.title, 120), kind: t.source, running: t.status === 'running' || t.status === 'waiting', messages: msgs.length,
        updated: iso(t.updatedAt), ...(last ? { latest: line(textOf(last), LATEST_LINE) } : {}),
      };
    });
  return fence('conversations', JSON.stringify({ bot: { id: bot.id, name: bot.name }, conversations: rows }, null, 2));
}

export function readConversation(view: ReadView, id: string, last: number | undefined, before: string | undefined): string {
  const thread = view.threads.get(id);
  if (!thread) throw new Error(`No conversation "${id}". office_conversations lists a bot's.`);
  const n = Math.max(1, Math.min(last ?? READ_DEFAULT, READ_MAX));
  let cursor: number | undefined;
  if (before) {
    const m = view.threads.findMessage(id, before);
    if (!m) throw new Error(`No message "${before}" in that conversation.`);
    cursor = m.createdAt;
  }
  // newest first, `n` that have words, then oldest first
  const page = view.threads.messages(id, { ...(cursor !== undefined ? { before: cursor } : {}), limit: n * 4 + 20 });
  const withWords = page.filter((m) => textOf(m)).sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id)).slice(-n);
  let budget = READ_CHARS;
  const shown: { id: string; who: string; at: string; text: string }[] = [];
  // newest first while the budget lasts, so what is cut is the oldest
  for (const m of [...withWords].reverse()) {
    const text = clip(redact(plain(textOf(m))), MESSAGE_CHARS);
    if (budget - text.length < 0 && shown.length) break;
    budget -= text.length;
    shown.unshift({ id: m.id, who: whoWrote(m), at: iso(m.createdAt), text });
  }
  const first = shown[0];
  const earlier = first ? view.threads.messages(id, { before: withWords.find((m) => m.id === first.id)!.createdAt, limit: 1 }).length > 0 : false;
  const body = {
    conversation: { id: thread.id, title: line(thread.title, 120), kind: thread.source },
    messages: shown,
    ...(earlier && first ? { page_back: `office_read with conversation "${id}" and before "${first.id}"` } : {}),
  };
  return fence('conversation', JSON.stringify(body, null, 2));
}
