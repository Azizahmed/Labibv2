/**
 * LABIB: the web version (docs/HOME-DESIGN.md, "The web"): there is no Labib in a browser, so the window is there only
 * on a cloud computer. This says what a signed-in person sees instead when none can be opened. Pure; WebHome.tsx draws it.
 */
import { canWork, cloudPhase, launchComputer, workingClouds } from '@appubot/chat-core';
import { planWords } from '@labib/ui/accountPages';
import type { CloudAccountView } from '@appubot/protocol';
import type { ComputerId } from '../../lib/gateway';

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
export function webScreen(view: CloudAccountView | null, on: { computer: ComputerId; team?: string }, o: { saved?: string | null; paid?: boolean | 'confirming'; /** the person put the invitation aside to see the plans */ notNow?: boolean } = {}): WebScreen {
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
  if (o.paid) return { kind: 'confirming' };
  if (invited) return { kind: 'invited' };
  const was = o.saved?.startsWith('cloud:') ? o.saved.slice('cloud:'.length) : '';
  const leftTeam = !!was && !view.teams?.some((t) => t.team.id === was);
  return { kind: 'plans', soldOut: phase === 'sold-out', ...(home === 'computer' ? { onComputer: true } : {}), ...(leftTeam ? { leftTeam } : {}) };
}

/**
 * What the page says while the cloud computer it is on hasn't answered in this tab (`there`: it has, or its saved copy is
 * on screen, or the person asked for the window). null: the window itself, which also says a refusal (unpaired, too old).
 * A computer that was asleep is given longer (`veryLate`) than one that was running (`late`) before it is called failed.
 */
export function comingUp(o: { on: boolean; there: boolean; conn: string; asleep: boolean; late: boolean; veryLate: boolean }): 'opening' | 'waking' | 'failed' | null {
  if (!o.on || o.there || o.conn === 'unauthorized' || o.conn === 'incompatible') return null;
  if (o.veryLate || (o.late && !o.asleep)) return 'failed';
  return o.asleep ? 'waking' : 'opening';
}

/**
 * A file's type as the web version hands it to the browser. A blob: page has this site's own origin (the account pages,
 * the operators' panel), so what a browser would open as a document, agent-made as it may be, is only ever text there.
 */
export function inertType(mime: string): string {
  return /^\s*(text\/html|(text|application)\/([\w.-]+\+)?xml)\b/i.test(mime) ? 'text/plain;charset=utf-8' : mime;
}

/** where a link in a chat may point in the web version: out to another page or a heading, never a path on this site */
export const webHref = (href: string | undefined): string | undefined => (href && /^(https?:|mailto:|#)/i.test(href) ? href : undefined);

/** a team with room that nobody was invited to yet, for a person who can invite (`used` counts invitations too) */
export const asksToInvite = (t: { role: string; used: number; seats?: number | undefined; status?: string | undefined }): boolean =>
  t.role === 'admin' && t.used <= 1 && (t.seats ?? 0) > 1 && t.status !== 'ended';
