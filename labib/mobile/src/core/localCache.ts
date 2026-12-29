/**
 * Per-computer local cache for the phone, mirroring the desktop's `features/cloud/cloudCacheData.ts`: keeps the most
 * recent bot conversations, group room conversations, notes list, recently opened note bodies, shared pages, and
 * pending outbox items so every screen opens immediately on launch even before a cloud computer finishes waking.
 *
 * Kept light and bounded: inline base64 images past `MAX_INLINE` are stripped (file URLs stay), long tool outputs and
 * thoughts are trimmed, `rawOutput` is omitted, and streaming replies are saved as `complete` so they never appear
 * stuck spinning on the next launch. Everything here is pure JSON logic; `platform/localCache.ts` seals and writes it
 * to one private file per computer using AES-256-GCM.
 */
import type { GroupMessage, Message, Note, NoteSummary, Part, SharedPage, Thread, ToolContent } from '@appubot/protocol';
import { isLocalId, type ToolCallPart } from '@appubot/chat-core';
import { normalizeRestoredOutbox, type OutboxItem } from './outbox';
import type { Data } from './store';

const VERSION = 1;
/** most recently active bot chats kept */
export const MOBILE_CACHE_THREADS = 25;
/** newest messages kept per bot chat */
export const MOBILE_CACHE_MESSAGES = 50;
/** most recently active group rooms kept */
export const MOBILE_CACHE_GROUPS = 10;
/** newest messages kept per group room */
export const MOBILE_CACHE_GROUP_MESSAGES = 50;
/** most recently opened full notes kept for instant offline reading */
export const MOBILE_CACHE_NOTE_BODIES = 20;
/** total JSON character cap per computer */
export const MOBILE_CACHE_MAX_CHARS = 2_000_000;
/** per-chat character cap so one huge computer-use thread never crowds out other bots */
export const MOBILE_CACHE_CHAT_MAX_CHARS = 200_000;
const MAX_INLINE = 50_000;
const TOOL_TEXT_MAX = 2_000;
const TOOL_INPUT_MAX = 4_000;
const THOUGHT_MAX = 8_000;

export interface MobileCacheInput {
  data: Pick<Data, 'threads' | 'messages' | 'chats' | 'groups' | 'groupMessages' | 'groupChats'>;
  notes: readonly NoteSummary[];
  noteBodies: Readonly<Record<string, Note>>;
  shares: readonly SharedPage[];
  outbox: readonly OutboxItem[];
  openThreadId?: string | null;
}

export interface MobileCacheData {
  savedAt: number;
  messages: Record<string, { messages: Message[]; hasMore: boolean }>;
  groupMessages: Record<string, { messages: GroupMessage[]; hasMore: boolean }>;
  notes: NoteSummary[];
  noteBodies: Record<string, Note>;
  shares: SharedPage[];
  outbox: OutboxItem[];
}

const dropBig = (k: string, v: unknown) => (k === 'data' && typeof v === 'string' && v.length > MAX_INLINE ? undefined : v);
const cut = (text: string, max: number): string => (text.length > max ? `${text.slice(0, max)}…` : text);

function lightContent(c: ToolContent): ToolContent | null {
  switch (c.type) {
    case 'text': return c.text.length > TOOL_TEXT_MAX ? { ...c, text: cut(c.text, TOOL_TEXT_MAX) } : c;
    case 'terminal': return (c.output?.length ?? 0) > TOOL_TEXT_MAX ? { ...c, output: cut(c.output!, TOOL_TEXT_MAX) } : c;
    case 'diff': return (c.oldText?.length ?? 0) > TOOL_TEXT_MAX || c.newText.length > TOOL_TEXT_MAX
      ? { ...c, oldText: c.oldText === null ? null : cut(c.oldText, TOOL_TEXT_MAX), newText: cut(c.newText, TOOL_TEXT_MAX) }
      : c;
    case 'image': return c.data.length > MAX_INLINE ? null : c;
    default: return c;
  }
}

