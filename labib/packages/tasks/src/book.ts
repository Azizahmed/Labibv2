/**
 * The task book: every task of one workspace, and the only place they change. Pure (no files): the host (host.ts)
 * gives it what was on disk and writes what it hands to `onChange`; the window's preview runs the same book in memory.
 */
import type { Task, TaskCalendarLink, TaskPatch, TaskWho } from '@appubot/protocol';
import { canSee, checkChange, checkRemove, TaskError, type TaskViewer } from './rules';

/** what `tasks.add` takes */
export interface TaskInput {
  title: string;
  notes?: string;
  status?: Task['status'];
  priority?: Task['priority'];
  due?: string;
  /** the due day's time, HH:MM (needs `due`) */
  time?: string;
  /** a meeting's length in minutes (needs `time`) */
  duration?: number;
  start?: string;
  assignee?: TaskWho;
  shared?: boolean;
  team?: string;
  parentId?: string;
  blockedBy?: string[];
  /** the note a checklist line was sent from (Notes' Send to Tasks); a person's only */
  note?: string;
}

export interface TaskBookOptions {
  now?: () => number;
  newId?: () => string;
  /** the book changed: everything in it, to keep */
  onChange?: (items: Task[]) => void;
}

/** where a bot's capture came from: its chat */
export interface CaptureFrom { threadId?: string }

