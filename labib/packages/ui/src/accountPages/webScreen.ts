/**
 * What a signed-in person sees while no cloud computer of theirs is open on the device in their hand: the plans, a
 * computer being set up, a plan that stopped. One set of rules for the web version (desktop features/cloud/WebHome.tsx)
 * and the phone's first run (labib/mobile core/cloudStart.ts), so both lead a person the same way. Pure.
 */
import { canWork, cloudPhase, launchComputer, teamAsView, workingClouds } from '@appubot/chat-core';
import type { CloudAccountView } from '@appubot/protocol';
import { planWords } from './cloudWords';

export type WebScreen =
  /** the account isn't read yet */
  | { kind: 'wait' }
  /** it couldn't be read */
  | { kind: 'error' }
  /** the window itself, on a cloud computer */
  | { kind: 'app' }
  /** a cloud computer can work: the window goes to it by itself */
  | { kind: 'open'; team?: string }
  /** a team asked them in, and there is no computer to open yet: the invitation before anything to buy */
  | { kind: 'invited' }
  /** no plan: what a plan gives. `onComputer`: their Labib works on their computer already */
  | { kind: 'plans'; soldOut: boolean; onComputer?: boolean; /** the last computer used here was a team's they are no longer on */ leftTeam?: boolean }
  /** paid, and the computer isn't there yet */
  | { kind: 'setting-up' }
  /** back from the payment page, and the payment service hasn't confirmed the payment yet */
  | { kind: 'confirming' }
  /** the plan works and Labib is on their computer: not the empty one in the cloud */
  | { kind: 'on-computer'; name?: string }
  | { kind: 'stopped'; why: 'ended' | 'hold'; until?: number; home?: 'cloud' | 'computer'; /** it never was on a computer, and comes to the first one that signs in (sync/home.ts) */ comes?: boolean; planName?: string }
  | { kind: 'suspended' }
  | { kind: 'failed' };

/**
 * `on`: the computer the window is on. `saved`: the one used last (cloudClient's memory of it). `paid`: the browser just
 * came back from a payment that went through, or (`confirming`) from one that isn't confirmed yet.
 */
export function webScreen(view: CloudAccountView | null, on: { /** `cloud`: the window is on a cloud computer already */ computer: 'local' | 'cloud'; team?: string }, o: { saved?: string | null; paid?: boolean | 'confirming'; /** the person put the invitation aside to see the plans */ notNow?: boolean } = {}): WebScreen {
  const a = view?.account;
  if (!view || !a) return view?.error ? { kind: 'error' } : { kind: 'wait' };
  const home = a.home?.where;
  // their own cloud computer isn't their Labib while the home is a computer; a team's is the team's
  const usable = workingClouds(view).filter((c) => !!c.team || home !== 'computer');
  if (on.computer === 'cloud' && usable.some((c) => (c.team ?? '') === (on.team ?? ''))) return { kind: 'app' };
  if (usable.length) {
    const to = launchComputer(o.saved, { chosen: false, usable, ...(home ? { home } : {}) }) ?? usable[0]!;
    return { kind: 'open', ...(to.team ? { team: to.team } : {}) };
  }
  const phase = cloudPhase(view);
  const invited = !!a.invites?.length && !o.notNow && !o.paid;
  if (invited && (phase === 'export-only' || phase === 'on-hold')) return { kind: 'invited' };
  if (phase === 'export-only' || phase === 'on-hold') {
    const until = view.computer?.exportUntil ?? a.exportUntil;
    const plan = view.computer?.plan ?? view.catalog?.plans.find((p) => p.id === a.plan);
    const planName = plan ? planWords(plan.id, plan.name) : undefined; // as the plan cards name it
    return { kind: 'stopped', why: phase === 'on-hold' ? 'hold' : 'ended', ...(until ? { until } : {}), ...(home ? { home } : a.sync ? { comes: true } : {}), ...(planName ? { planName } : {}) };
  }
  if (phase === 'suspended' || phase === 'failed') return { kind: phase };
  if (phase === 'provisioning') return { kind: 'setting-up' };
  if (canWork(phase)) return home === 'computer' ? { kind: 'on-computer', ...(a.home?.name ? { name: a.home.name } : {}) } : { kind: 'setting-up' };
  if (a.subscription?.status === 'active' || o.paid === true) return { kind: 'setting-up' };
  // a company plan makes a team, and its computer is the team's: theirs is being set up, not missing
  if (view.teams?.some((t) => cloudPhase(teamAsView(view, t)) === 'provisioning')) return { kind: 'setting-up' };
  if (o.paid) return { kind: 'confirming' };
  if (invited) return { kind: 'invited' };
  const was = o.saved?.startsWith('cloud:') ? o.saved.slice('cloud:'.length) : '';
  const leftTeam = !!was && !view.teams?.some((t) => t.team.id === was);
  return { kind: 'plans', soldOut: phase === 'sold-out', ...(home === 'computer' ? { onComputer: true } : {}), ...(leftTeam ? { leftTeam } : {}) };
}
