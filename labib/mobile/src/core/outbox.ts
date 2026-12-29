/**
 * Offline & waking outbox for the phone, mirroring the desktop's `lib/outbox.ts`: messages to bots, messages in group
 * rooms, and quick task edits show at once even while a cloud computer is still waking or the line is down, and go out
 * in order once `hello` arrives. Each message carries its `local:` id as `clientId` so a dropped connection mid-send is
 * safely retried without duplicates.
 *
 * Pure state machine: `platform/app.ts` holds the outbox, persists it in the sealed local cache, and pumps it when the
 * link connects.
 */
import { CLOUD_READY_TIMEOUT_MS } from '@appubot/client';
import { LOCAL_PREFIX, isLocalId, newLocalId } from '@appubot/chat-core';
import type { TaskPatch, TaskStatus } from '@appubot/protocol';

export { LOCAL_PREFIX, isLocalId, newLocalId };

/** how long a message waits for a cloud computer to wake and answer before showing "Not sent" */
export const CLOUD_SEND_WAIT_MS = CLOUD_READY_TIMEOUT_MS + 30_000;
/** how long a message waits for a local/LAN computer before showing "Not sent" */
export const LOCAL_SEND_WAIT_MS = 60_000;
/** a queued message restored from an earlier launch older than this waits for Try again instead of firing by itself */
export const QUEUED_MAX_AGE_MS = 12 * 60 * 60_000;

/** temporary thread id used locally when messaging a bot that has no thread yet before `hello` arrives */
export const LOCAL_THREAD_PREFIX = 'local:thread:';
export const localThreadIdFor = (botId: string): string => `${LOCAL_THREAD_PREFIX}${botId}`;
export const isLocalThreadId = (id: string | undefined): boolean => !!id && id.startsWith(LOCAL_THREAD_PREFIX);

export type SendState = 'queued' | 'sending' | 'failed';

export interface QueuedBotSend {
  kind: 'bot';
  localId: string;
  computerId: string;
  botId: string;
  /** known thread id, or `local:thread:<botId>` when the bot had no thread yet at send time */
  threadId: string;
  text: string;
  sentAt: number;
  state: SendState;
}

export interface QueuedGroupSend {
  kind: 'group';
  localId: string;
  computerId: string;
  groupId: string;
  chatId?: string;
  text: string;
  sentAt: number;
  state: SendState;
}

export interface QueuedTaskAdd {
  kind: 'task_add';
  localId: string;
  computerId: string;
  title: string;
  status: TaskStatus;
  note?: string;
  sentAt: number;
  state: SendState;
}

export interface QueuedTaskUpdate {
  kind: 'task_update';
  localId: string;
  computerId: string;
  taskId: string;
  patch: Pick<TaskPatch, 'status' | 'review'>;
  sentAt: number;
  state: SendState;
}

export type OutboxItem = QueuedBotSend | QueuedGroupSend | QueuedTaskAdd | QueuedTaskUpdate;

export interface Outbox {
  items: OutboxItem[];
}

export const emptyOutbox = (): Outbox => ({ items: [] });

export function addOutboxItem(box: Outbox, item: OutboxItem): Outbox {
  if (box.items.some((x) => x.localId === item.localId)) return box;
  return { items: [...box.items, item] };
}

export function patchOutboxItem(box: Outbox, localId: string, change: Partial<OutboxItem>): Outbox {
  let changed = false;
  const items = box.items.map((x) => {
    if (x.localId !== localId) return x;
    changed = true;
    return { ...x, ...change } as OutboxItem;
  });
  return changed ? { items } : box;
}

export function removeOutboxItem(box: Outbox, localId: string): Outbox {
  const items = box.items.filter((x) => x.localId !== localId);
  return items.length === box.items.length ? box : { items };
}

export function dropOutboxForComputer(box: Outbox, computerId: string): Outbox {
  const items = box.items.filter((x) => x.computerId !== computerId);
  return items.length === box.items.length ? box : { items };
}

/** Update any queued bot sends that targeted a temporary `local:thread:<botId>` once a real thread id exists. */
export function rethreadOutbox(box: Outbox, computerId: string, fromThreadId: string, toThreadId: string): Outbox {
  let changed = false;
  const items = box.items.map((x) => {
    if (x.kind !== 'bot' || x.computerId !== computerId || x.threadId !== fromThreadId) return x;
    changed = true;
    return { ...x, threadId: toThreadId };
  });
  return changed ? { items } : box;
}

