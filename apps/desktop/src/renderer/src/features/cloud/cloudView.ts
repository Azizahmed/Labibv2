/**
 * AppuBot Cloud as the desktop shows it: one phase for the account and its computer (signed out, no plan, running,
 * asleep, payment on hold…), its words and badge, the plan card's lines and the quiet awake line, in chat-core's
 * terms. Pure functions over the Mac's `CloudAccountView` (protocol cloud.ts), so Settings › Cloud, the computer
 * switcher and the chat's notice all say the same thing. Prices, plan names and shapes come from the backend's
 * catalog: nothing here names one, and nothing here is a limit (plans have none).
 */
import type { CloudAccountView, CloudCredit, CloudInterval, CloudPlanId, CloudPrice, CloudTeam, CloudTeamMember, CloudTeamView, CloudWorkCatalogPlan, SystemInfo } from '@appubot/protocol';
import {
  CLOUD_ENDED_KEEP_DAYS, priceText, workPrice,
  personalPaywall as cardsPersonal, workPaywall as cardsWork, paywallIntervals as intervalsOf,
  // LABIB: said in the interface's language, numbers and names set apart (billing-arabic)
  type PaywallCard, type PaywallKind,
  cloudPhase, hasComputer, teamAsView, type CloudPhase,
} from '@appubot/chat-core';
import type { BadgeTone } from '../../components/ui';
import { COMPUTER_NAME, exportOnlyText, onHoldText } from './names';
// LABIB: every line here in the interface's language (t('labib.acct.*')), prices, dates and counts through Labib's words
import { t, tn } from '@appubot/chat-core';
import { agoWords } from '@labib/ui/appWords';
import { computerWords, dateWords, intervalWords, iso, keepDaysWords, moneyWords, perWords, planSizeWords, planWords, priceAWord, priceWords, peopleWords } from '@labib/ui/accountPages';
import { serverLineWords } from '@labib/ui/serverWords'; // LABIB: the backend's progress and failure lines

/** The account's phase, read the same way by the Mac's core (chat-core `cloudOnly.ts`). */
export { cloudPhase, hasComputer, canWork, teamAsView, type CloudPhase } from '@appubot/chat-core';

export interface PhaseWords { label: string; tone: BadgeTone; line: string }

/**
 * The badge and one line for a phase ("Asleep" · "It wakes when a message or a routine needs it.").
 * LABIB: `back`: the person's own computer and Labib has a home (features/cloud/home.ts `useAgentsComeBack`): a plan
 * ending says the agents come back to their computer.
 */
