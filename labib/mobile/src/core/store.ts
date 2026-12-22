/**
 * What the phone knows about the computer it shows, and how each event the computer sends changes it. The computer
 * is the source of truth (docs/PLAN.md, section 2): this is a cache for drawing, rebuilt from the hello's snapshot
 * on every connect and kept up to date by the events. Everything here is pure: a state in, a new state out, nothing
 * mutated (a screen holds on to the old object), so it runs in Node tests and in React alike.
 *
 * The transcript rules are the protocol's and chat-core's (`applyDelta`, `setPart`, `compareMessages`, the send
 * queue's local copies); this module is only the glue that applies them to a list of messages.
 */
import { heard, settle, type OutwardItem } from './outward';
import { learnedAs, type AnsweredLesson } from './learned';
import {
  applyDelta, groupChatOf, groupChats, messagePreview, setPart,
  type Bot, type EventName, type EventPayload, type Group, type GroupMessage, type Message, type PermissionRequest, type Snapshot, type SystemInfo, type Thread,
} from '@appubot/protocol';
import { absorbLocals, compareMessages, isLocalId, settleLocal } from '@appubot/chat-core';

export interface ChatState {
  /** the oldest messages are not here yet */
  hasMore: boolean;
  /** a page is being read */
  loading: boolean;
  /** the first page has been read at least once */
  loaded: boolean;
}

export interface Data {
  /** a hello has come: the lists below are the computer's own */
  hydrated: boolean;
  bots: Bot[];
  threads: Thread[];
  groups: Group[];
  /** requests waiting for the person (the approvals tab) */
  pending: PermissionRequest[];
  system: SystemInfo | null;
  /** messages by thread, in conversation order */
  messages: Record<string, Message[]>;
  chats: Record<string, ChatState>;
  /** a room's messages by its chat (`groupChatOf`), oldest first */
  groupMessages: Record<string, GroupMessage[]>;
  groupChats: Record<string, ChatState>;
  /** threads with a reply the person has not looked at */
  unread: Record<string, true>;
  /** a bot's outward actions counting down with Undo, and for a moment what became of them (core/outward.ts) */
  outward: OutwardItem[];
  /** browsers asking to sign in to this account, waiting for the person's answer (`signin.changed`) */
  signIns: SignInItem[];
  /** the computer holds its agents' network sends too (`outward.list`): the "on its own" warning is softer */
  netHold: boolean;
}

export const emptyData = (): Data => ({
  hydrated: false, bots: [], threads: [], groups: [], pending: [], system: null,
  messages: {}, chats: {}, groupMessages: {}, groupChats: {}, unread: {}, outward: [], signIns: [], netHold: false,
});

export type SignInItem = EventPayload<'signin.changed'>['items'][number];

type P<E extends EventName> = EventPayload<E>;

/** The list with `item` put in the place of the one with its id, or at the end. */
export function upsert<T extends { id: string }>(list: readonly T[], item: T): T[] {
  const i = list.findIndex((x) => x.id === item.id);
  if (i < 0) return [...list, item];
  const out = list.slice();
  out[i] = item;
  return out;
}

const without = <T extends { id: string }>(list: readonly T[], id: string): T[] => list.filter((x) => x.id !== id);

/** A hello: the computer's own lists replace ours (messages we hold stay, they are history, not state). */
export function hydrate(d: Data, snap: Snapshot): Data {
  const threadIds = new Set(snap.threads.map((t) => t.id));
  const messages: Record<string, Message[]> = {};
  // a thread the computer no longer has takes its messages with it; local copies of a send still on its way stay
  for (const [id, list] of Object.entries(d.messages)) if (threadIds.has(id) || list.some((m) => isLocalId(m.id))) messages[id] = list;
  return {
    ...d,
    hydrated: true,
    bots: snap.bots,
    threads: snap.threads,
    groups: snap.groups ?? [],
    pending: snap.pendingPermissions,
    system: snap.system,
    messages,
  };
}

function stub(threadId: string, messageId: string): Message {
  const now = Date.now();
  return { id: messageId, threadId, role: 'agent', parts: [], status: 'streaming', via: 'desktop', createdAt: now, updatedAt: now };
}

/**
 * One message changed: `change` gets a copy it may mutate (its parts list and each part it touches are copies too).
 * A message not here yet is made first (`make`), so a reply's first delta needs no message.created before it. `rev`:
 * the message's revision after the change; a change at or below the one held is already in the message and is skipped.
 */
