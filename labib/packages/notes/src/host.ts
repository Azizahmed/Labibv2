/**
 * Notes in the core (`CoreDeps.notes`, apps/desktop/src/main/core/context.ts `NotesHost`): the notes of the workspace
 * the core serves, kept in its data folder as `labib-notes/<id>.md` (a workspace switch makes a new core, and so a new
 * host, on the other folder). A removed note moves to `labib-notes/.trash/`. The callers' rights come from who the core
 * says they are (`NoteCaller`: the connection's role and team member, an agent session's bot and chat), never from what
 * they send.
 */
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { MethodParams, MethodResult, Note } from '@appubot/protocol';
import { NoteBook } from './book';
import { formatNote, NOTE_ID_RE, parseNote } from './format';
import { NoteError, PERSON_VIAS, type NoteViewer } from './rules';

/** the folder in a workspace's data folder */
export const NOTES_DIR = 'labib-notes';

/** who calls, as the core knows it (handlers.ts `CallCtx`) */
export interface NoteCaller {
  role: 'owner' | 'full' | 'limited' | 'agent';
  /** a team's computer: the member the device belongs to */
  member?: string;
  /** an agent session: its bot and chat */
  agent?: { botId: string; threadId: string };
}

/** what the host needs of the core, as a structural type (the core's `CoreCtx` satisfies it) */
export interface NotesCore {
  paths: { dataDir: string };
  bus: { emit(event: 'notes.changed', payload: { at: number; id?: string }): void };
  log: { warn(msg: string, ...a: unknown[]): void };
  s: {
    bots: { get(id: string): { memberId?: string } | undefined };
    threads: { messages(id: string, o?: { before?: number; limit?: number }): { role: string; via?: string }[] };
  };
}

export interface NotesHostApi {
  list(p: MethodParams<'notes.list'>, who: NoteCaller): MethodResult<'notes.list'>;
  get(p: MethodParams<'notes.get'>, who: NoteCaller): MethodResult<'notes.get'>;
  add(p: MethodParams<'notes.add'>, who: NoteCaller): MethodResult<'notes.add'>;
  update(p: MethodParams<'notes.update'>, who: NoteCaller): MethodResult<'notes.update'>;
  remove(p: MethodParams<'notes.remove'>, who: NoteCaller): MethodResult<'notes.remove'>;
}

export interface NotesHostOptions {
  /** the core's own error (`RpcError`), so the gateway answers with the code */
  fail: (code: string, message: string) => Error;
  now?: () => number;
}

/** every note in the folder that still reads (one bad file never loses the others) */
export function readNotes(dir: string): Note[] {
  if (!existsSync(dir)) return [];
  const out: Note[] = [];
  const ids = new Set<string>();
  for (const name of readdirSync(dir)) {
    if (!name.endsWith('.md')) continue;
    const file = join(dir, name);
    try {
      const st = statSync(file);
      if (!st.isFile()) continue;
      const n = parseNote(readFileSync(file, 'utf8'), name.slice(0, -3), st.mtimeMs);
      if (n && !ids.has(n.id)) { ids.add(n.id); out.push(n); }
    } catch { /* unreadable: left as it is */ }
  }
  return out;
}

function writePrivate(file: string, text: string): void {
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, text, { mode: 0o600 });
  renameSync(tmp, file);
  try { chmodSync(file, 0o600); } catch { /* not every file system keeps modes */ }
}

export function createNotesHost(core: NotesCore, o: NotesHostOptions): NotesHostApi {
  const dir = join(core.paths.dataDir, NOTES_DIR);
  const now = o.now ?? Date.now;
  const fileOf = (id: string): string => {
    if (!NOTE_ID_RE.test(id)) throw new NoteError('invalid_params', `No note ${id}.`);
    return join(dir, `${id}.md`);
  };
  const keep = (id: string, note: Note | null) => {
    try {
      mkdirSync(dir, { recursive: true, mode: 0o700 });
      const file = fileOf(id);
      if (note) writePrivate(file, formatNote(note));
      else if (existsSync(file)) {
        const trash = join(dir, '.trash');
        mkdirSync(trash, { recursive: true, mode: 0o700 });
        renameSync(file, join(trash, `${id}.${now()}.md`));
      }
    } catch (e) {
      core.log.warn(`notes: couldn’t keep note ${id}: ${e instanceof Error ? e.message : String(e)}`);
    }
  };
  const book = new NoteBook(readNotes(dir), {
    now,
    onChange: (id, note) => {
      keep(id, note);
      core.bus.emit('notes.changed', { at: now(), id });
    },
  });

  /** the turn the bot is in came from the person: the chat's latest message from the user side was the person's */
  const askedByPerson = (threadId: string): boolean => {
    try {
      const last = core.s.threads.messages(threadId, { limit: 30 }).filter((m) => m.role === 'user').at(-1);
      return !!last && PERSON_VIAS.has(last.via ?? 'desktop');
    } catch {
      return false;
    }
  };

  const viewerOf = (who: NoteCaller): NoteViewer => {
    if (who.role === 'agent') {
      if (!who.agent) throw o.fail('forbidden', 'No agent session.');
      const { botId, threadId } = who.agent;
      const member = core.s.bots.get(botId)?.memberId;
      return { kind: 'bot', botId, ...(member ? { member } : {}), askedByPerson: () => askedByPerson(threadId) };
    }
    // the computer's owner and a team's admin see everyone's; the owner's own phone too (a full device of no member)
    const admin = who.role === 'owner' || (who.role === 'full' && !who.member);
    return { kind: 'person', admin, ...(who.member ? { member: who.member } : {}) };
  };

  const run = <T>(fn: () => T): T => {
    try { return fn(); } catch (e) {
      if (e instanceof NoteError) throw o.fail(e.code, e.message);
      throw e;
    }
  };

  return {
    list: (p, who) => run(() => book.list(viewerOf(who), { ...(p?.query ? { query: p.query } : {}), ...(p?.tag ? { tag: p.tag } : {}) })),
    get: (p, who) => run(() => book.get(p.id, viewerOf(who))),
    add: (p, who) => run(() => book.add(p ?? {}, viewerOf(who), who.agent ? { threadId: who.agent.threadId } : {})),
    update: (p, who) => run(() => book.update(p.id, p.patch, viewerOf(who), p.base)),
    remove: (p, who) => run(() => { book.remove(p.id, viewerOf(who)); return { ok: true as const }; }),
  };
}