export function phaseWords(p: CloudPhase, v?: CloudAccountView | null, now = Date.now(), back = false): PhaseWords {
  const c = v?.computer;
  const sub = v?.account?.subscription;
  // LABIB: the badge and line in the interface's language
  switch (p) {
    case 'unknown': return { label: t('labib.acct.phase.unknown'), tone: 'neutral', line: '' };
    case 'signed-out': return { label: t('labib.acct.phase.signedOut'), tone: 'neutral', line: t('labib.acct.phase.signedOut.line') };
    case 'no-plan': return { label: t('labib.acct.phase.noPlan'), tone: 'neutral', line: t('labib.acct.phase.noPlan.line') };
    case 'sold-out': return { label: t('labib.acct.phase.soldOut'), tone: 'warning', line: t('labib.acct.soldOut') };
    case 'provisioning': return { label: t('labib.acct.phase.provisioning'), tone: 'accent', line: c?.progress ? `${serverLineWords(c.progress, t('labib.acct.phase.provisioning.line'))}…` : t('labib.acct.phase.provisioning.line') }; // LABIB: the backend's progress line, in Arabic by its words
    // LABIB: a line from the backend on a computer that works (a plan's size that didn't happen, a wake that didn't work), in Arabic by its words
    case 'running': return c?.message
      ? { label: t('labib.acct.phase.running'), tone: 'warning', line: serverLineWords(c.message, t('labib.acct.phase.running.line')) }
      : { label: t('labib.acct.phase.running'), tone: 'success', line: t(c?.computer?.resizing ? 'labib.acct.phase.running.resizing' : 'labib.acct.phase.running.line') };
    case 'asleep': return c?.message
      ? { label: t('labib.acct.phase.asleep'), tone: 'warning', line: serverLineWords(c.message, t('labib.acct.phase.asleep.line')) }
      : { label: t('labib.acct.phase.asleep'), tone: 'neutral', line: t('labib.acct.phase.asleep.line') };
    case 'waking': return { label: t('labib.acct.phase.waking'), tone: 'accent', line: c?.progress ? serverLineWords(c.progress, t('labib.acct.phase.waking.line')) : t('labib.acct.phase.waking.line') }; // LABIB: being moved to another server says so
    case 'stopped': return { label: t('labib.acct.phase.stopped'), tone: 'neutral', line: t('labib.acct.phase.stopped.line') };
    case 'past-due': return {
      // LABIB: said in the interface's language, numbers and names set apart (billing-arabic)
      label: t('labib.acct.phase.pastDue'), tone: 'warning',
      line: sub?.pastDueEndsAt ? t('labib.acct.phase.pastDue.lineBy', { date: dateWords(sub.pastDueEndsAt, now) }) : t('labib.acct.phase.pastDue.line'),
    };
    case 'on-hold': return { label: t('labib.acct.phase.onHold'), tone: 'danger', line: onHoldText(c?.exportUntil ?? v?.account?.exportUntil, now, back) };
    case 'ending': return {
      // LABIB: said in the interface's language, numbers and names set apart (billing-arabic)
      label: t('labib.acct.phase.ending'), tone: 'warning',
      line: back ? endingText(sub?.periodEnd, now) : t(sub ? 'labib.acct.phase.ending.lineOn' : 'labib.acct.phase.ending.line', { ...(sub ? { date: dateWords(sub.periodEnd, now) } : {}), days: keepDaysWords(CLOUD_ENDED_KEEP_DAYS) }),
    };
    case 'export-only': {
      const until = c?.exportUntil ?? v?.account?.exportUntil;
      return { label: t('labib.acct.phase.exportOnly'), tone: 'neutral', line: exportOnlyText(c?.plan ? planWords(c.plan.id, c.plan.name) : undefined, until, now, back) }; // LABIB: the plan as the site names it
    }
    // LABIB: said in the interface's language, numbers and names set apart (billing-arabic)
    case 'suspended': return { label: t('labib.acct.phase.suspended'), tone: 'danger', line: c?.message ? serverLineWords(c.message, t('labib.acct.phase.suspended.line')) : t('labib.acct.phase.suspended.line') }; // LABIB: the backend's reason, in Arabic by its words
    case 'failed': return { label: t('labib.acct.phase.failed'), tone: 'warning', line: c?.message ? serverLineWords(c.message, t('labib.acct.phase.failed.line')) : t('labib.acct.phase.failed.line') }; // LABIB: the backend's reason, in Arabic by its words
    case 'deleted': return { label: t('labib.acct.phase.deleted'), tone: 'neutral', line: t('labib.acct.phase.deleted.line') };
  }
}

/** LABIB: a plan ending, with a home: when it ends, what happens to the agents, and until when the cloud's data is kept */
export function endingText(periodEnd: number | undefined, now = Date.now()): string {
  if (!periodEnd) return t('labib.acct.home.endingSoon', { days: keepDaysWords(CLOUD_ENDED_KEEP_DAYS) });
  return t('labib.acct.home.ending', { date: dateWords(periodEnd, now), kept: dateWords(periodEnd + CLOUD_ENDED_KEEP_DAYS * 86_400_000, now) });
}

/**
 * The sidebar's computer dropdown, the AppuBot computer's row: no state shown (Awake, Asleep… aren't the switcher's
 * business), only `warn` when it can't work for money or a review (its icon turns amber). Null: no dropdown at all
 * (signed out, no plan, being set up), the free app's top strip.
 */