function patchMessage(d: Data, threadId: string, messageId: string, change: (m: Message) => void, o: { make?: () => Message; rev?: number } = {}): Data {
  const list = d.messages[threadId] ?? [];
  const at = list.findIndex((m) => m.id === messageId);
  const had = at >= 0 ? list[at]! : o.make?.();
  if (!had) return d;
  if (o.rev !== undefined && had.rev !== undefined && o.rev <= had.rev) return d;
  const next: Message = { ...had, parts: had.parts.map((p) => ({ ...p })) };
  change(next);
  if (o.rev !== undefined) next.rev = o.rev;
  const out = at >= 0 ? list.slice() : [...list, next];
  if (at >= 0) out[at] = next;
  return { ...d, messages: { ...d.messages, [threadId]: at >= 0 ? out : out.sort(compareMessages) } };
}

function patchThread(d: Data, threadId: string, f: (t: Thread) => Thread): Data {
  return d.threads.some((t) => t.id === threadId) ? { ...d, threads: d.threads.map((t) => (t.id === threadId ? f(t) : t)) } : d;
}

/** A message arrives (a prompt, a reply's first sight): into its thread's list, taking the place of a local copy of it. */
function arrive(d: Data, m: Message): Data {
  const before = d.messages[m.threadId] ?? [];
  const same = before.findIndex((x) => x.id === m.id);
  // already here (history read it first): keep the newer revision
  if (same >= 0) {
    const held = before[same]!;
    if (held.rev !== undefined && m.rev !== undefined && m.rev <= held.rev) return d;
    const list = before.slice();
    list[same] = m;
    return { ...d, messages: { ...d.messages, [m.threadId]: list } };
  }
  const withIt = [...before, m].sort(compareMessages);
  // the working row that stayed under the confirmed prompt moves with it (absorbLocals bumps its time, not its place)
  return { ...d, messages: { ...d.messages, [m.threadId]: absorbLocals(before, withIt).list.sort(compareMessages) } };
}

