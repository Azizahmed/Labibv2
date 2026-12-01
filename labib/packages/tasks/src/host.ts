/**
 * My tasks in the core (`CoreDeps.tasks`, apps/desktop/src/main/core/context.ts `TasksHost`): the book of the
 * workspace the core serves, kept in its data folder as `labib-tasks.json` (a workspace switch makes a new core, and so
 * a new host, on the other folder). The callers' rights come from who the core says they are (`TaskCaller`: the
 * connection's role and team member, an agent session's bot), never from what they send.
 */
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { TaskSchema, type MethodParams, type MethodResult, type Task } from '@appubot/protocol';
import { TaskBook } from './book';
import { PERSON_VIAS, TaskError, type TaskViewer } from './rules';

/** the file in a workspace's data folder */
export const TASKS_FILE = 'labib-tasks.json';

/** who calls, as the core knows it (handlers.ts `CallCtx`) */
export interface TaskCaller {
  role: 'owner' | 'full' | 'limited' | 'agent';
  /** a team's computer: the member the device belongs to */
  member?: string;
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
  };
}

export interface TasksHostApi {
  list(p: MethodParams<'tasks.list'>, who: TaskCaller): MethodResult<'tasks.list'>;
  add(p: MethodParams<'tasks.add'>, who: TaskCaller): MethodResult<'tasks.add'>;
  update(p: MethodParams<'tasks.update'>, who: TaskCaller): MethodResult<'tasks.update'>;
  remove(p: MethodParams<'tasks.remove'>, who: TaskCaller): MethodResult<'tasks.remove'>;
}

export interface TasksHostOptions {
  /** the core's own error (`RpcError`), so the gateway answers with the code */
  fail: (code: string, message: string) => Error;
  now?: () => number;
}

/** what is on disk, keeping every task that still reads (one bad entry never loses the others) */
export function readTasks(file: string): Task[] {
  if (!existsSync(file)) return [];
  try {
    const raw = JSON.parse(readFileSync(file, 'utf8')) as { items?: unknown[] };
    return (raw.items ?? []).flatMap((x) => { const r = TaskSchema.safeParse(x); return r.success ? [r.data] : []; });
  } catch {
    return [];
  }
}

function writeTasks(file: string, items: Task[]): void {
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify({ version: 1, items }, null, 2), { mode: 0o600 });
  renameSync(tmp, file);
  try { chmodSync(file, 0o600); } catch { /* not every file system keeps modes */ }
}

export function createTasksHost(core: TasksCore, o: TasksHostOptions): TasksHostApi {
  const file = join(core.paths.dataDir, TASKS_FILE);
  const book = new TaskBook(readTasks(file), {
    ...(o.now ? { now: o.now } : {}),
    onChange: (items) => {
      try { writeTasks(file, items); } catch (e) { core.log.warn(`tasks: couldn’t keep the list: ${e instanceof Error ? e.message : String(e)}`); }
      core.bus.emit('tasks.changed', { at: (o.now ?? Date.now)() });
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

  const viewerOf = (who: TaskCaller): TaskViewer => {
    if (who.role === 'agent') {
      if (!who.agent) throw o.fail('forbidden', 'No agent session.');
      const { botId, threadId } = who.agent;
      const member = core.s.bots.get(botId)?.memberId;
      return { kind: 'bot', botId, manager: !!core.s.office?.isManager(botId), ...(member ? { member } : {}), askedByPerson: () => askedByPerson(threadId) };
    }
    // the computer's owner and a team's admin see everyone's; the owner's own phone too (a full device of no member)
    const admin = who.role === 'owner' || (who.role === 'full' && !who.member);
    return { kind: 'person', admin, ...(who.member ? { member: who.member } : {}) };
  };

  const run = <T>(fn: () => T): T => {
    try { return fn(); } catch (e) {
      if (e instanceof TaskError) throw o.fail(e.code, e.message);
      throw e;
    }
  };

  return {
    list: (p, who) => run(() => ({ items: book.list(viewerOf(who), { dismissed: p?.dismissed ?? false }) })),
    add: (p, who) => run(() => book.add(p, viewerOf(who), who.agent ? { threadId: who.agent.threadId } : {})),
    update: (p, who) => run(() => book.update(p.id, p.patch, viewerOf(who))),
    remove: (p, who) => run(() => ({ ok: true as const, removed: book.remove(p.id, viewerOf(who)) })),
  };
}