export function computerMenuStatus(v: CloudAccountView | null | undefined): { warn: boolean } | null {
  if (!hasComputer(v)) return null;
  const p = cloudPhase(v);
  return { warn: p === 'on-hold' || p === 'suspended' };
}

export interface PlanCard {
  /** "Pro · Monthly" */
  title: string;
  /** LABIB: "Up to 5 agents at the same time · 20 GB storage": the plan as a person reads it, never CPU or memory */
  shape: string;
  /** LABIB: the instance's own storage when it differs from the plan's (a downgrade keeps a larger disk), else '' */
  actualShape: string;
  /** "$49 a month" ('' without a catalog price) */
  price: string;
  /** "Renews on 3 Dec" / "Ends on 3 Dec" / "The last payment didn’t go through" / "On hold until the payment goes through" */
  billing: string;
  /** "Changes to Starter · Monthly on 3 Dec" ('' without a scheduled change) */
  scheduled: string;
  /** the plan card's billing line needs the user (a failed payment) */
  attention: boolean;
}

/** The plan card's lines (null without a subscription). */
export function planCard(v: CloudAccountView | null | undefined, phase: CloudPhase, now = Date.now()): PlanCard | null {
  const sub = v?.account?.subscription;
  if (!sub) return null;
  const plan = v?.computer?.plan;
  const name = plan ? planWords(plan.id, plan.name) : planName(v, sub.plan); // LABIB: the plan as the site names it
  const shape = plan?.shape ? planSizeWords(plan.id, plan.shape.disk) : ''; // LABIB: agents at the same time and storage, in the interface's language
  const actual = v?.computer?.computer?.shape;
  const differs = !!actual && !!plan?.shape && actual.disk !== plan.shape.disk; // LABIB: only the storage is said
  const attention = phase === 'on-hold' || phase === 'past-due';
  // LABIB: in the interface's language
  const billing = phase === 'ending' ? t('labib.acct.card.endsOn', { date: dateWords(sub.periodEnd, now) })
    : phase === 'past-due' ? t('labib.acct.card.pastDue')
    : phase === 'on-hold' ? t('labib.acct.card.onHold')
    : t(sub.noCard ? 'labib.acct.card.paidUntil' : 'labib.acct.card.renewsOn', { date: dateWords(sub.periodEnd, now) });
  const sc = sub.scheduledChange;
  return {
    title: t('labib.acct.planTitle', { plan: name, interval: intervalWords(sub.interval) }), // LABIB: in the interface's language
    shape,
    actualShape: differs && actual ? planSizeWords(undefined, actual.disk) : '', // LABIB
    price: plan?.price ? priceAWord(plan.price) : '',
    billing,
    // LABIB: said in the interface's language, numbers and names set apart (billing-arabic)
    scheduled: sc ? scheduledChange(planName(v, sc.plan), sc.interval, sc.at, now) : '',
    attention,
  };
}

/** A plan's name from the catalog (the id, capitalised, when the catalog hasn't come). */
export function planName(v: CloudAccountView | null | undefined, id: CloudPlanId): string {
  // LABIB: in Arabic the plan as Labib's site names it (احترافي, فريق…), in English the catalog's name
  return planWords(id, v?.catalog?.plans.find((p) => p.id === id)?.name ?? v?.catalog?.work?.plans.find((p) => p.id === id)?.name
    ?? (v?.computer?.plan?.id === id ? v.computer.plan.name : undefined) ?? `${id.charAt(0).toUpperCase()}${id.slice(1)}`);
}

/** LABIB: "Changes to Pro · Monthly on 3 Dec" in the interface's language (chat-core `scheduledChangeText` is English) */
function scheduledChange(name: string, interval: CloudInterval, at: number, now: number): string {
  return t('labib.acct.scheduled.plan', { plan: t('labib.acct.planTitle', { plan: name, interval: intervalWords(interval) }), date: dateWords(at, now) });
}

