/**
 * The rail's plan-limit rings, as numbers: per signed-in agent (each profile is its own account), up to two arcs of
 * what is left (the longer window outside, the shorter inside), toned by what is left. No React here.
 * LABIB: which rings there are depends only on who is signed in and the switches in Settings › Usage, in one fixed
 * order: a ring with no numbers right now stays, dimmed or empty, and says why (the owner, 2026-12-28 #7).
 */
import type { LimitWindow, Provider, ProviderLimits } from '@appubot/protocol';
import { providerBase } from '@appubot/protocol';
import { windowLeft, windowOut } from '@appubot/chat-core';

/** green from 30% left, amber under it, red under 10% */
export type RingTone = 'ok' | 'low' | 'out';
export const RING_LOW_LEFT = 30;
export const RING_OUT_LEFT = 10;
export const toneOf = (left: number): RingTone => (left < RING_OUT_LEFT ? 'out' : left < RING_LOW_LEFT ? 'low' : 'ok');

export interface RingArc {
  window: LimitWindow;
  /** 0..100 */
  left: number;
  tone: RingTone;
  /** 0..1: how much of the window's time is still to come (its pace mark), when its length and reset are known */
  timeLeft?: number;
}

/**
 * LABIB: why a ring's numbers are dimmed or missing: not read yet, a sign-in without plan limits, the last read failed,
 * signed out, or the numbers are old
 */
export type RingWhy = 'loading' | 'none' | 'failed' | 'signed_out' | 'old';

export interface UsageRing {
  /** the outer (longer) window first; none without numbers */
  arcs: RingArc[];
  /** set on an empty ring, and on one whose last known numbers are shown dimmed */
  why?: RingWhy;
}

/** LABIB: numbers older than this are dimmed (the computer reads them every 15 min while it is in use) */
export const RING_OLD_MS = 45 * 60_000;

/** 0..1 of a window's time still to come, when its length and reset are known */
export function timeLeftOf(w: LimitWindow, now: number): number | undefined {
  if (!w.minutes || !w.resetsAt || w.resetsAt <= now) return undefined;
  return Math.max(0, Math.min(1, (w.resetsAt - now) / (w.minutes * 60_000)));
}

/** what is left of a window, 0 once used up (or the workspace's spend limit is reached) */
export const leftOf = (w: LimitWindow, l: ProviderLimits, now: number): number => (l.spendLimitReached || windowOut(w, now) ? 0 : windowLeft(w, now));

const general = (w: LimitWindow) => w.scope.kind === 'all' || w.scope.kind === 'rest';
/**
 * The windows a ring shows: a model held on a limit its meters don't show (`held:`, used up), else the windows that
 * count all its models (else all of them).
 */
function ringPool(l: ProviderLimits, now: number): LimitWindow[] {
  const held = l.windows.filter((w) => w.id.startsWith('held:') && windowOut(w, now));
  if (held.length) return held;
  const own = l.windows.filter((w) => !w.id.startsWith('held:'));
  return own.some(general) ? own.filter(general) : own;
}

/** LABIB: OpenCode's numbers count only with an OpenCode Go subscription; anything else there has no plan limits */
const hasPlanNumbers = (l: ProviderLimits): boolean =>
  l.status !== 'unavailable' && l.status !== 'signed_out' && (providerBase(l.providerId) !== 'opencode' || l.source === 'opencode-go');

/** An account's ring: the windows of `ringPool`, the longest outside and the shortest inside, else an empty one with its reason. */
export function usageRing(l: ProviderLimits | undefined, auth?: 'logged_in' | 'logged_out' | 'unknown', now = Date.now()): UsageRing {
  const signedOut = auth === 'logged_out' || (l?.status === 'signed_out' && auth !== 'logged_in');
  const pool = l && hasPlanNumbers(l) ? ringPool(l, now) : [];
  if (!l || !pool.length) {
    // signed in again since the last answer: its numbers are on their way
    const why = signedOut ? 'signed_out' : !l || l.status === 'signed_out' ? 'loading' : l.status === 'error' ? 'failed' : 'none';
    return { arcs: [], why };
  }
  const byLength = [...pool].sort((a, b) => (b.minutes ?? Infinity) - (a.minutes ?? Infinity));
  const picked = byLength.length > 1 ? [byLength[0]!, byLength.at(-1)!] : [byLength[0]!];
  const arcs = picked.map((w) => {
    const left = leftOf(w, l, now);
    const timeLeft = timeLeftOf(w, now);
    return { window: w, left, tone: toneOf(left), ...(timeLeft !== undefined ? { timeLeft } : {}) };
  });
  const why = signedOut ? 'signed_out' : l.status === 'error' ? 'failed' : now - l.updatedAt > RING_OLD_MS ? 'old' : undefined;
  return { arcs, ...(why ? { why } : {}) };
}

