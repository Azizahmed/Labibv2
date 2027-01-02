/**
 * Settings › Billing's plan cards in the interface's language. AppuBot draws them from chat-core `paywall.ts`
 * (`paywallView`, `FREE_CARD`, `CUSTOM_CARD`), in English only and shared with the phone and the website, so they stay
 * as they are. Their prices, buttons and badges are kept in English and said again here in Arabic (a line this file
 * doesn't know is kept, set apart, rather than guessed); prices read `89 ر.س` with Latin digits, as everywhere else in
 * Labib.
 *
 * What a plan GIVES is Labib's own in both languages (the owner's wording, the site's too: labib/site/lib/strings.ts
 * `plan.*`): how many agents work at the same time (@labib/brand `PLAN_AGENTS_AT_ONCE`), the hours of voice a month
 * (`PLAN_VOICE_HOURS`), its photos (`PLAN_PHOTOS`), each plan as "Everything in
 * <the one before>, plus", storage, and never the machine's CPU or memory. So a card's blurb and rows are built here by
 * its plan id (`planRows`), and chat-core's own rows ("8 GB memory · 4 vCPU", "Unlimited bots", "No hour limits", the
 * launch offer) are read only for the numbers the catalog gave them: storage, members, the price per member.
 */
import {
  CUSTOM_CARD, getLocale, paywallView, stepperText, t, tn, trialDaysOf,
  type PaywallCell, type PaywallKind, type PaywallView, type PaywallWhere, type PlanRow,
} from '@appubot/chat-core';
import type { CloudCatalog, CloudInterval, CloudPrice, CloudSubscription } from '@appubot/protocol';
import { PLAN_AGENTS_AT_ONCE, PLAN_PHOTOS, PLAN_VOICE_HOURS } from '@labib/brand';
import { planWords } from './cloudWords';
import { dateWords, iso, keepDaysWords, moneyWords, peopleWords, perWords, priceWords } from './words';

const isAr = (): boolean => getLocale() === 'ar';

/**
 * a price as the catalog or chat-core's `moneyText` writes it ("SAR 89", "499 SAR", "$49"): SAR as `89 ر.س`, and in
 * English the one way the catalog writes it ("SAR 499"); any other amount kept as written and set apart
 */
export function displayWords(display: string): string {
  if (!display) return display;
  if (!isAr()) return display.replace(/^([\d,]+(?:\.\d+)?)\s?SAR$/, 'SAR $1');
  const sar = /^SAR\s?([\d,]+(?:\.\d+)?)$/.exec(display) ?? /^([\d,]+(?:\.\d+)?)\s?SAR$/.exec(display);
  return sar ? moneyWords(Math.round(Number(sar[1]!.replace(/,/g, '')) * 100), 'SAR') : iso(display);
}

/** the Individuals | Businesses switch, the same two words on every screen of Labib and its site (the owner, 2027-01-02) */
export const paywallKindWords = (k: PaywallKind): string => t(`labib.pw.kind.${k}`);
/** the line under the switch: who the plans below are for, changing with it */
export const paywallKindLine = (k: PaywallKind): string => t(`labib.pw.kind.${k}Line`);
/** how a team starts, step by step, said before the business plans' prices */
export const teamStartSteps = (): string[] => [1, 2, 3].map((n) => t(`labib.pw.how.${n}`));
/** the Monthly | Yearly switch */
export const paywallIntervalWords = (i: CloudInterval): string => t(i === 'yearly' ? 'labib.acct.yearly' : 'labib.acct.monthly');
/** the plan each paid plan builds on ("Everything in Starter, plus"); the first Work plan builds on none */
const BEFORE: Record<string, string> = { starter: 'free', pro: 'starter', max: 'pro', ultra: 'max', business: 'team', scale: 'business' };
/**
 * the muted line over a paid card's rows: "Everything in Starter, plus" for a plan that builds on another, else whose
 * computer it is
 */