/** The plans the picker can sell at an interval (those the catalog prices), in the catalog's order. */
export function pickerPlans(v: CloudAccountView | null | undefined, interval: CloudInterval): { id: CloudPlanId; name: string; blurb: string; shape: string; price: string }[] {
  return (v?.catalog?.plans ?? []).filter((p) => p[interval]).map((p) => ({ id: p.id, name: p.name, blurb: p.blurb, shape: planSizeWords(p.id, p.shape.disk) /* LABIB: no CPU or memory */, price: priceText(p[interval]!) }));
}

/** What `SystemInfo.cloud` turns off: a cloud computer is Linux in a data centre (plan §4.2). */
/** `background`: the bots always work on the computer's real screen there (it is theirs), so no "Work in the background" */
export interface CloudLacks { voice: boolean; power: boolean; permissions: boolean; teach: boolean; agentCursor: boolean; vaultCards: boolean; background: boolean }
export const NOTHING_LACKING: CloudLacks = { voice: false, power: false, permissions: false, teach: false, agentCursor: false, vaultCards: false, background: false };
export function cloudLacks(system: Pick<SystemInfo, 'cloud'> | null | undefined): CloudLacks {
  if (!system?.cloud) return NOTHING_LACKING;
  // LABIB: agents never use its screen (2027-01-01), so there is nothing to teach on it
  return { voice: true, power: true, permissions: true, teach: true, agentCursor: true, vaultCards: true, background: true };
}

// ---------------------------------------------------------------------------------------------------------------
// The paywall (Personal | Work, Monthly | Yearly, the website's cards): every price from the backend's catalog.

/** The paywall's cards come from chat-core (`paywall.ts`, the landing page's PlanCards); these read the Mac's view. */
export type { PaywallKind, PlanRow, PaywallCard, PlanMove } from '@appubot/chat-core';
export { BEST_VALUE, WORK_CREDIT_ROW, creditRowText, planMove, planMoveLabel } from '@appubot/chat-core';

/** The personal plans the catalog sells at an interval, as the website's cards (Pro is the popular one). */
export const personalPaywall = (v: CloudAccountView | null | undefined, interval: CloudInterval): PaywallCard[] => cardsPersonal(v?.catalog, interval);
/** The Work plans the catalog sells at an interval for a team of `members`. */
export const workPaywall = (v: CloudAccountView | null | undefined, interval: CloudInterval, members: number): PaywallCard[] => cardsWork(v?.catalog, interval, members);

/** The intervals the paywall can sell for a kind (the switch shows only those). */
export const paywallIntervals = (v: CloudAccountView | null | undefined, kind: PaywallKind): CloudInterval[] => intervalsOf(v?.catalog, kind);
/** The line under the cards (the website's words, with the catalog's per-member price). */
export function paywallNote(v: CloudAccountView | null | undefined, kind: PaywallKind): string {
  if (kind === 'personal') return `Paid plans run your bots in the cloud 24/7 on an ${COMPUTER_NAME} of your own, even when your laptop is closed.`;
  const w = v?.catalog?.work;
  const per = w?.plans.find((p) => p.perMember.monthly)?.perMember.monthly;
  return `One ${COMPUTER_NAME} your team shares. The plan’s price includes the first member, plus ${per ? `${per.display} for each extra member each month` : 'a price per extra member'}, for ${w?.members.min ?? 2} to ${w?.members.max ?? 30} members.`;
}

// ---------------------------------------------------------------------------------------------------------------
// Teams: each team's shared computer reads like the person's own, through a view of its own.

/** The person has a personal plan of their own (else the paywall shows, even when they're on a team). */
export function hasPersonalPlan(v: CloudAccountView | null | undefined): boolean {
  const p = cloudPhase(v);
  return !['unknown', 'signed-out', 'no-plan', 'sold-out'].includes(p);
}

/** The team's card lines: "Team · Monthly", "3 of 5 seats used", your role, price, renewal, a scheduled change. */
export interface TeamCard {
  name: string;
  /** "Team · Monthly" ('' before a plan) */
  plan: string;
  /** "3 of 5 seats used" */
  seats: string;
  role: string;
  /** "$109 a month" (base + (seats − 1) × per member, from the catalog) */
  price: string;
  /** LABIB: the same as "$109 / month" for the plan card's fact ('' without the catalog's price) */
  per: string;
  shape: string;
  billing: string;
  /** "Changes to Team · Monthly on 3 Dec" / "Seats go down to 3 on 3 Dec" */
  scheduled: string[];
  attention: boolean;
}