/** What a gateway event does to the state. `hello` carries the snapshot. */
export function applyEvent(d: Data, event: EventName | 'hello', payload: unknown): Data {
  switch (event) {
    case 'hello': return hydrate(d, payload as Snapshot);

    case 'bot.updated': return { ...d, bots: upsert(d.bots, payload as P<'bot.updated'>) };
    case 'bot.deleted': {
      const { id } = payload as P<'bot.deleted'>;
      const gone = new Set(d.threads.filter((t) => t.botId === id).map((t) => t.id));
      const messages = { ...d.messages };
      for (const t of gone) delete messages[t];
      return { ...d, bots: without(d.bots, id), threads: d.threads.filter((t) => t.botId !== id), pending: d.pending.filter((p) => p.botId !== id), messages };
    }

    case 'thread.updated': return { ...d, threads: upsert(d.threads, payload as P<'thread.updated'>) };
    case 'thread.deleted': {
      const { id } = payload as P<'thread.deleted'>;
      const messages = { ...d.messages };
      delete messages[id];
      const unread = { ...d.unread };
      delete unread[id];
      return { ...d, threads: without(d.threads, id), messages, unread };
    }

    case 'message.created': {
      const m = payload as P<'message.created'>;
      const next = arrive(d, m);
      // a prompt is the thread's preview until the reply is (a routine's never is)
      const preview = m.role === 'user' && m.via !== 'routine' ? messagePreview(m) : '';
      return preview ? patchThread(next, m.threadId, (t) => ({ ...t, lastMessagePreview: preview, updatedAt: Math.max(t.updatedAt, m.updatedAt) })) : next;
    }
    case 'message.delta': {
      const e = payload as P<'message.delta'>;
      return patchMessage(d, e.threadId, e.messageId, (m) => {
        applyDelta(m, e.partIndex, e.partType, e.delta);
        if (m.status !== 'streaming') m.status = 'streaming';
      }, { make: () => stub(e.threadId, e.messageId), rev: e.rev });
    }
    case 'message.part': {
      const e = payload as P<'message.part'>;
      return patchMessage(d, e.threadId, e.messageId, (m) => { setPart(m, e.partIndex, e.part); }, { make: () => stub(e.threadId, e.messageId), rev: e.rev });
    }
    case 'message.reactions': {
      const e = payload as P<'message.reactions'>;
      return patchMessage(d, e.threadId, e.messageId, (m) => { m.reactions = e.reactions; }, { rev: e.rev });
    }
    case 'message.completed': {
      const e = payload as P<'message.completed'>;
      let next = patchMessage(d, e.threadId, e.messageId, (m) => {
        m.status = e.status;
        m.stopReason = e.stopReason;
        m.error = e.error;
        m.updatedAt = Date.now();
      }, { rev: e.rev });
      const done = next.messages[e.threadId]?.find((m) => m.id === e.messageId);
      if (done && !e.nothingNew) {
        const preview = messagePreview(done);
        if (preview) next = patchThread(next, e.threadId, (t) => ({ ...t, lastMessagePreview: preview, updatedAt: Math.max(t.updatedAt, done.updatedAt) }));
      }
      return next;
    }
    case 'question.asked': {
      const e = payload as P<'question.asked'>;
      return patchMessage(d, e.threadId, e.messageId, (m) => {
        if (!m.parts.some((p) => p.type === 'question' && p.questionId === e.questionId)) m.parts.push({ type: 'question', questionId: e.questionId, question: e.question, options: e.options });
      }, { make: () => stub(e.threadId, e.messageId) });
    }

    case 'permission.requested': return { ...d, pending: upsert(d.pending, payload as P<'permission.requested'>) };
    case 'permission.resolved': return { ...d, pending: without(d.pending, (payload as P<'permission.resolved'>).id) };

    case 'signin.changed': return { ...d, signIns: (payload as P<'signin.changed'>).items };

    // a bot's outward action started its countdown on the computer, and how it ended (core/outward.ts)
    case 'outward.pending': return { ...d, outward: upsert(d.outward, heard(payload as P<'outward.pending'>, Date.now())) };
    case 'outward.settled': return { ...d, outward: settle(d.outward, payload as P<'outward.settled'>) };

    case 'group.updated': return { ...d, groups: upsert(d.groups, payload as P<'group.updated'>) };
    case 'group.removed': {
      const { id } = payload as P<'group.removed'>;
      const gone = d.groups.find((g) => g.id === id);
      const keys = gone ? groupChats(gone).map((c) => c.id) : [id];
      const groupMessages = { ...d.groupMessages };
      const chats = { ...d.groupChats };
      for (const k of keys) { delete groupMessages[k]; delete chats[k]; }
      return { ...d, groups: without(d.groups, id), groupMessages, groupChats: chats };
    }
    case 'group.message': {
      const m = payload as P<'group.message'>;
      const key = groupChatOf(m);
      const list = d.groupMessages[key] ?? [];
      // a message sent from here: its local copy (the same clientId) gives way
      const rest = list.filter((x) => x.id !== m.id && !(m.clientId && x.clientId === m.clientId));
      return { ...d, groupMessages: { ...d.groupMessages, [key]: [...rest, m].sort((a, b) => a.createdAt - b.createdAt) } };
    }

    case 'system.updated': return { ...d, system: payload as P<'system.updated'> };

    default: return d;
  }
}

/* ---------- history ---------- */

/** A page of a thread's history (newest messages last) joins what is held; local copies of sends on their way stay. */
export function mergeHistory(d: Data, threadId: string, page: Message[], hasMore: boolean): Data {
  const held = d.messages[threadId] ?? [];
  const byId = new Map(held.map((m) => [m.id, m]));
  for (const m of page) {
    const had = byId.get(m.id);
    // the held copy may be newer than the page (events came while it was read)
    if (!had || had.rev === undefined || m.rev === undefined || m.rev > had.rev) byId.set(m.id, m);
  }
  const merged = [...byId.values()].sort(compareMessages);
  const list = absorbLocals(held, merged).list.sort(compareMessages);
  const prev = d.chats[threadId];
  return {
    ...d,
    messages: { ...d.messages, [threadId]: list },
    // the page only ever reaches back further: a page older than what is held doesn't re-open "more" that was closed
    chats: { ...d.chats, [threadId]: { hasMore: prev?.loaded && prev.hasMore === false && page.length === 0 ? false : hasMore, loading: false, loaded: true } },
  };
}

export function markLoading(d: Data, threadId: string, loading: boolean): Data {
  const prev = d.chats[threadId] ?? { hasMore: true, loading: false, loaded: false };
  return { ...d, chats: { ...d.chats, [threadId]: { ...prev, loading } } };
}

