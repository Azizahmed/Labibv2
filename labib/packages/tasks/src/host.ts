/**
 * My tasks in the core (`CoreDeps.tasks`, apps/desktop/src/main/core/context.ts `TasksHost`): the book of the
 * workspace the core serves, kept in its data folder as `labib-tasks.json` (a workspace switch makes a new core, and so
 * a new host, on the other folder). The callers' rights come from who the core says they are (`TaskCaller`: the
 * connection's role and team member, an agent session's bot), never from what they send.
 *
 * The file is `{ version: 2, items, sync }`. Version 1 (round 2's first list) had no times and no sync: its tasks read
 * as they are, all day, and the next write makes it version 2. `sync.app` is the calendar timed tasks are copied to
 * (sync.ts), off (null) unless the person switched it on.
 */
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { TaskSchema, TaskStatusSchema, type MethodParams, type MethodResult, type Task } from '@appubot/protocol';
import { TaskBook } from './book';
import { appCalendar, connectedCalendars, type ConnectedApps } from './calendar';
import { dayKey } from './dates';
import { PERSON_VIAS, TaskError, type TaskViewer } from './rules';
import { createCalendarSync, type CalendarSync, type TaskCalendar } from './sync';

/** the file in a workspace's data folder */
export const TASKS_FILE = 'labib-tasks.json';

/** who calls, as the core knows it (handlers.ts `CallCtx`) */
export interface TaskCaller {
  role: 'owner' | 'full' | 'limited' | 'agent';
  /** a team's computer: the member the device belongs to */
  member?: string;
  /** the computer's own account on a team's computer: a person beside the members */
  account?: boolean;
  /** an agent session: its bot and chat */
  agent?: { botId: string; threadId: string };
}

/** what the host needs of the core, as a structural type (the core's `CoreCtx` satisfies it) */
export interface TasksCore {
  paths: { dataDir: string };
  bus: { emit(event: 'tasks.changed', payload: { at: number }): void };
  log: { warn(msg: string, ...a: unknown[]): void };
  s: {
    bots: { get(id: string): { memberId?: string } | undefined };
    threads: { messages(id: string, o?: { before?: number; limit?: number }): { role: string; via?: string }[] };
    office?: { isManager(botId: string): boolean };
    /** which copy of one Labib does what must be done once (absent, or `mine`: this one) */
    runner?: { mine: boolean; unsure: boolean };
    /** the person's connected apps (Composio): the calendars sync can write to */
    composio?: ConnectedApps;
  };
}

/** what the core reads and writes tasks through when one Labib is on several computers (its `DataSource`, docs/SYNC-PLAN.md) */
export interface SyncedTasks {
  read(): Map<string, Record<string, unknown>>;
  get(k: string): Record<string, unknown> | undefined;
  write(changed: ReadonlyMap<string, Record<string, unknown> | undefined>): void;
  onWrite: ((k?: string) => void) | null;
}

export interface TasksHostApi {
  records: SyncedTasks;
  /** the calendar they are copied to, one record (`calendar`) */
  calendarChoice: SyncedTasks;
  /** this copy of Labib writes the calendar from now */
  takeOver(): void;
  list(p: MethodParams<'tasks.list'>, who: TaskCaller): MethodResult<'tasks.list'>;
  add(p: MethodParams<'tasks.add'>, who: TaskCaller): MethodResult<'tasks.add'>;
  update(p: MethodParams<'tasks.update'>, who: TaskCaller): MethodResult<'tasks.update'>;
  remove(p: MethodParams<'tasks.remove'>, who: TaskCaller): MethodResult<'tasks.remove'>;
  syncGet(who: TaskCaller): Promise<MethodResult<'tasks.sync.get'>>;
  syncSet(p: MethodParams<'tasks.sync.set'>, who: TaskCaller): Promise<MethodResult<'tasks.sync.set'>>;
  /** the calendar passes so far are done (tests) */
  synced(): Promise<void>;
}

export interface TasksHostOptions {
  /** the core's own error (`RpcError`), so the gateway answers with the code */
  fail: (code: string, message: string) => Error;
  now?: () => number;
  /** the calendar for an app's slug (tests give a fake; the default reaches it through `core.s.composio`) */
  calendar?: (slug: string) => TaskCalendar | null;
  /** the calendars connected and usable (tests give a fake) */
  calendars?: () => Promise<{ slug: string; name: string }[]>;
  timeZone?: () => string;
}

