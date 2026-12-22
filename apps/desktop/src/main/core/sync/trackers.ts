/**
 * LABIB: what changed since the last write, as operations (docs/SYNC-PLAN.md §2). Each tracker keeps a hash of every
 * register it has seen (seeded from the log's state when Labib starts), so a write makes operations only for what it
 * really changed, and a change made while sync was off is found the first time the data is written or scanned again.
 */
import { createHash } from 'node:crypto';
import type { Message } from '@appubot/protocol';
import { entryKey } from '@appubot/chat-core';
import type { OpDraft, OpState } from './ops';

export const hashOf = (v: unknown): string => createHash('sha1').update(JSON.stringify(v) ?? 'undefined').digest('base64');

/** A value sealed with a key this copy doesn't have (or a local one it can't open): never taken for a change or a delete. */
export const LOCKED: unique symbol = Symbol('locked');
const LOCKED_HASH = '!locked';

/** The register `#pos` keeps a record's place in its list. */
export const POS = '#pos';

/** Records of one collection (an agent, a routine, the settings…): a register per field, latest change wins on each. */
export class RecordTracker {
  private snap = new Map<string, Map<string, string>>();
  /** `open`: a collection kept sealed in the log (Phase 4): its value as this copy uses it, or `LOCKED` */
  constructor(readonly c: string, private local: ReadonlySet<string> = new Set(), private open?: (k: string, f: string, v: unknown) => unknown,
    /** whether a record of the log has all it takes to be written here: one still arriving was never seen */
    private whole?: (live: ReadonlyMap<string, unknown>) => boolean) {}

  seed(state: OpState): void {
    this.snap.clear();
    for (const k of state.keys(this.c)) this.seedOne(k, state);
  }

  /** One record as the state has it (after the other copy's changes were applied). */
  seedOne(k: string, state: OpState): void {
    const live = state.live(this.c, k);
    if (!live || (this.whole && !this.whole(live))) { this.snap.delete(k); return; }
    const m = new Map<string, string>();
    for (const [f, v] of live) {
      if (this.local.has(f)) continue; // logged by an earlier version: left as it is
      const plain = this.open ? this.open(k, f, v) : v;
      m.set(f, plain === LOCKED ? LOCKED_HASH : hashOf(plain));
    }
    this.snap.set(k, m);
  }

  /** What a record holds here is taken as seen, whatever the state says (a value there this copy can't open). */
  note(k: string, f: string, v: unknown): void { this.snap.get(k)?.set(f, hashOf(v)); }

  /** The operations that turn the records last seen into `records` (all of the collection's, by key). */
  diff(records: ReadonlyMap<string, Record<string, unknown>>): OpDraft[] {
    const out: OpDraft[] = [];
    for (const [k, rec] of records) out.push(...this.diffOne(k, rec));
    for (const k of [...this.snap.keys()]) {
      if (records.has(k) || [...this.snap.get(k)!.values()].includes(LOCKED_HASH)) continue;
      out.push(...this.diffOne(k, undefined));
    }
    return out;
  }

  /** The operations that turn one record as last seen into `rec` (none: it went). */
  diffOne(k: string, rec: Record<string, unknown> | undefined): OpDraft[] {
    if (!rec) return this.snap.delete(k) ? [{ c: this.c, k, d: 1 }] : [];
    const out: OpDraft[] = [];
    const before = this.snap.get(k) ?? new Map<string, string>();
    const after = new Map<string, string>();
    for (const [f, v] of Object.entries(rec)) {
      if (v === undefined || this.local.has(f)) continue;
      if (v === LOCKED) { const was = before.get(f); if (was) after.set(f, was); continue; }
      const h = hashOf(v);
      after.set(f, h);
      if (before.get(f) !== h) out.push({ c: this.c, k, f, v });
    }
    for (const [f, was] of before) {
      if (after.has(f)) continue;
      if (was === LOCKED_HASH) after.set(f, was); // it isn't here because it can't be opened, not because it went
      else out.push({ c: this.c, k, f, d: 1 });
    }
    this.snap.set(k, after);
    return out;
  }
}

/** A list of records as the map `RecordTracker.diff` takes: by `keyOf`, with each one's place in `#pos`. */
export function keyed<T>(list: readonly T[], keyOf: (x: T) => string): Map<string, Record<string, unknown>> {
  const m = new Map<string, Record<string, unknown>>();
  list.forEach((x, i) => { m.set(keyOf(x), { ...(x as Record<string, unknown>), [POS]: i }); });
  return m;
}

/** A message as it syncs: its revision counter is this copy's own (the event bus's). */
export function syncedMessage(m: Message): Message {
  if (m.rev === undefined) return m;
  const { rev: _rev, ...rest } = m;
  return rest as Message;
}

/**
 * Threads' messages, merged by id (a register per message, record = thread). A reply still being written is left
 * until it settles; a message that only moved to the thread's archive isn't deleted (only `removed` and `replaced` delete).
 */
export class MessageTracker {
  static readonly C = 'messages';
  private snap = new Map<string, Map<string, string>>();