export function teamCard(v: CloudAccountView, tm: CloudTeamView, now = Date.now()): TeamCard {
  const team = tm.team; // LABIB: `t` is the strings
  const tv = teamAsView(v, tm);
  const phase = cloudPhase(tv);
  const card = planCard(tv, phase, now);
  const work = team.plan ? v.catalog?.work?.plans.find((p) => p.id === team.plan) : undefined;
  const interval = team.interval ?? team.subscription?.interval ?? 'monthly';
  const price = work && team.seats ? workPrice(work, team.seats, interval) : undefined;
  const scheduled: string[] = [];
  const sc = team.subscription?.scheduledChange;
  if (sc && (sc.plan !== team.plan || sc.interval !== interval)) scheduled.push(scheduledChange(planName(v, sc.plan), sc.interval, sc.at, now));
  const lower = team.scheduledSeats ?? sc?.seats;
  // LABIB: in the interface's language
  if (lower && team.seats && lower < team.seats) scheduled.push(t('labib.acct.scheduled.seats', { seats: lower, date: dateWords(sc?.at ?? team.subscription?.periodEnd ?? now, now) }));
  return {
    // LABIB: in the interface's language
    name: computerWords({ team: team.name }),
    plan: team.plan ? t('labib.acct.planTitle', { plan: planName(v, team.plan), interval: intervalWords(interval) }) : '',
    seats: team.seats ? tn('labib.acct.seatsUsed', team.seats, { used: team.used }) : '',
    role: t(team.role === 'admin' ? 'labib.acct.role.admin' : 'labib.acct.role.member'),
    price: price ? priceAWord(price) : card?.price ?? '',
    per: price ? perWords(price) : '',
    shape: work ? planSizeWords(work.id, work.shape.disk) : card?.shape ?? '', // LABIB
    billing: card?.billing ?? '',
    scheduled,
    attention: card?.attention ?? false,
  };
}

/** One row of the members list: who, their role, and what's going on (invited, expires…). */
// LABIB: the members panel (item 80): `suspended` (an admin suspended them), `owner` (the team's owner: never suspended)
// and `lastActive` (when a device of theirs last used the team's computer, in words; '' when never, or not told)
export interface MemberRow { id: string; email: string; role: string; line: string; invited: boolean; you: boolean; expired: boolean; suspended: boolean; owner: boolean; lastActive: string }
export function memberRows(team: CloudTeam, now = Date.now()): MemberRow[] {
  const order = (m: CloudTeamMember) => (m.status === 'active' ? (m.role === 'admin' ? 0 : 1) : 2);
  return [...team.people].sort((a, b) => order(a) - order(b) || a.email.localeCompare(b.email)).map((m) => {
    const invited = m.status === 'invited';
    const expired = invited && !!m.expiresAt && m.expiresAt < now;
    return {
      // LABIB: in the interface's language, the inviter's email set apart
      id: m.id, email: m.email, role: t(m.role === 'admin' ? 'labib.acct.role.admin' : 'labib.acct.role.member'), invited, you: !!m.you, expired,
      suspended: !invited && !!m.suspendedAt, owner: !!m.owner, lastActive: !invited && m.lastActiveAt ? agoWords(m.lastActiveAt, now) : '',
      line: invited && m.mailFailed && !expired ? t('labib.acct.member.mailFailed') : invited // LABIB: its email didn't go out
        ? (m.expiresAt ? (m.expiresAt < now ? t('labib.acct.member.expired') : t('labib.acct.member.expires', { date: dateWords(m.expiresAt, now) })) : t('labib.acct.member.invited'))
          + (m.invitedBy ? t('labib.acct.member.by', { email: iso(m.invitedBy) }) : '')
        : t('labib.acct.member.joined', { date: dateWords(m.since, now) }),
    };
  });
}

