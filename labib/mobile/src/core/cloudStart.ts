/**
 * The phone's first run with a Labib account: sign in (or join), choose a plan, pay, and the person's own cloud computer
 * is made and opened on this phone. What each moment shows is worked out here from what the backend says, by the web
 * version's own rules (@labib/ui `webScreen`), so a plan bought on either leads to the same place.
 *
 * Pure: core/cloudAccount.ts talks to the backend, app/start.tsx draws it.
 */
import { canWork, cloudPhase, workingClouds } from '@appubot/chat-core';
import { webScreen, type WebScreen } from '@labib/ui/planPages';
import type { CloudAccountView, CloudInterval, CloudPairResponse, CloudTeam } from '@appubot/protocol';
import type { Computer } from './computers';
import type { MessageKey } from './i18n';
import type { PairInfo } from './pairing';
import { cloudAddress } from './route';

/** the two ways in, as the first screen asks: an account with Labib in it already, or a new one */
export type StartPath = 'existing' | 'new';
export const pathOf = (v: unknown): StartPath | null => (v === 'existing' || v === 'new' ? v : null);

/** what was picked on the plan cards, kept so a payment that didn't go through finds it again */
export interface PlanPick { kind: 'personal' | 'work'; plan?: string; interval: CloudInterval; members?: number; company?: string }

/** a payment page this phone opened */
export interface Paying {
  order: string;
  openedAt: number;
  /** how its person came back, and when; absent: not back yet, or the page was simply closed */
  back?: 'success' | 'failure' | 'refunded';
  backAt?: number;
  /** the teams they were on then: a company plan makes one more */
  teams?: string[];
}

/** how long a payment nobody confirmed yet is waited for: the backend asks the payment service meanwhile (billing.ts) */
export const CONFIRM_WAIT_MS = 60 * 60_000;
/** how long after a page was opened the account is looked at again and again: it may be paid without coming back here */
const OPENED_LOOK_MS = 15 * 60_000;

/** a place this person can work: their own cloud computer, or a team's by name */
export interface StartSpot { team?: string; name?: string }

export type StartScreen =
  | { kind: 'sign-in' }
  /** more than one computer to work on: which one this phone opens */
  | { kind: 'choose'; spots: StartSpot[] }
  | Exclude<WebScreen, { kind: 'app' }>;

export interface StartFacts {
  signedIn: boolean;
  view: CloudAccountView | null;
  paying: Paying | null;
  /** the computer the person picked, when there are several (`''`: their own) */
  chosen?: string | null;
  /** the invitation was put aside to see the plans */
  notNow?: boolean;
  now: number;
}

/** The computers that can be opened now: their own only while it holds their Labib (not while that works on a computer of theirs). */
export function startSpots(view: CloudAccountView): StartSpot[] {
  const onComputer = view.account?.home?.where === 'computer';
  return workingClouds(view).filter((c) => !!c.team || !onComputer).map((c) => {
    const name = c.team ? view.teams?.find((t) => t.team.id === c.team)?.team.name : undefined;
    return { ...(c.team ? { team: c.team } : {}), ...(name ? { name } : {}) };
  });
}

const waitsForPayment = (p: Paying | null, now: number): boolean => p?.back === 'success' && now - (p.backAt ?? p.openedAt) < CONFIRM_WAIT_MS;

export function startScreen(f: StartFacts): StartScreen {
  if (!f.signedIn) return { kind: 'sign-in' };
  const v = f.view;
  if (v?.account) {
    const spots = startSpots(v);
    const picked = spots.find((s) => (s.team ?? '') === f.chosen);
    if (picked) return { kind: 'open', ...(picked.team ? { team: picked.team } : {}) };
    if (spots.length > 1) return { kind: 'choose', spots };
  }
  const s = webScreen(v, { computer: 'local' }, { paid: waitsForPayment(f.paying, f.now) ? 'confirming' : false, ...(f.notNow ? { notNow: true } : {}) });
  return s.kind === 'app' ? { kind: 'open' } : s;
}

/** How long until the account is read again by itself on this screen; null: only when the app comes to the front. */
export function lookAgainMs(screen: StartScreen, paying: Paying | null, now: number): number | null {
  if (screen.kind === 'setting-up' || screen.kind === 'confirming') return paying && now - (paying.backAt ?? paying.openedAt) < 3 * 60_000 ? 4_000 : 10_000;
  // the page is open in front of this, or was closed: a payment made there still arrives
  if ((screen.kind === 'plans' || screen.kind === 'stopped') && paying && !paying.back && now - paying.openedAt < OPENED_LOOK_MS) return 8_000;
  return null;
}

/** A payment that has done its work (the plan is there), or is too old to say anything. */
export function payingIsOver(view: CloudAccountView, p: Paying, now: number): boolean {
  if (now - (p.backAt ?? p.openedAt) > CONFIRM_WAIT_MS) return true;
  const phase = cloudPhase(view);
  if (canWork(phase) || phase === 'provisioning') return true;
  // a company plan: its computer is the team's
  return !!p.teams && !!view.teams?.some((t) => !p.teams!.includes(t.team.id));
}

/** The steps from paying to working, as the setup screen counts them: how many are done. */
export type SetupStep = 'paid' | 'computer' | 'phone';
export const SETUP_STEPS: readonly SetupStep[] = ['paid', 'computer', 'phone'];
export const stepsDone = (screen: StartScreen): number => (screen.kind === 'confirming' ? 0 : screen.kind === 'setting-up' ? 1 : screen.kind === 'open' ? 2 : 0);

