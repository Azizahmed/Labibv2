/**
 * LABIB: how the replies of routine runs ended, for Planning, without loading their chats. Planning shows a month of
 * runs, and most are in chats nobody has open: each of those files is read at most once for as long as it doesn't
 * change, nothing of it stays in memory, and what was found is kept in `routine-replies.json`.
 *
 * The chats stay the truth; this file is only a memo of them. A chat already in memory is asked directly. For any
 * other, the memo holds while the file's time and size are the ones it was made from, so whatever changes the file (the
 * person goes on with the chat, deletes the reply, another copy of Labib writes it, an older Labib that knows nothing
 * of this memo) has it read again. Losing the memo costs one more reading.
 */
import { readFileSync, statSync } from 'node:fs';
import { MessageSchema, type Message } from '@appubot/protocol';
import type { JsonFile, RunReply, RunRepliesFile, ThreadStore } from '../store';

const replyOf = (m: Pick<Message, 'status' | 'error'>): RunReply => ({ status: m.status, ...(m.error ? { error: true } : {}) });

export class RunReplies {
  /** what was found since Labib started, by chat: right until the store writes or deletes the chat's file */
  private known = new Map<string, Record<string, RunReply | null>>();

  constructor(private threads: ThreadStore, private memo: JsonFile<RunRepliesFile>) {
    threads.onFile = (id) => { this.known.delete(id); };
  }

  /** Whether `of` answers without touching the disk. */
  ready(threadId: string, ids: readonly string[]): boolean {
    return !!this.threads.loaded(threadId) || this.has(this.known.get(threadId), ids);
  }

  /** The replies `ids` of a chat, null for one that isn't among its recent messages (deleted, archived, not written yet). */
  of(threadId: string, ids: readonly string[]): Record<string, RunReply | null> {
    const live = this.threads.loaded(threadId);
    if (live) return this.pick(live, ids);
    const known = this.known.get(threadId);
    if (known && this.has(known, ids)) return known;
    const found = this.fromFile(threadId, ids);
    // a file that couldn't be read was loaded the store's own way, backup and all: it is in memory now
    if (!found) return this.pick(this.threads.getMessages(threadId), ids);
    this.known.set(threadId, found);
    return found;
  }

  /** Forgets the chats no kept run is in. */
  prune(threadIds: ReadonlySet<string>): void {
    const gone = Object.keys(this.memo.get()).filter((id) => !threadIds.has(id));
    for (const id of this.known.keys()) if (!threadIds.has(id)) this.known.delete(id);
    if (gone.length) this.memo.update((all) => { for (const id of gone) delete all[id]; });
  }

  private has(r: Record<string, RunReply | null> | undefined, ids: readonly string[]): boolean {
    return !!r && ids.every((id) => r[id] !== undefined);
  }

  private pick(messages: readonly Message[], ids: readonly string[]): Record<string, RunReply | null> {
    const out: Record<string, RunReply | null> = Object.fromEntries(ids.map((id) => [id, null]));
    for (const m of messages) if (m.role === 'agent' && out[m.id] !== undefined) out[m.id] = replyOf(m);
    return out;
  }

  private fromFile(threadId: string, ids: readonly string[]): Record<string, RunReply | null> | undefined {
    try {
      const path = this.threads.fileOf(threadId);
      const st = statSync(path, { throwIfNoEntry: false });
      if (!st) return this.pick([], ids);
      const memo = this.memo.get()[threadId];
      if (memo && memo.mtime === st.mtimeMs && memo.size === st.size && this.has(memo.replies, ids)) return memo.replies;
      const raw = (JSON.parse(readFileSync(path, 'utf8')) as { messages?: unknown }).messages;
      const want = new Set(ids);
      // only the runs' own replies are checked against the schema: that, for a whole chat, costs more than reading it
      const replies = (Array.isArray(raw) ? raw : []).flatMap((m: { id?: unknown } | null) => {
        const p = typeof m?.id === 'string' && want.has(m.id) ? MessageSchema.safeParse(m) : undefined;
        // still being written in a chat nobody has loaded: cut off by a crash or a quit, as the store's `endCutOff` ends it
        return p?.success ? [p.data.status === 'streaming' ? { ...p.data, status: 'cancelled' as const } : p.data] : [];
      });
      const found = this.pick(replies, ids);
      this.memo.update((all) => { all[threadId] = { mtime: st.mtimeMs, size: st.size, replies: found }; });
      return found;
    } catch { return undefined; }
  }
}