/** Items due to be sent now for `computerId`, oldest first. */
export function dueOutboxItems(box: Outbox, computerId: string | null): OutboxItem[] {
  if (!computerId) return [];
  return box.items
    .filter((x) => x.computerId === computerId && x.state === 'queued')
    .sort((a, b) => a.sentAt - b.sentAt);
}

/** Whether any non-failed outbox item is still waiting for `computerId`. */
export function hasPendingOutbox(box: Outbox, computerId: string | null): boolean {
  if (!computerId) return false;
  return box.items.some((x) => x.computerId === computerId && x.state !== 'failed');
}

/** Mark every non-failed item for `computerId` as failed (unauthorized / incompatible computer). */
export function failOutboxForComputer(box: Outbox, computerId: string): { box: Outbox; failed: OutboxItem[] } {
  const failed: OutboxItem[] = [];
  const items = box.items.map((x) => {
    if (x.computerId !== computerId || x.state === 'failed') return x;
    const next = { ...x, state: 'failed' as const };
    failed.push(next);
    return next;
  });
  return failed.length ? { box: { items }, failed } : { box, failed };
}

/**
 * Mark queued items that have waited longer than `waitMs` as failed, and return when the next item would expire (or
 * null if none remain queued).
 */
export function expireOutboxItems(
  box: Outbox,
  computerId: string,
  waitMs: number,
  now: number,
): { box: Outbox; expired: OutboxItem[]; nextCheckMs: number | null } {
  const expired: OutboxItem[] = [];
  let soonest = Infinity;
  const items = box.items.map((x) => {
    if (x.computerId !== computerId || x.state !== 'queued') return x;
    const age = now - x.sentAt;
    if (age >= waitMs) {
      const next = { ...x, state: 'failed' as const };
      expired.push(next);
      return next;
    }
    soonest = Math.min(soonest, waitMs - age);
    return x;
  });
  return {
    box: expired.length ? { items } : box,
    expired,
    nextCheckMs: soonest < Infinity ? soonest : null,
  };
}

/**
 * Restored items from a saved local cache: any `sending` item interrupted by app exit returns to `queued` unless it is
 * older than `QUEUED_MAX_AGE_MS`, in which case it comes back as `failed` so it never fires unexpectedly hours later.
 */
export function normalizeRestoredOutbox(raw: readonly unknown[], computerId: string, now = Date.now()): OutboxItem[] {
  const out: OutboxItem[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const x = item as Partial<OutboxItem>;
    if (typeof x.localId !== 'string' || !x.localId.startsWith(LOCAL_PREFIX) || typeof x.sentAt !== 'number') continue;
    const state: SendState = x.state === 'failed' || now - x.sentAt > QUEUED_MAX_AGE_MS ? 'failed' : 'queued';
    if (x.kind === 'bot' && typeof x.botId === 'string' && typeof x.threadId === 'string' && typeof x.text === 'string') {
      out.push({ kind: 'bot', localId: x.localId, computerId, botId: x.botId, threadId: x.threadId, text: x.text, sentAt: x.sentAt, state });
    } else if (x.kind === 'group' && typeof x.groupId === 'string' && typeof x.text === 'string') {
      out.push({ kind: 'group', localId: x.localId, computerId, groupId: x.groupId, ...(typeof x.chatId === 'string' ? { chatId: x.chatId } : {}), text: x.text, sentAt: x.sentAt, state });
    } else if (x.kind === 'task_add' && typeof x.title === 'string' && (x.status === 'todo' || x.status === 'in_progress' || x.status === 'done')) {
      out.push({ kind: 'task_add', localId: x.localId, computerId, title: x.title, status: x.status, ...(typeof x.note === 'string' ? { note: x.note } : {}), sentAt: x.sentAt, state });
    } else if (x.kind === 'task_update' && typeof x.taskId === 'string' && x.patch && typeof x.patch === 'object') {
      out.push({ kind: 'task_update', localId: x.localId, computerId, taskId: x.taskId, patch: x.patch, sentAt: x.sentAt, state });
    }
  }
  return out;
}

/** Merge restored items into an existing outbox without duplicating any already present in memory. */
export function mergeOutboxItems(box: Outbox, restored: readonly OutboxItem[]): Outbox {
  if (!restored.length) return box;
  const seen = new Set(box.items.map((x) => x.localId));
  const extra = restored.filter((x) => !seen.has(x.localId));
  return extra.length ? { items: [...extra, ...box.items] } : box;
}