function lightTool(p: ToolCallPart): ToolCallPart {
  const content = p.content.map(lightContent).filter((c): c is ToolContent => c !== null);
  const { rawOutput: _out, rawInput, ...rest } = p;
  const keepInput = rawInput !== undefined && JSON.stringify(rawInput).length <= TOOL_INPUT_MAX;
  return { ...rest, content, ...(keepInput ? { rawInput } : {}) };
}

function isLight(p: Part): boolean {
  switch (p.type) {
    case 'image': return (p.data?.length ?? 0) <= MAX_INLINE;
    case 'thought': return p.text.length <= THOUGHT_MAX;
    case 'tool_call': return p.rawOutput === undefined && (p.rawInput === undefined || JSON.stringify(p.rawInput).length <= TOOL_INPUT_MAX)
      && p.content.every((c) => lightContent(c) === c);
    default: return true;
  }
}

function lightPart(p: Part): Part {
  if (isLight(p)) return p;
  switch (p.type) {
    case 'image': return { type: 'image', mimeType: p.mimeType, ...(p.url ? { url: p.url } : {}), ...(p.fileId ? { fileId: p.fileId } : {}) };
    case 'thought': return { ...p, text: cut(p.text, THOUGHT_MAX) };
    case 'tool_call': return lightTool(p);
    default: return p;
  }
}

/** A message lightened for local storage: large inline images and raw tool outputs removed, streaming settled. */
export function lightenMessage(m: Message): Message {
  const streaming = m.status === 'streaming';
  if (!streaming && m.parts.every(isLight)) return m;
  return {
    ...m,
    ...(streaming ? { status: 'complete' as const } : {}),
    parts: m.parts.map(lightPart),
  };
}

function keptThreadMessages(list: readonly Message[], hasMore: boolean, maxChars = MOBILE_CACHE_CHAT_MAX_CHARS): { messages: Message[]; hasMore: boolean } {
  const sent = list.filter((m) => !isLocalId(m.id));
  const newest = sent.slice(-MOBILE_CACHE_MESSAGES).map(lightenMessage);
  const messages: Message[] = [];
  let size = 0;
  for (let i = newest.length - 1; i >= 0; i--) {
    const m = newest[i]!;
    const len = JSON.stringify(m, dropBig).length + 1;
    if (messages.length && size + len > maxChars) break;
    size += len;
    messages.unshift(m);
  }
  return { messages, hasMore: hasMore || messages.length < sent.length };
}

function recentThreadIds(threads: readonly Thread[], messages: Data['messages'], openThreadId?: string | null): string[] {
  const active = (t: Thread) => t.lastActiveAt ?? t.updatedAt ?? t.createdAt ?? 0;
  const known = new Set(threads.map((t) => t.id));
  const sorted = [...threads].sort((a, b) => active(b) - active(a)).map((t) => t.id);
  const extra = Object.keys(messages).filter((id) => !known.has(id) && !isLocalId(id));
  const all = [...sorted, ...extra].filter((id) => (messages[id]?.some((m) => !isLocalId(m.id)) ?? false));
  const ordered = openThreadId && all.includes(openThreadId) ? [openThreadId, ...all.filter((id) => id !== openThreadId)] : all;
  return ordered.slice(0, MOBILE_CACHE_THREADS);
}

