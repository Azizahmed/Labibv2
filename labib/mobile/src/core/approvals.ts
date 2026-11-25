/**
 * Requests waiting for the person: a bot asks before it does something (run a command, edit a file, use the screen)
 * and the turn waits for the answer. The phone shows each as a card with three answers: allow once, always allow,
 * reject. What it says comes from the request itself; the words around it are the app's (so Arabic reads as Arabic).
 */
import { basename, argumentRows, rawCommand, rawPath } from '@appubot/chat-core';
import type { Bot, PermissionRequest } from '@appubot/protocol';
import type { MessageKey, Params } from './i18n';

export interface Answer {
  optionId: string;
  kind: PermissionRequest['options'][number]['kind'];
}

export interface Described {
  /** the end of "<bot> wants to …": an app string and its parameters, or the request's own title when it is not one we know */
  key: MessageKey | null;
  params: Params;
  /** used when `key` is null */
  title: string;
}

/** What the request asks to do, as an app string. */
export function describe(req: Pick<PermissionRequest, 'kind' | 'title' | 'content' | 'rawInput'>): Described {
  const diff = req.content.find((c) => c.type === 'diff');
  const path = rawPath(req.rawInput) ?? (diff?.type === 'diff' ? diff.path : undefined);
  const file = path ? basename(path) : '';
  switch (req.kind) {
    case 'execute': return { key: 'approvals.what.execute', params: {}, title: req.title };
    case 'edit':
      if (diff?.type === 'diff' && diff.oldText === null) return { key: file ? 'approvals.what.create' : 'approvals.what.createFile', params: { file }, title: req.title };
      return { key: file ? 'approvals.what.edit' : 'approvals.what.editFile', params: { file }, title: req.title };
    case 'delete': return { key: file ? 'approvals.what.delete' : 'approvals.what.deleteFile', params: { file }, title: req.title };
    case 'move': return { key: file ? 'approvals.what.move' : 'approvals.what.moveFile', params: { file }, title: req.title };
    case 'read': return { key: file ? 'approvals.what.read' : 'approvals.what.readFile', params: { file }, title: req.title };
    case 'fetch': return { key: 'approvals.what.fetch', params: {}, title: req.title };
    case 'computer': return { key: 'approvals.what.computer', params: { what: lowerFirst(req.title) }, title: req.title };
    default: return { key: null, params: {}, title: req.title };
  }
}

const lowerFirst = (s: string): string => (s ? s.charAt(0).toLowerCase() + s.slice(1) : s);

export interface Detail { name: string; value: string }

/** The facts under the card: the command, or the file, or the arguments as rows. Long values are cut: this is a glance. */
export function details(req: Pick<PermissionRequest, 'rawInput' | 'content'>, max = 6, cut = 400): Detail[] {
  const command = rawCommand(req.rawInput);
  const rows: Detail[] = command
    ? [{ name: 'command', value: command }]
    : argumentRows(req.rawInput).map((r) => ({ name: r.name, value: r.value }));
  return rows.slice(0, max).map((r) => ({ name: r.name, value: r.value.length > cut ? `${r.value.slice(0, cut - 1)}…` : r.value }));
}

export interface Choices {
  /** the main answer */
  allowOnce?: Answer;
  allowAlways?: Answer;
  reject?: Answer;
}

/** The request's options as the three answers the card offers (an agent may offer fewer, or name them as it likes). */
export function choices(req: Pick<PermissionRequest, 'options'>): Choices {
  const by = (k: Answer['kind']): Answer | undefined => {
    const o = req.options.find((x) => x.kind === k);
    return o ? { optionId: o.optionId, kind: o.kind } : undefined;
  };
  return { allowOnce: by('allow_once'), allowAlways: by('allow_always'), reject: by('reject_once') ?? by('reject_always') };
}

export interface Card {
  id: string;
  threadId: string;
  botId: string;
  botName: string;
  what: Described;
  details: Detail[];
  choices: Choices;
  createdAt: number;
}

/** The waiting requests as cards, the oldest first (it is the one the bot has waited on longest). */
export function cards(pending: readonly PermissionRequest[], bots: readonly Pick<Bot, 'id' | 'name'>[]): Card[] {
  return pending
    .filter((p) => p.resolvedAt === undefined)
    .map((p): Card => ({
      id: p.id, threadId: p.threadId, botId: p.botId,
      botName: bots.find((b) => b.id === p.botId)?.name ?? '',
      what: describe(p), details: details(p), choices: choices(p), createdAt: p.createdAt,
    }))
    .sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1));
}