/** Whether a seat count can be asked for, and why not: never below the people on the team, never past the plan. */
export function seatCheck(team: CloudTeam, seats: number, plans: readonly CloudWorkCatalogPlan[] = []): { ok: boolean; reason: string } {
  // LABIB: in the interface's language
  if (seats < team.minMembers) return { ok: false, reason: t('labib.acct.seats.min', { min: team.minMembers }) };
  if (seats < team.used) return { ok: false, reason: t('labib.acct.seats.used', { people: peopleWords(team.used) }) };
  if (seats > team.maxMembers) {
    const next = plans.find((p) => p.maxMembers >= seats);
    const plan = plans.find((p) => p.id === team.plan);
    // LABIB: said in the interface's language, numbers and names set apart (billing-arabic)
    const max = t('labib.acct.seats.max', { plan: plan ? planWords(plan.id, plan.name) : t('labib.acct.seats.thisPlan'), max: team.maxMembers });
    return { ok: false, reason: next ? `${max} ${t('labib.acct.seats.moveUp', { plan: planWords(next.id, next.name), seats })}` : max };
  }
  return { ok: true, reason: '' };
}

/** The teams whose shared computer exists: each one's view, for the switcher and Settings. */
export function teamsWithComputer(v: CloudAccountView | null | undefined): CloudTeamView[] {
  if (!v?.signedIn) return [];
  return (v.teams ?? []).filter((t) => hasComputer(teamAsView(v, t)));
}

/**
 * One computer in the switcher besides this Mac: the person's own ("Sarthak’s Cloud Computer", once bought) and each
 * team's ("Acme Cloud Computer"; `teamName` the bare name, for its cloud's colour).
 */
export interface CloudTarget { team?: string; teamName?: string; name: string; warn: boolean }

/** The person's own computer's label: "Sarthak’s Cloud Computer" from their account's name, else "My Cloud Computer". */
export function ownComputerName(v: CloudAccountView | null | undefined): string {
  return computerWords({ person: v?.account?.name }); // LABIB: in the interface's language
}

/** Every AppuBot computer the switcher lists (none: the free app's strip, no dropdown). */
export function cloudTargets(v: CloudAccountView | null | undefined): CloudTarget[] {
  if (!v) return [];
  const out: CloudTarget[] = [];
  const own = computerMenuStatus(v);
  const teams = teamsWithComputer(v);
  if (own) out.push({ name: ownComputerName(v), ...own });
  for (const t of teams) {
    const tv = teamAsView(v, t);
    const st = computerMenuStatus(tv);
    if (st) out.push({ team: t.team.id, teamName: t.team.name, name: computerWords({ team: t.team.name }), ...st }); // LABIB: in the interface's language
  }
  return out;
}

/** What the switcher's button says for the computer on screen. */
export function targetName(v: CloudAccountView | null | undefined, team: string | undefined): string {
  if (team) {
    const t = v?.teams?.find((x) => x.team.id === team);
    return computerWords({ team: t?.team.name }); // LABIB: in the interface's language
  }
  return ownComputerName(v);
}

// ---------------------------------------------------------------------------------------------------------------
// Settings › Billing and Team as plan cards (the 2026-11-05 revamp, /tmp/appubot-billing-revamp direction A): each
// computer's plan is a card with its tile, a status badge, one action and a strip of facts with meters.

/** The status badge on a plan card ("Active", "Payment failed", "Ending"…). */
export function planStatus(p: CloudPhase, trial = false): { label: string; tone: BadgeTone } {
  // LABIB: in the interface's language
  switch (p) {
    case 'past-due': return { label: t('labib.acct.status.pastDue'), tone: 'danger' };
    case 'on-hold': return { label: t('labib.acct.status.onHold'), tone: 'danger' };
    case 'ending': return { label: t('labib.acct.status.ending'), tone: 'warning' };
    case 'export-only': return { label: t('labib.acct.status.ended'), tone: 'neutral' };
    case 'suspended': return { label: t('labib.acct.status.suspended'), tone: 'danger' };
    case 'provisioning': return { label: t('labib.acct.status.provisioning'), tone: 'accent' };
    case 'failed': return { label: t('labib.acct.status.failed'), tone: 'danger' };
    // on its free trial (`CloudSubscription.trialEndsAt`): nothing charged yet
    // LABIB: said in the interface's language, numbers and names set apart (billing-arabic)
    default: return trial ? { label: t('labib.acct.status.trial'), tone: 'accent' } : { label: t('labib.acct.status.active'), tone: 'success' };
  }
}