let seq = 0;
const defaultId = (): string => `task_${Date.now().toString(36)}${(seq++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export class TaskBook {
  private items: Task[];
  private readonly now: () => number;
  private readonly newId: () => string;

  constructor(items: Task[] = [], private readonly o: TaskBookOptions = {}) {
    this.items = [...items];
    this.now = o.now ?? Date.now;
    this.newId = o.newId ?? defaultId;
  }

  all(): Task[] { return [...this.items]; }

  get(id: string, v: TaskViewer): Task {
    const t = this.items.find((x) => x.id === id);
    if (!t || !canSee(t, v)) throw new TaskError('not_found', `No task ${id}.`);
    return t;
  }

  /** the tasks `v` may see, in the order they were made; dismissed captures only when asked for */
  list(v: TaskViewer, o: { dismissed?: boolean } = {}): Task[] {
    return this.items.filter((t) => canSee(t, v) && (o.dismissed || t.review !== 'dismissed'));
  }

  add(input: TaskInput, v: TaskViewer, from: CaptureFrom = {}): Task {
    checkWhen(input.due, input.time, input.duration);
    const when = { ...(input.due ? { due: input.due } : {}), ...(input.due && input.time ? { time: input.time } : {}), ...(input.due && input.time && input.duration ? { duration: input.duration } : {}) };
    const now = this.now();
    const parent = input.parentId ? this.get(input.parentId, v) : undefined;
    const blockedBy = this.visibleIds(input.blockedBy ?? [], v);
    let task: Task;
    if (v.kind === 'bot') {
      // a bot's task is for the person, captured: kept or dismissed by them; for itself only when the person asked
      const self = input.assignee?.kind === 'bot';
      if (self && input.assignee!.id !== undefined && input.assignee!.id !== v.botId) throw new TaskError('forbidden', 'A bot can assign a task only to the person or to itself.');
      if (input.assignee?.kind === 'person' && input.assignee.id !== undefined && input.assignee.id !== v.member) throw new TaskError('forbidden', 'A bot captures tasks for its own person only.');
      if (self && !(v.askedByPerson?.() ?? false)) {
        throw new TaskError('forbidden', 'A task assigned to you is only for work the person asked you for in this chat. Routines stay in Routines; capture it for the person instead.');
      }
      if (parent && !canSee(parent, v)) throw new TaskError('not_found', `No task ${parent.id}.`);
      const suggested: Task['suggested'] = v.manager ? [...(input.priority ? ['priority' as const] : []), ...(input.due ? ['due' as const] : [])] : [];
      task = {
        id: this.newId(),
        title: input.title.trim(),
        notes: input.notes ?? '',
        status: self && input.status ? input.status : 'todo',
        priority: (v.manager || self) && input.priority ? input.priority : 'normal',
        ...when,
        ...(self && input.start ? { start: input.start } : {}),
        assignee: self ? { kind: 'bot', id: v.botId } : { kind: 'person', ...(v.member ? { id: v.member } : {}) },
        ...(parent?.owner ?? v.member ? { owner: parent?.owner ?? v.member } : {}),
        shared: parent?.shared ?? false,
        ...(parent?.team ? { team: parent.team } : {}),
        ...(parent ? { parentId: parent.id } : {}),
        blockedBy,
        source: { kind: 'bot', id: v.botId, ...(from.threadId ? { threadId: from.threadId } : {}) },
        review: 'pending',
        suggested,
        createdAt: now,
        updatedAt: now,
      };
    } else {
      const assignee: TaskWho = input.assignee ?? { kind: 'person', ...(v.member ? { id: v.member } : {}) };
      // a task given to another person is theirs; a member (not an admin) can only hand it over through the team's shared list
      const forOther = assignee.kind === 'person' && assignee.id !== v.member;
      const owner = parent?.owner ?? (assignee.kind === 'person' && v.admin ? assignee.id : v.member);
      const shared = parent?.shared ?? input.shared ?? (forOther && !v.admin);
      task = {
        id: this.newId(),
        title: input.title.trim(),
        notes: input.notes ?? '',
        status: input.status ?? 'todo',
        priority: input.priority ?? 'normal',
        ...when,
        ...(input.start ? { start: input.start } : {}),
        assignee,
        ...(owner ? { owner } : {}),
        shared,
        ...(input.team ?? parent?.team ? { team: input.team ?? parent?.team } : {}),
        ...(parent ? { parentId: parent.id } : {}),
        blockedBy,
        source: { kind: 'person', ...(v.member ? { id: v.member } : {}) },
        suggested: [],
        createdAt: now,
        updatedAt: now,
        ...(input.status === 'done' ? { doneAt: now } : {}),
        ...(input.note ? { note: input.note } : {}),
      };
    }
    this.items = [...this.items, task];
    this.changed();
    return task;
  }

  update(id: string, patch: TaskPatch, v: TaskViewer): Task {
    const t = this.get(id, v);
    checkChange(t, patch, v);
    const now = this.now();
    const next: Task = { ...t, updatedAt: now };
    if (patch.title !== undefined) next.title = patch.title.trim();
    if (patch.notes !== undefined) next.notes = patch.notes;
    if (patch.priority !== undefined) { next.priority = patch.priority; next.suggested = next.suggested.filter((s) => s !== 'priority'); }
    if (patch.due !== undefined) { setOrClear(next, 'due', patch.due); next.suggested = next.suggested.filter((s) => s !== 'due'); }
    // a day taken away takes its time and length with it; a time taken away, the length
    if (patch.time !== undefined) { if (patch.time === null || patch.time === '') delete next.time; else next.time = patch.time; }
    if (patch.duration !== undefined) { if (patch.duration === null) delete next.duration; else next.duration = patch.duration; }
    if (!next.due) { delete next.time; delete next.duration; }
    if (!next.time) delete next.duration;
    if ((patch.time && !next.due) || (patch.duration && !next.time)) checkWhen(next.due, patch.time ?? next.time, patch.duration ?? undefined);
    if (patch.start !== undefined) setOrClear(next, 'start', patch.start);
    if (patch.team !== undefined) setOrClear(next, 'team', patch.team);
    if (patch.shared !== undefined) next.shared = patch.shared;
    if (patch.assignee !== undefined) {
      next.assignee = patch.assignee;
      if (v.kind === 'person' && patch.assignee.kind === 'person' && patch.assignee.id !== v.member && !v.admin) next.shared = true;
    }
    if (patch.blockedBy !== undefined) next.blockedBy = this.visibleIds(patch.blockedBy, v).filter((b) => b !== id);
    if (patch.parentId !== undefined) {
      if (patch.parentId === null) delete next.parentId;
      else {
        const parent = this.get(patch.parentId, v);
        if (parent.id === id || this.ancestors(parent.id).includes(id)) throw new TaskError('invalid_params', 'A task can’t sit under itself.');
        next.parentId = parent.id;
      }
    }
    if (patch.status !== undefined && patch.status !== t.status) {
      next.status = patch.status;
      if (patch.status === 'done') next.doneAt = now;
      else delete next.doneAt;
    }
    if (patch.review !== undefined) next.review = patch.review;
    this.items = this.items.map((x) => (x.id === id ? next : x));
    this.changed();
    return next;
  }

  /**
   * The computer's own note of the calendar event a task is synced to (sync.ts): no one's change, so no rights are
   * checked and the task's `updatedAt` stays. null takes the link away.
   */
  link(id: string, calendar: TaskCalendarLink | null): void {
    const t = this.items.find((x) => x.id === id);
    if (!t) return;
    const next: Task = { ...t };
    if (calendar) next.calendar = calendar;
    else delete next.calendar;
    this.items = this.items.map((x) => (x.id === id ? next : x));
    this.changed();
  }

  find(id: string): Task | undefined { return this.items.find((x) => x.id === id); }

  /** Tasks as another copy of Labib has them (none: removed there): nobody's change here, so nobody is asked and nothing is told. */
  put(changed: ReadonlyMap<string, Task | undefined>): void {
    const next = this.items.flatMap((x) => { if (!changed.has(x.id)) return [x]; const t = changed.get(x.id); return t ? [t] : []; });
    const had = new Set(this.items.map((x) => x.id));
    for (const [id, t] of changed) if (t && !had.has(id)) next.push(t);
    // the list's order is the order they were made in, on every copy
    this.items = next.sort((a, b) => a.createdAt - b.createdAt);
  }

  /** removes a task with its subtasks, and takes them out of what others wait on; answers how many went */
  remove(id: string, v: TaskViewer): number {
    const t = this.get(id, v);
    checkRemove(t, v);
    const gone = new Set([id, ...this.descendants(id)]);
    this.items = this.items.filter((x) => !gone.has(x.id)).map((x) => (x.blockedBy.some((b) => gone.has(b)) ? { ...x, blockedBy: x.blockedBy.filter((b) => !gone.has(b)) } : x));
    this.changed();
    return gone.size;
  }

  private visibleIds(ids: string[], v: TaskViewer): string[] {
    return [...new Set(ids)].map((b) => this.get(b, v).id);
  }

  private ancestors(id: string): string[] {
    const out: string[] = [];
    let cur = this.items.find((x) => x.id === id)?.parentId;
    while (cur && !out.includes(cur)) { out.push(cur); cur = this.items.find((x) => x.id === cur)?.parentId; }
    return out;
  }

  private descendants(id: string): string[] {
    const out: string[] = [];
    const walk = (p: string) => { for (const c of this.items) if (c.parentId === p && !out.includes(c.id)) { out.push(c.id); walk(c.id); } };
    walk(id);
    return out;
  }

  private changed(): void { this.o.onChange?.(this.all()); }
}

/** a time needs a day, and a length a time */
function checkWhen(due: string | undefined, time: string | undefined, duration: number | undefined): void {
  if (time && !due) throw new TaskError('invalid_params', 'A time needs a day: give `due` (YYYY-MM-DD) with `time`.');
  if (duration && !time) throw new TaskError('invalid_params', 'A length needs a start time: give `time` with it.');
}

function setOrClear<K extends 'due' | 'start' | 'team'>(t: Task, k: K, v: string | null): void {
  if (v === null || v === '') delete t[k];
  else t[k] = v;
}