/** A page of a room's history (oldest first). */
export function mergeGroupHistory(d: Data, chatKey: string, page: GroupMessage[], hasMore: boolean): Data {
  const held = d.groupMessages[chatKey] ?? [];
  const byId = new Map(held.map((m) => [m.id, m]));
  for (const m of page) byId.set(m.id, m);
  const list = [...byId.values()].sort((a, b) => a.createdAt - b.createdAt);
  return { ...d, groupMessages: { ...d.groupMessages, [chatKey]: list }, groupChats: { ...d.groupChats, [chatKey]: { hasMore, loading: false, loaded: true } } };
}

export function markGroupLoading(d: Data, chatKey: string, loading: boolean): Data {
  const prev = d.groupChats[chatKey] ?? { hasMore: true, loading: false, loaded: false };
  return { ...d, groupChats: { ...d.groupChats, [chatKey]: { ...prev, loading } } };
}

/* ---------- sending (local copies) ---------- */

/** Messages go into a thread's list as they are (the send queue's local copies, or a failure taking one back). */
export function putMessages(d: Data, threadId: string, f: (list: Message[]) => Message[]): Data {
  return { ...d, messages: { ...d.messages, [threadId]: f(d.messages[threadId] ?? []) } };
}

/** `chat.send` answered: the real messages take the local copies' places. */
export function settleSend(d: Data, threadId: string, localId: string, real: Message, agentMessageId: string): Data {
  return putMessages(d, threadId, (list) => settleLocal(list, localId, real, agentMessageId).list);
}

/** A group message sent from here, before the computer has it. */
export function putLocalGroupMessage(d: Data, m: GroupMessage): Data {
  const key = groupChatOf(m);
  return { ...d, groupMessages: { ...d.groupMessages, [key]: [...(d.groupMessages[key] ?? []), m].sort((a, b) => a.createdAt - b.createdAt) } };
}

export function dropGroupMessage(d: Data, chatKey: string, id: string): Data {
  return { ...d, groupMessages: { ...d.groupMessages, [chatKey]: (d.groupMessages[chatKey] ?? []).filter((m) => m.id !== id) } };
}

/* ---------- a bot's cards and forms ---------- */

/**
 * A card (`component` part) of a message put in place of the one with its id: what the phone shows the moment the
 * person ticks or types, before the computer's own copy comes back (`message.part`), or the copy it had before when
 * the computer refused. A card that isn't there changes nothing.
 */
export function putCardPart(d: Data, threadId: string, messageId: string, part: Extract<Message['parts'][number], { type: 'component' }>): Data {
  const list = d.messages[threadId];
  const at = list?.findIndex((m) => m.id === messageId) ?? -1;
  if (!list || at < 0) return d;
  const msg = list[at]!;
  const i = msg.parts.findIndex((p) => p.type === 'component' && p.id === part.id);
  if (i < 0) return d;
  const parts = msg.parts.slice();
  parts[i] = part;
  const out = list.slice();
  out[at] = { ...msg, parts };
  return { ...d, messages: { ...d.messages, [threadId]: out } };
}

/** The note of a lesson as the person just answered it, wherever it is (the computer's own copy of the message says so too, when it sends one). */
export function putLearned(d: Data, item: AnsweredLesson & { id: string }): Data {
  let changed = false;
  const messages: Data['messages'] = {};
  for (const [threadId, list] of Object.entries(d.messages)) {
    messages[threadId] = list.map((m) => {
      let mine = false;
      const parts = m.parts.map((p) => {
        if (p.type !== 'system' || !p.learned || p.learned.id !== item.id) return p;
        const next = learnedAs({ ...p, learned: p.learned }, item);
        if (next.text === p.text && next.learned.status === p.learned.status && !!next.learned.undone === !!p.learned.undone) return p;
        mine = true;
        return next;
      });
      if (!mine) return m;
      changed = true;
      return { ...m, parts };
    });
  }
  return changed ? { ...d, messages } : d;
}

/* ---------- unread ---------- */

export function markRead(d: Data, threadId: string): Data {
  if (!d.unread[threadId]) return d;
  const unread = { ...d.unread };
  delete unread[threadId];
  return { ...d, unread };
}

/** A reply finished in a thread the person isn't looking at. */
export function markUnread(d: Data, threadId: string): Data {
  return d.unread[threadId] ? d : { ...d, unread: { ...d.unread, [threadId]: true } };
}

/** The status of an event that finishes a reply: whether it is one worth a dot (not a cancelled run, not a nothing-new one). */
export function finishesReply(event: EventName | 'hello', payload: unknown): string | null {
  if (event !== 'message.completed') return null;
  const e = payload as P<'message.completed'>;
  return e.status === 'complete' && !e.nothingNew ? e.threadId : null;
}