export function paywallSpecWords(k: PaywallKind, id?: string): string {
  const before = id ? BEFORE[id] : undefined;
  if (!before) return t(`labib.pw.spec.${k}`);
  return t('labib.pw.everything', { plan: t(`labib.plan.${before}`) });
}
/** "Up to 5 agents at the same time" («حتى 5 وكلاء في الوقت نفسه», the count agreeing: وكيلين، 11 وكيلا) */
export const agentsAtOnceWords = (n: number): string => tn('labib.plan.agents', n);
/** the most agents a plan's computer works at the same time (undefined for a plan Labib doesn't name) */
export const planAgentsAtOnce = (id: string | undefined): number | undefined => (id ? (PLAN_AGENTS_AT_ONCE as Record<string, number>)[id] : undefined);
/** the most any plan works at the same time (a plan with this many has no larger one) */
export { MOST_AGENTS_AT_ONCE } from '@labib/brand';
/** "5 hours of voice a month" («5 ساعات من المحادثة الصوتية شهريا», the count agreeing: ساعتان، 20 ساعة) */
export const voiceHoursWords = (n: number): string => tn('labib.plan.voice', n);
/** the hours of spoken replies a plan includes each month (undefined for a plan Labib doesn't name) */
export const planVoiceHours = (id: string | undefined): number | undefined => (id ? (PLAN_VOICE_HOURS as Record<string, number>)[id] : undefined);
/** "100 photos a month" («100 صورة شهريا», the count agreeing) */
export const photosWords = (n: number): string => tn('labib.plan.photos', n);
/** the photos a plan includes each month (undefined for a plan Labib doesn't name) */
export const planPhotos = (id: string | undefined): number | undefined => (id ? (PLAN_PHOTOS as Record<string, number>)[id] : undefined);
/** a plan's size as a person reads it: "Up to 5 agents at the same time · 20 GB storage" (no CPU, no memory) */
export function planSizeWords(id: string | undefined, disk: number | undefined): string {
  const n = planAgentsAtOnce(id);
  return [n ? agentsAtOnceWords(n) : '', disk ? t('labib.pw.row.storage', { disk: iso(`${disk} GB`) }) : ''].filter(Boolean).join(' · ');
}
/** where a card's bots run (the icon's label) */
export const paywallWhereWords = (w: PaywallWhere): string => t(`labib.pw.where.${w}`);
/** the stepper's "1 person" / "5 people" */
export const paywallPeopleWords = (n: number): string => (isAr() ? peopleWords(n) : stepperText(n));

const days = (n: number): string => (isAr() ? iso(keepDaysWords(n)) : `${n} day${n === 1 ? '' : 's'}`);
const interval = (i: string): string => t(i === 'yearly' ? 'labib.pw.yearly' : 'labib.pw.monthly');

/** a card's line under the price ("Billed monthly", "SAR 40.83 a month, billed yearly", "3 days free, then billed monthly") */
function subWords(sub: string): string {
  if (sub === 'Billed monthly') return t('labib.pw.billedMonthly');
  let m = /^(.+) a month, billed yearly$/.exec(sub);
  if (m) return t('labib.pw.billedYearly', { price: displayWords(m[1]!) });
  m = /^(\d+) days? free, then billed (monthly|yearly)$/.exec(sub);
  if (m) return t('labib.pw.trialThen', { days: days(Number(m[1])), interval: interval(m[2]!) });
  m = /^(\d+) days? for (.+), then billed (monthly|yearly)$/.exec(sub);
  if (m) return t('labib.pw.trialForThen', { days: days(Number(m[1])), price: displayWords(m[2]!), interval: interval(m[3]!) });
  return iso(sub);
}

/** a badge ("Most popular", "Best value", "Current plan", "Free trial", "Trial") */
function badgeWords(text: string): string {
  const key = { 'Most popular': 'popular', 'Best value': 'best', 'Current plan': 'current', 'Free trial': 'trialBadge', Trial: 'trialPaid' }[text];
  return key ? t(`labib.pw.${key}`) : iso(text);
}

