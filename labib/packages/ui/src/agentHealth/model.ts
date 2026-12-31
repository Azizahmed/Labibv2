/**
 * The health check of an agent hired from a ready agent (`Bot.template`), worked out from what any computer already
 * knows, never from code per agent: each app the template needs is connected (`apps.connections`, or a custom connector
 * named after it) and not turned off for this bot; each of the bot's routines ran when it was due and its last run did
 * not fail. Sites (`site:x.com`) are read in the person's own browser, which Labib cannot see into, so they are not checked.
 */
import type { AppConnection, Bot, Connector, Routine, Thread } from '@appubot/protocol';
import { lastDue, parseApp } from '@labib/catalogue';

/** How long past its time a routine may still be starting (a busy chat queues it) before it counts as missed. */
export const MISSED_GRACE_MS = 15 * 60_000;

export type HealthProblem =
  | { kind: 'app'; app: string }
  | { kind: 'routineFailed'; routine: Routine }
  | { kind: 'routineMissed'; routine: Routine };

export interface HealthInput {
  bot: Pick<Bot, 'id' | 'template' | 'appsOff'>;
  routines: readonly Routine[];
  threads: readonly Pick<Thread, 'id' | 'status'>[];
  /** null: not known (not read yet, or the computer could not say): apps are then not judged */
  connections: readonly AppConnection[] | null;
  connectors: readonly Pick<Connector, 'name' | 'status'>[] | null;
  now: number;
}

const norm = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/** Whether an app the template names is connected: a live account of it (its own server's, too), or a working connector named after it. */
export function appConnected(slug: string, connections: readonly AppConnection[], connectors: readonly Pick<Connector, 'name' | 'status'>[] = []): boolean {
  const live = connections.some((c) => (c.slug === slug || c.slug === `${slug}_direct`) && c.status === 'ACTIVE');
  return live || connectors.some((c) => c.status === 'connected' && norm(c.name).includes(norm(slug)));
}

/** A routine's state, from its last run and its schedule. */
export function routineState(r: Routine, threads: HealthInput['threads'], now: number): 'ok' | 'failed' | 'missed' {
  if (!r.enabled) return 'ok';
  const last = r.lastThreadId ? threads.find((t) => t.id === r.lastThreadId) : undefined;
  if (last?.status === 'error') return 'failed';
  const due = lastDue(r.schedule, now);
  if (due !== undefined) {
    // due after it was made, long enough ago, and no run since
    if (due > r.createdAt && now - due > MISSED_GRACE_MS && (r.lastRunAt ?? 0) < due) return 'missed';
    return 'ok';
  }
  // a schedule of its own shape: judged by the time it was next due, which a run moves on
  return r.nextRunAt !== undefined && now - r.nextRunAt > MISSED_GRACE_MS ? 'missed' : 'ok';
}

/** What is wrong with a hired ready agent now, apps first; nothing for an agent made from scratch without apps. */
export function agentHealth(i: HealthInput): HealthProblem[] {
  const template = i.bot.template;
  if (!template) return [];
  const out: HealthProblem[] = [];
  if (i.connections) {
    for (const app of template.apps) {
      const need = parseApp(app);
      if (!need || need.kind === 'site') continue;
      const off = (i.bot.appsOff ?? []).some((s) => s === need.slug || s === `${need.slug}_direct`);
      if (off || !appConnected(need.slug, i.connections, i.connectors ?? [])) out.push({ kind: 'app', app: need.slug });
    }
  }
  for (const r of i.routines) {
    if (r.botId !== i.bot.id) continue;
    const state = routineState(r, i.threads, i.now);
    if (state === 'failed') out.push({ kind: 'routineFailed', routine: r });
    else if (state === 'missed') out.push({ kind: 'routineMissed', routine: r });
  }
  return out;
}

/** The apps of a template that need connecting (not sites), for the offer once it is hired. */
export const appsToConnect = (apps: readonly string[]): string[] =>
  apps.flatMap((a) => { const n = parseApp(a); return n?.kind === 'app' ? [n.slug] : []; });

/** A key for a set of problems, so hiding the notice lasts until something changes. */
export const healthKey = (botId: string, problems: readonly HealthProblem[]): string =>
  `${botId}|${problems.map((p) => (p.kind === 'app' ? `a:${p.app}` : `${p.kind}:${p.routine.id}:${p.routine.lastRunAt ?? 0}`)).join(',')}`;