/** what the file keeps besides the tasks */
export interface TaskFileSync { app: string | null; /** the team member whose calendar it is (a team's computer) */ member?: string }
export const TASKS_FILE_VERSION = 2;

/** what is on disk, keeping every task that still reads (one bad entry never loses the others); any version so far */
export function readTaskFile(file: string): { items: Task[]; sync: TaskFileSync; version: number } {
  const none = { items: [], sync: { app: null }, version: TASKS_FILE_VERSION };
  if (!existsSync(file)) return none;
  try {
    const raw = JSON.parse(readFileSync(file, 'utf8')) as { version?: number; items?: unknown[]; sync?: { app?: unknown; member?: unknown } };
    const items = (raw.items ?? []).flatMap((x) => { const r = TaskSchema.safeParse(withStatus(x)); return r.success ? [r.data] : []; });
    const app = typeof raw.sync?.app === 'string' && raw.sync.app ? raw.sync.app : null;
    const member = typeof raw.sync?.member === 'string' && raw.sync.member ? raw.sync.member : undefined;
    return { items, sync: { app, ...(member ? { member } : {}) }, version: typeof raw.version === 'number' ? raw.version : 1 };
  } catch {
    return none;
  }
}

/**
 * A task as it was kept, with a state the book knows: To do, In progress or Done. A task kept without one, or with a
 * state this Labib doesn't know (an older or a newer list), reads as Done when it was finished (`doneAt`) and To do
 * otherwise, rather than being lost; the next write keeps that state.
 */
export function withStatus(x: unknown): unknown {
  if (!x || typeof x !== 'object') return x;
  const t = x as { status?: unknown; doneAt?: unknown };
  if (TaskStatusSchema.safeParse(t.status).success) return x;
  return { ...t, status: typeof t.doneAt === 'number' ? 'done' : 'todo' };
}

/** the tasks on disk */
export const readTasks = (file: string): Task[] => readTaskFile(file).items;

function writeTasks(file: string, items: Task[], sync: TaskFileSync): void {
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify({ version: TASKS_FILE_VERSION, items, sync }, null, 2), { mode: 0o600 });
  renameSync(tmp, file);
  try { chmodSync(file, 0o600); } catch { /* not every file system keeps modes */ }
}