const upTo = (s: string): string | null => {
  const m = /^Up to (\d+) members?$/.exec(s);
  return m ? tn('labib.pw.upTo', Number(m[1])) : null;
};

/** chat-core's button on a card that starts with the free trial ("Start 3-day free trial", "Start 3-day trial for SAR 1") */
const TRIAL_BUTTON = /^Start \d+-day (free )?trial/;
/** chat-core's button on a first plan that is paid for at once ("Choose Pro"): Labib's says Subscribe, and goes to payment */
const FIRST_BUTTON = /^Choose .+$/;

/** a card's button ("Subscribe", "Upgrade to Max", "Start 3-day free trial", "Up to 5 members", …) */
function buttonWords(label: string, name: string): string {
  const n = iso(name);
  if (label === 'Switch to yearly') return t('labib.pw.toYearly');
  if (label === 'Switch to monthly') return t('labib.pw.toMonthly');
  if (label === 'Change seats') return t('labib.acct.changeSeats');
  if (label === 'Your plan') return t('labib.pw.yours');
  if (FIRST_BUTTON.test(label)) return t('labib.pw.subscribe');
  let m = /^Upgrade to (.+)$/.exec(label);
  if (m) return t('labib.pw.upgrade', { name: n });
  m = /^Downgrade to (.+)$/.exec(label);
  if (m) return t('labib.pw.downgrade', { name: n });
  m = /^Start (\d+)-day free trial$/.exec(label);
  if (m) return t('labib.pw.startTrial', { days: days(Number(m[1])) });
  m = /^Start (\d+)-day trial for (.+)$/.exec(label);
  if (m) return t('labib.pw.startTrialFor', { days: days(Number(m[1])), price: displayWords(m[2]!) });
  return upTo(label) ?? iso(label);
}

const STORAGE = /^(\d+) GB storage$/;
const PER_MEMBER = /^(.+) \+ (.+) per extra member$/;

/**
 * a paid card's rows, by its plan: what it adds to the plan before it. The storage, the members and the price per member
 * are the catalog's, read from the rows chat-core wrote them into; everything else chat-core says about the machine
 * (memory, vCPU, sleeping, hours, the launch offer, "unlimited") is left out.
 */
export function planRows(id: string, rows: readonly PlanRow[]): PlanRow[] {
  const find = (re: RegExp): RegExpExecArray | null => { for (const r of rows) { const m = re.exec(r.text); if (m) return m; } return null; };
  const out: PlanRow[] = [];
  const add = (icon: PlanRow['icon'], text: string | null | undefined): void => { if (text) out.push({ icon, text }); };
  const agents = planAgentsAtOnce(id);
  const voice = planVoiceHours(id);
  const disk = find(STORAGE);
  const storage = disk ? t('labib.pw.row.storage', { disk: iso(`${disk[1]} GB`) }) : null;
  const members = rows.map((r) => upTo(r.text)).find(Boolean);
  const per = find(PER_MEMBER);
  if (id === 'starter') add('cloud', t('labib.pw.row.cloud'));
  if (members) add('users', members);
  if (agents) add('bolt', agentsAtOnceWords(agents));
  if (voice) add('check', voiceHoursWords(voice));
  const photos = planPhotos(id);
  if (photos) add('check', photosWords(photos));
  if (id === 'starter') { add('send', t('labib.pw.row.channels')); add('phone', t('labib.pw.row.phone')); add('sparkle', t('labib.pw.row.share')); }
  if (id === 'pro') add('grid', t('labib.pw.row.busy'));
  if (id === 'max') add('grid', t('labib.pw.row.heavy'));
  add('storage', storage);
  if (per) add('tag', t('labib.pw.row.perMember', { base: displayWords(per[1]!), per: displayWords(per[2]!) }));
  if (id === 'team') { add('grid', t('labib.pw.row.shared')); add('key', t('labib.pw.row.ownEmail')); add('shield', t('labib.pw.row.roles')); }
  return out;
}