  seed(state: OpState): void {
    this.snap.clear();
    for (const k of state.keys(MessageTracker.C)) {
      const m = new Map<string, string>();
      for (const [f, v] of state.live(MessageTracker.C, k)!) m.set(f, hashOf(syncedMessage(v as Message)));
      this.snap.set(k, m);
    }
  }

  known(threadId: string): boolean { return this.snap.has(threadId); }

  /** One thread's messages as the state has them (after the other copy's changes were applied). */
  seedThread(threadId: string, state: OpState): void {
    const live = state.live(MessageTracker.C, threadId);
    if (!live) { this.snap.delete(threadId); return; }
    // (the state may hold the very object the store does, `rev` stamped on it: it never counts)
    this.snap.set(threadId, new Map([...live].map(([f, v]) => [f, hashOf(syncedMessage(v as Message))])));
  }

  seen(threadId: string, messages: readonly Message[]): OpDraft[] {
    const out: OpDraft[] = [];
    let snap = this.snap.get(threadId);
    if (!snap) { snap = new Map(); this.snap.set(threadId, snap); }
    for (const raw of messages) {
      if (raw.status === 'streaming') continue;
      const m = syncedMessage(raw);
      const h = hashOf(m);
      if (snap.get(m.id) === h) continue;
      snap.set(m.id, h);
      out.push({ c: MessageTracker.C, k: threadId, f: m.id, v: m });
    }
    return out;
  }

  removed(threadId: string, messageId: string): OpDraft[] {
    this.snap.get(threadId)?.delete(messageId);
    return [{ c: MessageTracker.C, k: threadId, f: messageId, d: 1 }];
  }

  /** The thread's messages set whole: the ones it had that aren't among them are deleted. */
  replaced(threadId: string, messages: readonly Message[]): OpDraft[] {
    const snap = this.snap.get(threadId);
    if (!snap) return [];
    const keep = new Set(messages.map((m) => m.id));
    const out: OpDraft[] = [];
    for (const id of [...snap.keys()]) if (!keep.has(id)) out.push(...this.removed(threadId, id));
    return out;
  }

  threadGone(threadId: string): OpDraft[] {
    this.snap.delete(threadId);
    return [{ c: MessageTracker.C, k: threadId, d: 1 }];
  }
}

/** One line of a memory file as it syncs: the line and its place. */
export interface MemoryLine { line: string; pos: number }

const isMemoryEntry = (line: string): boolean => /^\s*(?:[-*+]|\d+[.)])\s+\S/.test(line);

/**
 * A memory file as registers: an entry is keyed by what it says (chat-core `entryKey`, so the same fact written on
 * both sides is one), a heading or other line by its text, each with a count for repeats (`#2`), blank lines too.
 */
export function memoryLines(text: string): Map<string, MemoryLine> {
  const out = new Map<string, MemoryLine>();
  // no file, or an empty one: no memory (not one blank line)
  if (!text) return out;
  const seen = new Map<string, number>();
  text.split('\n').forEach((line, pos) => {
    const t = line.trim();
    const base = !t ? 'blank' : isMemoryEntry(line) ? `e:${entryKey(line)}` : /^#/.test(t) ? `h:${t}` : `t:${t}`;
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    out.set(`${base}#${n}`, { line, pos });
  });
  return out;
}

/** The memory file the registers make: lines by place, then by key. */
export function memoryText(lines: ReadonlyMap<string, unknown>): string {
  return [...lines.entries()]
    .flatMap(([k, v]) => (v && typeof (v as MemoryLine).line === 'string' ? [{ k, ...(v as MemoryLine) }] : []))
    .sort((a, b) => a.pos - b.pos || (a.k < b.k ? -1 : a.k > b.k ? 1 : 0))
    .map((x) => x.line)
    .join('\n');
}

/** Registers of one map per record (a memory's lines, a folder's files): set when new or changed, deleted when gone. */
export class MapTracker {
  private snap = new Map<string, Map<string, string>>();
  constructor(readonly c: string) {}

  seed(state: OpState): void {
    this.snap.clear();
    for (const k of state.keys(this.c)) {
      const m = new Map<string, string>();
      for (const [f, v] of state.live(this.c, k)!) m.set(f, hashOf(v));
      this.snap.set(k, m);
    }
  }

  diff(k: string, entries: ReadonlyMap<string, unknown>): OpDraft[] {
    const out: OpDraft[] = [];
    const before = this.snap.get(k) ?? new Map<string, string>();
    const after = new Map<string, string>();
    for (const [f, v] of entries) {
      const h = hashOf(v);
      after.set(f, h);
      if (before.get(f) !== h) out.push({ c: this.c, k, f, v });
    }
    for (const f of before.keys()) if (!after.has(f)) out.push({ c: this.c, k, f, d: 1 });
    this.snap.set(k, after);
    return out;
  }

  /** One record as the state has it (after the other copy's changes were applied). */
  seedOne(k: string, state: OpState): void {
    const live = state.live(this.c, k);
    if (!live) { this.snap.delete(k); return; }
    this.snap.set(k, new Map([...live].map(([f, v]) => [f, hashOf(v)])));
  }

  gone(k: string): OpDraft[] {
    if (!this.snap.delete(k)) return [];
    return [{ c: this.c, k, d: 1 }];
  }
}