/** "$49 / month" from a catalog price ("$49 a month" → the card's short form). */
export function perText(p: CloudPrice): string {
  return perWords(p); // LABIB: in the interface's language, the price set apart
}

/** What a personal plan saves a year on yearly billing ("$98"), from the catalog; '' when it doesn't. */
export function yearlySaving(v: CloudAccountView | null | undefined, plan: CloudPlanId): string {
  const p = v?.catalog?.plans.find((x) => x.id === plan);
  if (!p?.monthly || !p.yearly || p.monthly.currency !== p.yearly.currency) return '';
  const save = p.monthly.amount * 12 - p.yearly.amount;
  return save > 0 ? moneyWords(save, p.monthly.currency) : ''; // LABIB: in the interface's language
}

/** A team's price as its parts: "$29 + 4 extra seats × $20" ('' without the catalog's prices). */
export function seatsBreakdown(v: CloudAccountView | null | undefined, team: Pick<CloudTeam, 'plan' | 'interval' | 'seats'>): string {
  const work = team.plan ? v?.catalog?.work?.plans.find((p) => p.id === team.plan) : undefined;
  const interval = team.interval ?? 'monthly';
  const base = work?.base[interval], per = work?.perMember[interval];
  if (!base || !per || !team.seats) return '';
  const extra = Math.max(0, team.seats - 1);
  // LABIB: in the interface's language, each price set apart so "SAR 199 + 4" keeps its order right to left
  return extra ? tn('labib.acct.seatsBreakdown', extra, { base: priceWords(base), per: priceWords(per) }) : t('labib.acct.oneSeat', { base: priceWords(base) });
}

/** The launch bonus as a plan card's fact: "$7 of $12 used", how full, and when it comes back. */
export function creditFact(c: CloudCredit, now = Date.now()): { value: string; fraction: number; sub: string } {
  const budget = Math.round(c.budgetCents / 100);
  const used = Math.min(budget, Math.floor(c.usedCents / 100));
  // LABIB: in the interface's language
  const money = (n: number) => moneyWords(n * 100, c.currency);
  if (c.ended) return { value: t('labib.acct.credit.ended'), fraction: 0, sub: t('labib.acct.credit.endedLine') };
  const value = c.exhausted || used >= budget ? t('labib.acct.credit.allUsed', { budget: money(budget) }) : t('labib.acct.credit.used', { used: money(used), budget: money(budget) });
  const date = dateWords(c.resetsAt, now);
  return { value, fraction: budget > 0 ? Math.min(1, used / budget) : 1, sub: t(c.shared ? 'labib.acct.credit.sharedResets' : 'labib.acct.credit.resets', { date }) };
}

/** Emails typed into the invite field: split on commas, spaces and new lines, lower-cased, each once; `bad` keeps the rest. */
export function inviteEmails(text: string): { emails: string[]; bad: string[] } {
  const emails: string[] = [], bad: string[] = [];
  for (const raw of text.split(/[\s,;]+/)) {
    const t = raw.trim().replace(/^<|>$/g, '').toLowerCase();
    if (!t) continue;
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t)) { if (!emails.includes(t)) emails.push(t); } else if (!bad.includes(t)) bad.push(t);
  }
  return { emails, bad };
}

/** The seats a team has free for new invites (its seats, or fewer once a lower count is scheduled, less people and open invites). */
export function seatsFree(team: Pick<CloudTeam, 'seats' | 'scheduledSeats' | 'used'>): number {
  if (!team.seats) return 0;
  return Math.max(0, Math.min(team.seats, team.scheduledSeats ?? team.seats) - team.used);
}