/** the blurb Labib writes for a plan's id, else the catalog's own (set apart in Arabic) */
function blurbWords(id: string, blurb: string): string {
  const key = `labib.pw.blurb.${id}`;
  const said = t(key);
  return said === key ? iso(blurb) : said;
}

/**
 * A card's button and its spoken name. The trial's button and Subscribe say the same on every card they are on, so
 * their spoken names add the plan ("Subscribe to Pro"); a Work card's adds the team's size.
 */
function buttonOf(c: PaywallCell, v: PaywallView, name: string): { label: string; aria: string } {
  const label = buttonWords(c.button.label, name);
  const spoken = c.off ? label
    : TRIAL_BUTTON.test(c.button.label) ? t('labib.pw.ariaOf', { label, name: iso(name) })
      : FIRST_BUTTON.test(c.button.label) ? t('labib.pw.subscribeTo', { name: iso(name) }) : label;
  return { label, aria: v.kind === 'work' && !c.current && !c.off ? t('labib.pw.ariaFor', { label: spoken, members: paywallPeopleWords(v.members) }) : spoken };
}

/** a paid card in English: chat-core's own, with what the plan gives as Labib words it, and Subscribe on a first plan paid at once */
const cellPlan = (c: PaywallCell, v: PaywallView): PaywallCell => ({
  ...c, blurb: blurbWords(c.id, c.blurb), rows: planRows(c.id, c.rows),
  // a team's price is a sum chat-core writes itself ("499 SAR"): written as every other price
  price: displayWords(c.price), struck: displayWords(c.struck), sub: c.sub.replace(/([\d,]+(?:\.\d+)?)\s?SAR\b/g, 'SAR $1'),
  ...(FIRST_BUTTON.test(c.button.label) && !c.off ? { button: { ...c.button, ...buttonOf(c, v, c.name) } } : {}),
});

/** a paid card as drawn, in Arabic */
function cellWords(c: PaywallCell, v: PaywallView): PaywallCell {
  // the plan as Labib's site names it (احترافي, فريق…)
  const name = planWords(c.id, c.name);
  const { label, aria } = buttonOf(c, v, name);
  return {
    ...c,
    name,
    blurb: blurbWords(c.id, c.blurb),
    price: displayWords(c.price),
    per: c.per === '/ year' ? t('labib.pw.perYear') : c.per === '/ month' ? t('labib.pw.perMonth') : c.per,
    struck: displayWords(c.struck),
    sub: subWords(c.sub),
    ...(c.badge ? { badge: { ...c.badge, text: badgeWords(c.badge.text) } } : {}),
    ...(c.offText ? { offText: buttonWords(c.offText, name) } : {}),
    rows: planRows(c.id, c.rows),
    button: { ...c.button, label, aria },
  };
}

/** chat-core's `paywallView` in the interface's language, each card saying what its plan gives in Labib's words */
export function paywallViewWords(v: PaywallView): PaywallView {
  return { ...v, cells: v.cells.map((c) => (isAr() ? cellWords(c, v) : cellPlan(c, v))) };
}

/**
 * The plans the free trial exists for, as the catalog says (`trialPlans`: Starter alone, the owner's decision of
 * 2026-12-10); null from a backend from before it (every plan). What is shown only: the backend decides at checkout.
 */
export const trialPlansOf = (catalog: Pick<CloudCatalog, 'trialPlans'> | null | undefined): readonly string[] | null => catalog?.trialPlans ?? null;
/** the days of free trial this viewer's first plan would start with on `plan` (0: that plan is paid for at checkout) */
export function trialDaysFor(catalog: Pick<CloudCatalog, 'trialDays' | 'trialPlans'> | null | undefined, account: { trialDays?: number | undefined } | null | undefined, plan: string): number {
  const plans = trialPlansOf(catalog);
  return plans && !plans.includes(plan) ? 0 : trialDaysOf(catalog, account);
}