/** Serialize one computer's cache to JSON within `maxChars`. */
export function serializeMobileCache(input: MobileCacheInput, now = Date.now(), maxChars = MOBILE_CACHE_MAX_CHARS): string {
  const noteEntries = Object.values(input.noteBodies)
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, MOBILE_CACHE_NOTE_BODIES);
  const noteBodies = Object.fromEntries(noteEntries.map((n) => [n.id, n]));
  const head = `"v":${VERSION},"savedAt":${now},"notes":${JSON.stringify(input.notes)},"noteBodies":${JSON.stringify(noteBodies)},"shares":${JSON.stringify(input.shares)},"outbox":${JSON.stringify(input.outbox)}`;
  let size = head.length + 48;

  const msgEntries: string[] = [];
  for (const id of recentThreadIds(input.data.threads, input.data.messages, input.openThreadId)) {
    const kept = keptThreadMessages(input.data.messages[id] ?? [], !!input.data.chats[id]?.hasMore);
    if (!kept.messages.length) continue;
    const entry = `${JSON.stringify(id)}:${JSON.stringify(kept, dropBig)}`;
    if (size + entry.length > maxChars) continue;
    size += entry.length + 1;
    msgEntries.push(entry);
  }

  const groupEntries: string[] = [];
  const groupKeys = Object.keys(input.data.groupMessages)
    .filter((k) => (input.data.groupMessages[k]?.some((m) => !isLocalId(m.id)) ?? false))
    .slice(0, MOBILE_CACHE_GROUPS);
  for (const key of groupKeys) {
    const sent = (input.data.groupMessages[key] ?? []).filter((m) => !isLocalId(m.id));
    const newest = sent.slice(-MOBILE_CACHE_GROUP_MESSAGES);
    const hasMore = !!input.data.groupChats[key]?.hasMore || newest.length < sent.length;
    const entry = `${JSON.stringify(key)}:${JSON.stringify({ messages: newest, hasMore })}`;
    if (size + entry.length > maxChars) continue;
    size += entry.length + 1;
    groupEntries.push(entry);
  }

  return `{${head},"messages":{${msgEntries.join(',')}},"groupMessages":{${groupEntries.join(',')}}}`;
}

/** Parse a saved cache back; null when corrupt or another version. */
export function parseMobileCache(json: string, computerId: string, now = Date.now()): MobileCacheData | null {
  let raw: Record<string, unknown>;
  try { raw = JSON.parse(json) as Record<string, unknown>; } catch { return null; }
  if (!raw || typeof raw !== 'object' || raw.v !== VERSION) return null;

  const messages: MobileCacheData['messages'] = {};
  if (raw.messages && typeof raw.messages === 'object') {
    for (const [id, entry] of Object.entries(raw.messages as Record<string, unknown>)) {
      const c = entry as { messages?: unknown; hasMore?: unknown } | null;
      if (c && Array.isArray(c.messages)) messages[id] = { messages: c.messages as Message[], hasMore: !!c.hasMore };
    }
  }

  const groupMessages: MobileCacheData['groupMessages'] = {};
  if (raw.groupMessages && typeof raw.groupMessages === 'object') {
    for (const [key, entry] of Object.entries(raw.groupMessages as Record<string, unknown>)) {
      const c = entry as { messages?: unknown; hasMore?: unknown } | null;
      if (c && Array.isArray(c.messages)) groupMessages[key] = { messages: c.messages as GroupMessage[], hasMore: !!c.hasMore };
    }
  }

  const notes = Array.isArray(raw.notes) ? (raw.notes as NoteSummary[]) : [];
  const noteBodies: Record<string, Note> = {};
  if (raw.noteBodies && typeof raw.noteBodies === 'object') {
    for (const [id, n] of Object.entries(raw.noteBodies as Record<string, unknown>)) {
      if (n && typeof n === 'object' && typeof (n as Note).id === 'string' && typeof (n as Note).body === 'string') {
        noteBodies[id] = n as Note;
      }
    }
  }
  const shares = Array.isArray(raw.shares) ? (raw.shares as SharedPage[]) : [];
  const outbox = Array.isArray(raw.outbox) ? normalizeRestoredOutbox(raw.outbox, computerId, now) : [];
  return {
    savedAt: typeof raw.savedAt === 'number' ? raw.savedAt : now,
    messages,
    groupMessages,
    notes,
    noteBodies,
    shares,
    outbox,
  };
}