export function createTasksHost(core: TasksCore, o: TasksHostOptions): TasksHostApi {
  const file = join(core.paths.dataDir, TASKS_FILE);
  const disk = readTaskFile(file);
  let syncApp = disk.sync.app;
  let syncMember = disk.sync.member;
  let syncError: string | undefined;
  const syncKept = (): TaskFileSync => ({ app: syncApp, ...(syncMember ? { member: syncMember } : {}) });
  const keep = (items: Task[]) => {
    try { writeTasks(file, items, syncKept()); } catch (e) { core.log.warn(`tasks: couldn’t keep the list: ${e instanceof Error ? e.message : String(e)}`); }
  };
  let sync: CalendarSync | null = null;
  const book = new TaskBook(disk.items, {
    ...(o.now ? { now: o.now } : {}),
    onChange: (items) => {
      keep(items);
      records.onWrite?.();
      core.bus.emit('tasks.changed', { at: (o.now ?? Date.now)() });
      if (syncApp) void sync?.kick();
    },
  });

  const changedNow = () => core.bus.emit('tasks.changed', { at: (o.now ?? Date.now)() });
  const records: SyncedTasks = {
    onWrite: null,
    read: () => new Map(book.all().map((t) => [t.id, { ...t }])),
    get: (k) => { const t = book.find(k); return t && { ...t }; },
    write: (changed) => {
      const next = new Map<string, Task | undefined>();
      for (const [id, r] of changed) {
        const t = r && TaskSchema.safeParse(withStatus({ ...r, id }));
        if (t && !t.success) { core.log.warn(`tasks: a task from another copy doesn’t read: ${id}`); continue; }
        next.set(id, t?.data);
      }
      book.put(next);
      writeTasks(file, book.all(), syncKept());
      calSync.forget([...next].filter(([, t]) => !t).map(([id]) => id));
      changedNow();
      if (syncApp) void calSync.kick();
    },
  };
  const calendarChoice: SyncedTasks = {
    onWrite: null,
    read: () => new Map([['calendar', { app: syncApp }]]),
    get: () => ({ app: syncApp }),
    write: (changed) => {
      const app = changed.get('calendar')?.app;
      const next = typeof app === 'string' && app ? app : null;
      if (next === syncApp) return;
      syncApp = next;
      syncError = undefined;
      writeTasks(file, book.all(), syncKept());
      changedNow();
      if (syncApp) void calSync.kick();
    },
  };

  const calendarOf = o.calendar ?? ((slug: string) => (core.s.composio ? appCalendar(core.s.composio, slug) : null));
  const calendarsNow = o.calendars ?? (() => connectedCalendars(core.s.composio));
  const calSync = createCalendarSync({
    // the calendar is one person's: a colleague's private tasks never go to it
    items: () => book.all().filter((t) => !t.owner || t.shared || t.owner === syncMember),
    link: (id, link) => book.link(id, link),
    calendar: async () => (syncApp ? calendarOf(syncApp) : null),
    today: () => dayKey(new Date((o.now ?? Date.now)())),
    writes: () => !core.s.runner || (core.s.runner.mine && !core.s.runner.unsure),
    ...(o.timeZone ? { timeZone: o.timeZone } : {}),
    onResult: (error) => {
      if (error === syncError) return;
      syncError = error;
      core.bus.emit('tasks.changed', { at: (o.now ?? Date.now)() });
    },
    log: (msg) => core.log.warn(msg),
  });
  sync = calSync;
  // a list kept before round 2's times is written once in this version; sync on at start catches up what changed
  if (disk.version < TASKS_FILE_VERSION && existsSync(file)) keep(book.all());
  if (syncApp) void calSync.kick();

  /** the person alone switches sync: the computer's owner, a team's admin, the owner's own phone */
  const person = (who: TaskCaller): void => {
    const v = viewerOf(who);
    if (v.kind !== 'person' || !v.admin) throw o.fail('forbidden', 'Only the person whose computer this is can change calendar sync.');
  };
  const syncState = async (): Promise<MethodResult<'tasks.sync.get'>> => ({
    app: syncApp, apps: await calendarsNow(), ...(syncApp && syncError ? { error: syncError } : {}),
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

  const viewerOf = (who: TaskCaller): TaskViewer => {
    if (who.role === 'agent') {
      if (!who.agent) throw o.fail('forbidden', 'No agent session.');
      const { botId, threadId } = who.agent;
      const member = core.s.bots.get(botId)?.memberId;
      return { kind: 'bot', botId, manager: !!core.s.office?.isManager(botId), ...(member ? { member } : {}), askedByPerson: () => askedByPerson(threadId) };
    }
    // the computer's owner, a team's admin, and the owner's own phone (a full device of no member)
    const admin = who.role === 'owner' || (who.role === 'full' && !who.member);
    return { kind: 'person', admin, ...(who.member ? { member: who.member } : {}), ...(who.account ? { account: true } : {}) };
  };

  const run = <T>(fn: () => T): T => {
    try { return fn(); } catch (e) {
      if (e instanceof TaskError) throw o.fail(e.code, e.message);
      throw e;
    }
  };

  return {
    records, calendarChoice,
    takeOver: () => { if (syncApp) void calSync.kick(); },
    list: (p, who) => run(() => ({ items: book.list(viewerOf(who), { dismissed: p?.dismissed ?? false }) })),
    add: (p, who) => run(() => book.add(p, viewerOf(who), who.agent ? { threadId: who.agent.threadId } : {})),
    update: (p, who) => run(() => book.update(p.id, p.patch, viewerOf(who))),
    remove: (p, who) => run(() => ({ ok: true as const, removed: book.remove(p.id, viewerOf(who)) })),
    syncGet: async (who) => { person(who); return syncState(); },
    syncSet: async (p, who) => {
      person(who);
      if (p.app) {
        const apps = await calendarsNow();
        if (!apps.some((a) => a.slug === p.app)) throw o.fail('invalid_params', 'That calendar isn’t connected. Connect it in Apps first.');
      }
      if (p.app !== syncApp || (p.app && who.member !== syncMember)) {
        syncApp = p.app;
        syncMember = who.member;
        syncError = undefined;
        keep(book.all());
        calendarChoice.onWrite?.();
        core.bus.emit('tasks.changed', { at: (o.now ?? Date.now)() });
      }
      // on: the timed tasks go to the calendar now, the ones it refused before included
      if (syncApp) await calSync.kick({ retry: true });
      return syncState();
    },
    synced: () => calSync.idle(),
  };
}