// ---------------------------------------------------------------------------------------------------------------
// The pre-launch offer (the owner's decisions, 2026-12-10): Starter at a lower monthly price for a newcomer's first
// billing months. The backend sets it and charges it (labib/server `STARTER_OFFER*`); the catalog carries it on the plan
// (`offer`), and with none everything here reads the plan's own price. A person always reads the later price too.

/** an offer as a plan card says it */
export interface PlanOfferWords {
  /** the label: "Pre-launch offer" */
  badge: string;
  /** "50% off" (whole percents, rounded down, so it never says more than is so) */
  off: string;
  /** the offer's price and the plan's own struck through beside it, as the card writes prices */
  price: string; struck: string;
  /** the unit beside the price when the offer is for one month only ("first month"): it is not a monthly price */
  per?: string;
  /** the price in a sentence, for how long, and what comes after: "SAR 44 for your first month, then SAR 89 a month" */
  line: string;
  /** "Offer ends 31 Jan", when the offer has a last day */
  until?: string;
}

/**
 * The offer a first plan on `plan` at `interval` would start with, in the interface's language; null when the catalog
 * lists none for it (or lists one that isn't lower than the plan's price, which is not said to be an offer).
 */
export function planOfferWords(catalog: Pick<CloudCatalog, 'plans'> | null | undefined, plan: string, interval: CloudInterval, now = Date.now()): PlanOfferWords | null {
  if (interval !== 'monthly') return null;
  const p = catalog?.plans.find((x) => x.id === plan);
  const offer = p?.offer, regular = p?.monthly;
  if (!offer || !regular || offer.monthly.currency !== regular.currency || offer.monthly.amount >= regular.amount) return null;
  if (offer.endsAt !== undefined && offer.endsAt < now) return null;
  const vars = { price: priceWords(offer.monthly), regular: priceWords(regular) };
  return {
    badge: t('labib.pw.offer.badge'),
    off: t('labib.pw.offer.off', { percent: iso(`${Math.floor((1 - offer.monthly.amount / regular.amount) * 100)}%`) }),
    price: priceWords(offer.monthly), struck: priceWords(regular),
    ...(offer.months === 1 ? { per: t('labib.pw.offer.perFirst') } : {}),
    line: offer.months ? tn('labib.pw.offer.first', offer.months, vars) : t('labib.pw.offer.kept', vars),
    ...(offer.endsAt !== undefined ? { until: t('labib.pw.offer.until', { date: iso(dateWords(offer.endsAt, now)) }) } : {}),
  };
}

/** a plan held at an offer's price, as Settings › Billing says it under the price: the plan's own price, and how long the offer's lasts */
export function subscriptionOfferWords(offer: CloudSubscription['offer']): { struck: string; line: string } | null {
  if (!offer) return null;
  const regular = priceWords(offer.regular);
  return {
    struck: perWords(offer.regular as CloudPrice),
    line: offer.monthsLeft === undefined ? t('labib.acct.offer.kept') : tn('labib.acct.offer.left', offer.monthsLeft, { regular }),
  };
}

/** a plan card as Labib draws it: chat-core's cell, and the offer its plan starts with */
export type LabibPaywallCell = PaywallCell & { offer?: PlanOfferWords };
export type LabibPaywallView = Omit<PaywallView, 'cells'> & { cells: LabibPaywallCell[] };

/**
 * The plan cards as Labib shows them: chat-core's `paywallView`, with the trial's button and line only on the plans
 * that have a trial (the rest say Subscribe and their price's own line), in the interface's language; and on a first
 * plan the catalog lists an offer for, the offer's price with the plan's own struck through beside it.
 */
export function labibPaywallView(catalog: CloudCatalog | null | undefined, o: Parameters<typeof paywallView>[1]): LabibPaywallView {
  const v = paywallViewWords(trialByPlan(catalog, o));
  // someone changing a plan is not joining: the offer is a newcomer's
  if (o.current) return v;
  if (v.kind === 'work') return newTeamView(v);
  return {
    ...v,
    cells: v.cells.map((c): LabibPaywallCell => {
      const offer = c.off ? null : planOfferWords(catalog, c.id, v.interval);
      return offer ? { ...c, price: offer.price, ...(offer.per ? { per: offer.per } : {}), struck: offer.struck, badge: { text: offer.badge, tone: 'accent' }, offer } : c;
    }),
  };
}