/** LABIB: the agents whose plan limits the computer can read (core `services/limits.ts`): only these can have a ring, in this order */
const RING_AGENTS: readonly string[] = ['claude-code', 'codex', 'opencode', 'antigravity-acp', 'grok', 'cursor', 'kimi'];
/** an agent's place in the rail, -1 for one without a ring (an agent from the registry goes by its entry there) */
const placeOf = (p: Provider): number => Math.max(RING_AGENTS.indexOf(providerBase(p.id)), RING_AGENTS.indexOf(p.registry?.id ?? ''));
/** the agent an account belongs to, as `Settings.usageRailOff` names it */
export const ringAgentOf = (p: Pick<Provider, 'id'>): string => providerBase(p.id);

/**
 * LABIB: signed in here, or it was when its limits were last answered: a check that didn't answer, a sign-in that ran
 * out or a restart keeps the ring. `source: 'none'` is an agent that never answered.
 */
function signedInHere(p: Provider, l: ProviderLimits | undefined): boolean {
  if (p.auth?.state === 'logged_in' || (!p.auth && p.authStatus === 'authenticated')) return true;
  if (!l) return false;
  return l.source !== 'none' || (l.status === 'error' && p.auth?.state !== 'logged_out');
}

/** LABIB: the accounts that can have a ring, in `RING_AGENTS`' order, an agent's accounts together as the computer lists them */
export function ringAccounts(limits: readonly ProviderLimits[], providers: readonly Provider[]): Provider[] {
  return providers
    .filter((p) => p.enabled !== false && placeOf(p) >= 0 && signedInHere(p, limits.find((l) => l.providerId === p.id)))
    .sort((a, b) => placeOf(a) - placeOf(b));
}

export interface RingEntry {
  /** the account's id */
  key: string;
  provider: Provider;
  /** none until its first answer */
  limits?: ProviderLimits;
  ring: UsageRing;
}

/** LABIB: one ring per account of the agents not switched off (`off`: `Settings.usageRailOff`), always, in `ringAccounts`' order */
export function usageRings(limits: readonly ProviderLimits[], providers: readonly Provider[], off: readonly string[] = [], now = Date.now()): RingEntry[] {
  return ringAccounts(limits, providers).filter((p) => !off.includes(ringAgentOf(p))).map((p) => {
    const l = limits.find((x) => x.providerId === p.id);
    return { key: p.id, provider: p, ...(l ? { limits: l } : {}), ring: usageRing(l, p.auth?.state, now) };
  });
}

/** LABIB: the rings a rail with room for `slots` shows: all of them, else the first ones in order and the rest behind one "+N" */
export function fitRings(rings: readonly RingEntry[], slots: number): { shown: RingEntry[]; hidden: RingEntry[] } {
  const room = Math.max(1, slots);
  if (rings.length <= room) return { shown: [...rings], hidden: [] };
  return { shown: rings.slice(0, room - 1), hidden: rings.slice(room - 1) };
}

/** how many rings fit in `height` px: 36 px each, 6 px apart, keeping 12 px of slack (5 before it is measured) */
export function ringSlots(height: number | undefined): number {
  if (height === undefined) return 5;
  return Math.max(1, Math.floor((height - 12 + 6) / 42));
}

/**
 * A window's name from its length (within 5%): 5-hour, daily, weekly, monthly, N-hour or N min; `limit` with none.
 */
export type WindowName = { kind: '5h' | 'day' | 'week' | 'month' | 'limit' } | { kind: 'hours' | 'minutes'; count: number };
export function windowName(minutes: number | undefined): WindowName {
  if (!minutes) return { kind: 'limit' };
  const near = (x: number) => Math.abs(minutes - x) <= x * 0.05;
  if (near(300)) return { kind: '5h' };
  if (near(1440)) return { kind: 'day' };
  if (near(10_080)) return { kind: 'week' };
  if (near(43_200) || near(40_320)) return { kind: 'month' };
  if (minutes % 60 === 0) return { kind: 'hours', count: minutes / 60 };
  return { kind: 'minutes', count: minutes };
}

/** time to a reset: "14m", "2h 14m", "4d 6h" (up to the next minute); undefined once it has passed */
export function countdownParts(ms: number): { d: number; h: number; m: number } | undefined {
  if (!(ms > 0)) return undefined;
  const mins = Math.ceil(ms / 60_000);
  return { d: Math.floor(mins / 1440), h: Math.floor((mins % 1440) / 60), m: mins % 60 };
}

/** a custom agent's answer to its usage command (`Provider.usageCommand`), for its own rail button */
export interface AgentText { provider: Provider; text: string }

/** the signed-in, switched-on custom agents with a usage command that have answered it, in the agents' order */
export function agentTexts(limits: readonly ProviderLimits[], providers: readonly Provider[]): AgentText[] {
  return providers.flatMap((p) => {
    if (!p.usageCommand || p.enabled === false || p.auth?.state === 'logged_out') return [];
    const text = limits.find((l) => l.providerId === p.id)?.text?.trim();
    return text ? [{ provider: p, text }] : [];
  });
}