/* ---------- what the browser brings back ---------- */

type Param = string | string[] | undefined;
const one = (v: Param): string => (Array.isArray(v) ? v[0] : v) ?? '';

/** `labib://cloud/signed-in?code=…&state=…` (or `?error=…`). Anyone can send such a link: it counts only for the sign-in this phone started. */
export function signedInFromParams(q: { code?: Param; state?: Param; error?: Param }): { code: string; state: string } | null {
  const code = one(q.code), state = one(q.state);
  return !one(q.error) && /^[\w-]{16,200}$/.test(code) && /^[\w-]{8,200}$/.test(state) ? { code, state } : null;
}

/** `labib://cloud/checkout-done?status=…&order=…`. It says only how the page ended: the plan is read from the account. */
export function checkoutFromParams(q: { status?: Param; order?: Param }): { status: NonNullable<Paying['back']>; order: string } | null {
  const status = one(q.status), order = one(q.order);
  return (status === 'success' || status === 'failure' || status === 'refunded') && /^ord_[\w-]{1,80}$/.test(order) ? { status, order } : null;
}

/** What is remembered once the browser came back. A link about another payment changes nothing. */
export function payingAfter(p: Paying | null, back: { status: NonNullable<Paying['back']>; order: string }, now: number): Paying | null {
  return p && p.order === back.order ? { ...p, back: back.status, backAt: now } : p;
}

/* ---------- the computer ---------- */

/** What the backend's pairing gives, as the phone pairs with it: under this phone's own id, so coming back takes its old place. */
export const pairInfoOf = (p: Pick<CloudPairResponse, 'hosts' | 'port' | 'code' | 'hostName' | 'key'>, deviceId: string): PairInfo =>
  ({ hosts: p.hosts, port: p.port, code: p.code, hostName: p.hostName, connectKey: p.key, deviceId });

/** This phone's pairing with that cloud computer, if it has one: the same public address. */
export function pairedWith(view: CloudAccountView | null, team: string | undefined, computers: readonly Computer[]): Computer | undefined {
  const c = team ? view?.teams?.find((t) => t.team.id === team)?.computer : view?.computer;
  const url = c?.computer?.publicUrl;
  if (!url) return undefined;
  try {
    const host = new URL(url).host;
    return computers.find((x) => { const a = cloudAddress(x); return !!a && new URL(a).host === host; });
  } catch { return undefined; }
}

/* ---------- words for a refusal ---------- */

/** The line for what the backend refused, by its code: its own sentence is in English and never shown. */
export function cloudErrorKey(e: unknown): MessageKey {
  const { code, reason } = (e ?? {}) as { code?: string; reason?: string };
  if (reason === 'code' || reason === 'expired') return 'start.err.code';
  switch (code) {
    case 'network': case 'timeout': return 'start.err.network';
    case 'rate_limited': return 'start.err.wait';
    case 'signups_closed': return 'start.err.soldOut';
    case 'provider_error': return 'start.err.provider';
    case 'conflict': return 'start.err.conflict';
    case 'on_hold': case 'export_only': case 'no_subscription': return 'start.err.plan';
    case 'suspended': case 'member_suspended': return 'start.err.suspended';
    case 'not_ready': case 'repair_running': return 'start.err.notReady';
    case 'unauthorized': return 'start.err.signedOut';
    case 'invite_invalid': case 'seat_limit': case 'plan_limit': return 'start.err.invite';
    case 'stale': return 'start.err.stale';
    case 'limit': return 'start.err.full';
    // the computer itself, once the account gave its pairing
    case 'unreachable': case 'connect_failed': case 'no_host': case 'pair_failed': case 'bad_code': case 'closed': case 'disconnected': return 'start.err.open';
    default: return 'start.err.generic';
  }
}

/** An address that can be written to: the backend has the last word. */
export const isEmail = (s: string): boolean => s.length <= 254 && /^[^\s@,]+@[^\s@,]+\.[^\s@,]{2,}$/.test(s);

/* ---------- a team's people ---------- */

/** the teams this person may invite people to now */
export const teamsToInvite = (view: CloudAccountView | null): CloudTeam[] =>
  (view?.teams ?? []).map((t) => t.team).filter((t) => t.canManage && !!t.plan && t.status !== 'ended');

/** a team with room that nobody was invited to yet (the desktop's own rule, webRules.ts `asksToInvite`): the invitations come up once it opens */
export const asksToInvite = (t: CloudTeam): boolean => t.canManage && t.used <= 1 && seatsOf(t) > 1;
export const seatsOf = (t: CloudTeam): number => t.seats ?? t.subscription?.seats ?? t.maxMembers;

/** why this address can't be invited, before the backend is asked; null: it can */
export function inviteProblem(t: CloudTeam, email: string): MessageKey | null {
  const e = email.trim().toLowerCase();
  if (!isEmail(e)) return 'invite.badEmail';
  if (t.people.some((p) => p.email.toLowerCase() === e)) return 'invite.already';
  return t.used >= seatsOf(t) ? 'invite.full' : null;
}

/** what the backend refused an invitation for */
export function inviteErrorKey(e: unknown): MessageKey {
  const code = (e as { code?: string } | null)?.code;
  if (code === 'seat_limit' || code === 'plan_limit') return 'invite.full';
  if (code === 'conflict') return 'invite.already';
  const key = cloudErrorKey(e);
  return key === 'start.err.generic' || key === 'start.err.invite' ? 'invite.failed' : key;
}
