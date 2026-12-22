/**
 * LABIB: every service whose own records sync (docs/SYNC-PLAN.md), what of each stays on its own computer, and what
 * becomes of this computer's at the first merge: what a person made (tasks, notes, workflows, characters) joins the cloud
 * computer's, what belongs to an agent goes with it. How each keeps them (its file) is that service's `synced`.
 */
import type { CoreCtx } from '../context';
import type { DataRecord, DataSpec, Merging } from './dataSource';

const joins = (_k: string, r: DataRecord): DataRecord => r;
/** a record of an agent's stays only with the agent */
const withAgent = (field: string) => (_k: string, r: DataRecord, m: Merging): DataRecord | undefined => (m.hasBot(String(r[field])) ? r : undefined);

interface Step { kind?: string; botId?: string; trigger?: { type?: string; cron?: string } }
const stepsOf = (board: unknown): Step[] => { const n = (board as { nodes?: unknown } | undefined)?.nodes; return Array.isArray(n) ? (n as Step[]) : []; };
/** the times a board starts by itself */
const times = (board: unknown): string => JSON.stringify(stepsOf(board).filter((n) => n.trigger?.type === 'schedule').map((n) => n.trigger));

export function dataSpecs(ctx: CoreCtx): DataSpec[] {
  const { s } = ctx;
  const { workflows, runs, versions, folders, places } = s.workflows.synced;
  return [
    {
      c: 'workflows', source: workflows, local: ['nextRunAt'],
      both: { f: 'board', keep: (k, board) => s.workflows.keepBoard(k, board) },
      // one whose agent goes can't run as it is: it is kept, switched off
      joins: (_k, r, m) => (stepsOf(r.board).some((n) => n.botId && !m.hasBot(n.botId)) ? { ...r, enabled: false } : r),
      urgent: (_k, f, v, was) => f === undefined || f === 'enabled' || (f === 'board' && times(v) !== times((was?.get('board') as { v?: unknown } | undefined)?.v)),
    },
    {
      c: 'workflowRuns', source: runs,
      // its agents' chats go, so one still going ends
      joins: (_k, r) => ({
        ...Object.fromEntries(Object.entries(r).map(([f, v]) => {
          if (!f.startsWith('step:')) return [f, v];
          const { threadId: _t, wakeAt: _w, ...step } = v as { threadId?: string; wakeAt?: number; status?: string };
          return [f, step.status === 'running' || step.status === 'waiting' ? { ...step, status: 'stopped' } : step.status === 'pending' ? { ...step, status: 'skipped' } : step];
        })),
        ...(['queued', 'running', 'waiting'].includes(String(r.status)) ? { status: 'stopped', endedAt: Date.now() } : {}),
      }),
      // taken over or stopped from another copy: the one that carries it has to hear
      urgent: (_k, f, v, was) => {
        const on = was?.get('on');
        return on !== undefined && ((f === 'on' && v !== on) || (f === 'status' && v === 'stopped' && on !== s.sync?.node));
      },
    },
    { c: 'workflowVersions', source: versions, joins },
    { c: 'workflowFolders', source: folders, joins },
    // a conversation a chat channel heard goes with the channel, and a workflow's chat with the agent it was with
    { c: 'workflowPlaces', source: places },
    { c: 'workflowChats', source: s.workflowChat.synced, local: ['working'] },
    { c: 'rooms', source: s.groups.synced, entries: true },
    { c: 'characters', source: s.characters.synced, joins },
    { c: 'dashboard', source: s.dashboard.synced, joins: (k, r, m) => (k.startsWith('card:') && r.botId && !m.hasBot(String(r.botId)) ? undefined : r) },
    ...(s.tasks?.records ? [{ c: 'tasks', source: s.tasks.records, joins }] : []),
    ...(s.tasks?.calendarChoice ? [{ c: 'taskCalendar', source: s.tasks.calendarChoice, single: 'calendar' }] : []),
    ...(s.notes?.synced ? [{ c: 'notes', source: s.notes.synced, joins, both: { f: 'body', keep: (k: string, body: unknown) => s.notes?.synced?.keepBeside(k, String(body)) } }] : []),
    ...(s.learning?.synced ? [{ c: 'learning', source: s.learning.synced, joins: (k: string, r: DataRecord, m: Merging) => (m.hasBot(k.startsWith('bot:') ? k.slice(4) : String(r.botId)) ? r : undefined) }] : []),
    ...(s.knowledge?.synced ? [{ c: 'knowledge', source: s.knowledge.synced, joins: withAgent('botId') }] : []),
  ];
}