/**
 * A team that is about to start: the plan marked is the smallest one that takes everybody (chat-core marks the largest
 * "Best value", which costs a team of five the most), the line under a price says how many people it is for, and the
 * button says what it does.
 */
function newTeamView(v: PaywallView): PaywallView {
  const fits = v.cells.find((c) => !c.off)?.id;
  return {
    ...v,
    cells: v.cells.map((c): PaywallCell => {
      const { badge: _badge, ...card } = c;
      const on = c.id === fits;
      return {
        ...card, highlight: on, ...(on ? { badge: { text: t('labib.pw.fits'), tone: 'accent' as const } } : {}),
        ...(c.off ? {} : { sub: t('labib.pw.forTeam', { people: paywallPeopleWords(v.members), sub: c.sub }) }),
        button: {
          ...c.button, primary: on && !c.button.disabled,
          ...(c.off ? {} : { label: t('labib.pw.startTeam'), aria: t('labib.pw.ariaFor', { label: t('labib.pw.startTeamOn', { name: isAr() ? iso(c.name) : c.name }), members: paywallPeopleWords(v.members) }) }),
        },
      };
    }),
  };
}

/** chat-core's view, the trial only on the plans that have one */
function trialByPlan(catalog: CloudCatalog | null | undefined, o: Parameters<typeof paywallView>[1]): PaywallView {
  const offered = paywallView(catalog, o);
  if (!offered.trialDays) return offered;
  const plans = trialPlansOf(catalog);
  // the same cards with no trial: what a plan outside `trialPlans` shows
  const paid = paywallView(catalog, { ...o, trialDays: 0 }).cells;
  const cells = offered.cells.map((c, i) => (!plans || plans.includes(c.id) ? c : paid[i] ?? c));
  const any = cells.some((c) => TRIAL_BUTTON.test(c.button.label));
  const { trialPrice: _price, ...rest } = offered;
  return any ? { ...offered, cells } : { ...rest, cells, trialDays: 0 };
}

type Card = { name: string; price: string; per?: string; sub: string; blurb: string; rows: PlanRow[] };

/** the Free card (under the Personal plans): Labib's own lines in both languages */
export function freeCardWords(): Card {
  return {
    name: t('labib.pw.free.name'), price: moneyWords(0, 'SAR'), per: t('labib.pw.free.per'), sub: t('labib.pw.free.sub'),
    blurb: t('labib.pw.free.blurb'),
    rows: [
      { icon: 'laptop', text: t('labib.pw.free.row.own') },
      ...['bots', 'channels', 'ai', 'voice', 'photos'].map((k) => ({ icon: 'check' as const, text: t(`labib.pw.free.row.${k}`) })),
    ],
  };
}

/** where a team bigger than the largest plan writes */
const SUPPORT_EMAIL = 'support@labib.bot';

/** the Custom card (last on Work): a team past the largest plan writes to us */
export function customCardWords(): Card {
  const n = /(\d+)/.exec(CUSTOM_CARD.rows[0]?.text ?? '')?.[1] ?? '';
  return {
    name: t('labib.pw.custom.name'), price: t('labib.pw.custom.price'), sub: t('labib.pw.custom.sub'),
    blurb: t('labib.pw.custom.blurb', { n: iso(n), email: iso(SUPPORT_EMAIL) }),
    rows: [
      { icon: 'users', text: t('labib.pw.custom.row.people', { n: iso(n) }) },
      { icon: 'bolt', text: t('labib.pw.custom.row.bigger') },
      { icon: 'sparkle', text: t('labib.pw.custom.row.setup') },
    ],
  };
}
