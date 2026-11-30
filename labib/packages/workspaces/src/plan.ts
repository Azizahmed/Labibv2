/**
 * The plan gate (BACKLOG §2 decision 4): any workspace beyond Personal needs a paid plan. It reads the Labib account
 * the computer already has (`cloudAccount`'s view): a plan of the person's own that is still running, or a team's plan
 * they are in. When nothing about a plan can be known (signed out, offline, the backend not read yet), this computer
 * allows it, and says so (`basis: 'unknown'`): settling that case is 2C's (an open point in the report). No billing is
 * invented here.
 */

/** the account view's parts the gate reads (`CloudAccountView`) */
export interface PlanView {
  signedIn?: boolean;
  account?: { plan?: string; status?: string };
  teams?: { team: { plan?: string; status?: string } }[];
  readAt?: number;
  error?: string;
}

export type PlanGate = { allowed: true; basis: 'paid' | 'unknown' } | { allowed: false };

/** a plan that has ended, is on hold or was taken away */
const LAPSED = new Set(['on_hold', 'ended', 'suspended', 'deleted']);
const running = (p?: { plan?: string; status?: string }): boolean => !!p?.plan && !LAPSED.has(p.status ?? 'active');

export function planGate(view: PlanView | null | undefined): PlanGate {
  if (!view || !view.signedIn || !view.account || view.error || !view.readAt) return { allowed: true, basis: 'unknown' };
  if (running(view.account) || (view.teams ?? []).some((t) => running(t.team))) return { allowed: true, basis: 'paid' };
  return { allowed: false };
}
