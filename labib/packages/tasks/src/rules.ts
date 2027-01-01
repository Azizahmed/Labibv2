/**
 * Who sees and changes which task (BACKLOG 2026-12-01 §1, the owner's decisions 1, 2 and 6). Pure: the core builds the
 * viewer from the caller's role, team member id and bot id (host.ts `viewerOf`), never from anything a bot or a message
 * says.
 *
 * - A person on a team's computer sees their own tasks, the ones given to them or by them, and the team's shared ones.
 *   So does an admin: a colleague's private task is nobody else's (the owner, 2027-01-01). An admin changes and removes
 *   the tasks they see. On a person's own computer there is one person, who sees all of them.
 * - Any bot may add a task for the person without asking: it arrives captured (`review: 'pending'`), with Keep and
 *   Dismiss. A bot assigns a task to itself only for work the person asked for (the turn came from the person).
 * - A bot reads what its own person sees as theirs (their tasks and the shared ones), so it can answer "what do I have
 *   today?", and changes only tasks assigned to itself; it never completes, keeps or dismisses the person's task. The
 *   Office manager may also suggest a priority and a due date.
 * - Only a person removes a task, and only the assignee themselves (or an admin) completes a person's task.
 */
import type { Task, TaskPatch } from '@appubot/protocol';

export type TaskViewer =
  | {
    kind: 'person';
    /** the team member (a team's computer); absent: the computer's own person */
    member?: string;
    /** changes and removes every task they see: the computer's owner, a team's admin */
    admin: boolean;
    /** the account's own device on a team's computer: one more person there, who sees no one else's */
    account?: boolean;
  }
  | {
    kind: 'bot';
    botId: string;
    /** the Office manager (the core's own record of its id) */
    manager: boolean;
    /** the team member whose logins the bot runs on (`Bot.memberId`): whose tasks it captures */
    member?: string;
    /** the turn the bot is in came from the person (not a routine, not another bot): checked only when it is needed */
    askedByPerson?: () => boolean;
  };

export class TaskError extends Error {
  constructor(public code: 'forbidden' | 'not_found' | 'invalid_params', message: string) {
    super(message);
    this.name = 'TaskError';
  }
}

const forbidden = (why: string): TaskError => new TaskError('forbidden', why);

/** a task assigned to this bot */
export const assignedToBot = (t: Task, botId: string): boolean => t.assignee.kind === 'bot' && t.assignee.id === botId;
/** the person whose own computer this is, alone on it */
export const alone = (v: { member?: string; admin: boolean; account?: boolean }): boolean => v.admin && !v.member && !v.account;
/** a task this bot captured */
export const capturedBy = (t: Task, botId: string): boolean => t.source.kind === 'bot' && t.source.id === botId;

export function canSee(t: Task, v: TaskViewer): boolean {
  if (t.shared || t.owner === v.member) return true;
  if (v.kind === 'bot') return assignedToBot(t, v.botId) || capturedBy(t, v.botId);
  return alone(v) || (!!v.member && ((t.assignee.kind === 'person' && t.assignee.id === v.member) || (t.source.kind === 'person' && t.source.id === v.member)));
}

/** what a bot may change on a task of its own: its words, its state, its dates; never who it is for, or Keep/Dismiss */
const BOT_FIELDS: ReadonlySet<keyof TaskPatch> = new Set(['title', 'notes', 'status', 'priority', 'due', 'time', 'duration', 'start', 'blockedBy']);

/** Throws unless `v` may make this change to `t`. */
export function checkChange(t: Task, patch: TaskPatch, v: TaskViewer): void {
  if (!canSee(t, v)) throw new TaskError('not_found', `No task ${t.id}.`);
  if (v.kind === 'bot') {
    if (!assignedToBot(t, v.botId)) throw forbidden('A bot changes only tasks assigned to itself. This one is the person’s: tell them in your reply instead.');
    const other = (Object.keys(patch) as (keyof TaskPatch)[]).filter((k) => patch[k] !== undefined && !BOT_FIELDS.has(k));
    if (other.length) throw forbidden(`A bot can’t change ${other.join(', ')}: only the person can.`);
    return;
  }
  // a person's task is completed (or reopened) by that person or an admin alone
  if (patch.status !== undefined && patch.status !== t.status && t.assignee.kind === 'person' && t.assignee.id !== v.member && !v.admin) {
    throw forbidden('Only the person this task is assigned to can tick it off.');
  }
  if (patch.review !== undefined && t.review === undefined) throw new TaskError('invalid_params', 'Only a captured task is kept or dismissed.');
}

/** Throws unless `v` may remove `t`: a person only, the one whose task it is or an admin */
export function checkRemove(t: Task, v: TaskViewer): void {
  if (!canSee(t, v)) throw new TaskError('not_found', `No task ${t.id}.`);
  if (v.kind === 'bot') throw forbidden('Only the person removes a task.');
  if (!v.admin && t.owner !== v.member) throw forbidden('Only the person whose task this is, or an admin, can remove it.');
}

/** the turn's message came from the person: typed in the window or on the phone, or through a chat channel */
export const PERSON_VIAS: ReadonlySet<string> = new Set(['desktop', 'mobile', 'channel']);
