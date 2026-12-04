/**
 * Settings › Billing's plan cards in the interface's language. AppuBot draws them from chat-core `paywall.ts`
 * (`paywallView`, `FREE_CARD`, `CUSTOM_CARD`), in English only and shared with the phone and the website, so they stay
 * as they are: English is returned untouched, and in Arabic each cell is said again here, by its plan id (the blurb)
 * and by what its English row is (a row's shape is fixed in `paywall.ts`; one this file doesn't know is kept, set
 * apart, rather than guessed). Prices read `89 ر.س` with Latin digits, as everywhere else in Labib.
 */
import {
  CUSTOM_CARD, FREE_CARD, getLocale, stepperText, t, tn,
  type PaywallCell, type PaywallKind, type PaywallView, type PaywallWhere, type PlanRow,
} from '@appubot/chat-core';
import type { CloudInterval } from '@appubot/protocol';
import { planWords } from './cloudWords';
import { iso, keepDaysWords, moneyWords, peopleWords } from './words';

const isAr = (): boolean => getLocale() === 'ar';

/**
 * a price as the catalog or chat-core's `moneyText` writes it ("SAR 89", "499 SAR", "$49"): SAR as `89 ر.س`, any other
 * amount kept as written and set apart
 */
export function displayWords(display: string): string {
  if (!isAr() || !display) return display;
  const sar = /^SAR\s?([\d,]+(?:\.\d+)?)$/.exec(display) ?? /^([\d,]+(?:\.\d+)?)\s?SAR$/.exec(display);
  return sar ? moneyWords(Math.round(Number(sar[1]!.replace(/,/g, '')) * 100), 'SAR') : iso(display);
}

/** the Personal | Work switch */
export const paywallKindWords = (k: PaywallKind): string => t(`labib.pw.kind.${k}`);
/** the Monthly | Yearly switch */
export const paywallIntervalWords = (i: CloudInterval): string => t(i === 'yearly' ? 'labib.acct.yearly' : 'labib.acct.monthly');
/** the muted line over a paid card's rows */
export const paywallSpecWords = (k: PaywallKind): string => t(`labib.pw.spec.${k}`);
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

/** a card's button ("Choose Pro", "Upgrade to Max", "Start 3-day free trial", "Up to 5 members", …) */
function buttonWords(label: string, name: string): string {
  const n = iso(name);
  if (label === 'Switch to yearly') return t('labib.pw.toYearly');
  if (label === 'Switch to monthly') return t('labib.pw.toMonthly');
  if (label === 'Change seats') return t('labib.acct.changeSeats');
  if (label === 'Your plan') return t('labib.pw.yours');
  let m = /^Choose (.+)$/.exec(label);
  if (m) return t('labib.pw.choose', { name: n });
  m = /^Upgrade to (.+)$/.exec(label);
  if (m) return t('labib.pw.upgrade', { name: n });
  m = /^Downgrade to (.+)$/.exec(label);
  if (m) return t('labib.pw.downgrade', { name: n });
  m = /^Start (\d+)-day free trial$/.exec(label);
  if (m) return t('labib.pw.startTrial', { days: days(Number(m[1])) });
  m = /^Start (\d+)-day trial for (.+)$/.exec(label);
  if (m) return t('labib.pw.startTrialFor', { days: days(Number(m[1])), price: displayWords(m[2]!) });
  return upTo(label) ?? iso(label);
}

const SIZES: Record<string, string> = { generous: 'generous', higher: 'higher', 'much higher': 'muchHigher', highest: 'highest' };

/** one row of a paid card, by the English chat-core gave it */
export function rowWords(row: PlanRow): PlanRow {
  if (!isAr()) return row;
  const s = row.text;
  const fixed: Record<string, string> = {
    'Sleeps when idle, wakes in seconds': 'sleeps', 'No hour limits': 'noLimits', 'Phone and desktop apps': 'apps',
    'Shared bots, routines and apps': 'shared', 'Everyone signs in with their own email': 'ownEmail', 'Admin and member roles': 'roles',
  };
  const say = (text: string): PlanRow => ({ ...row, text });
  if (fixed[s]) return say(t(`labib.pw.row.${fixed[s]}`));
  let m = /^(\d+) GB memory · (\d+) vCPU$/.exec(s);
  if (m) return say(t('labib.pw.row.spec', { memory: iso(`${m[1]} GB`), cpu: iso(`${m[2]} vCPU`) }));
  m = /^(\d+) GB storage$/.exec(s);
  if (m) return say(t('labib.pw.row.storage', { disk: iso(`${m[1]} GB`) }));
  m = /^Launch offer: (?:(generous|higher|much higher|highest) )?Claude allowance(, shared)?$/.exec(s);
  if (m) {
    const size = m[1] ? t(`labib.pw.size.${SIZES[m[1]]}`) : '';
    return say(t(m[2] ? 'labib.pw.row.creditShared' : 'labib.pw.row.credit', { size }).replace(/\s+/g, ' ').trim());
  }
  m = /^Unlimited bots, about (.+?) working at once(, shared by the team)?$/.exec(s);
  if (m) {
    const more = /^(.+) or more$/.exec(m[1]!);
    const n = more ? t('labib.pw.orMore', { n: iso(more[1]!) }) : iso(m[1]!);
    return say(t(m[2] ? 'labib.pw.row.botsShared' : 'labib.pw.row.bots', { n }));
  }
  m = /^(.+) \+ (.+) per extra member$/.exec(s);
  if (m) return say(t('labib.pw.row.perMember', { base: displayWords(m[1]!), per: displayWords(m[2]!) }));
  const up = upTo(s);
  return say(up ?? iso(s));
}

/** the blurb a plan's id has in Arabic, else the catalog's own set apart */
function blurbWords(id: string, blurb: string): string {
  const key = `labib.pw.blurb.${id}`;
  const said = t(key);
  return said === key ? iso(blurb) : said;
}

/** a paid card as drawn, in Arabic */
function cellWords(c: PaywallCell, v: PaywallView): PaywallCell {
  // the plan as Labib's site names it (احترافي, فريق…)
  const name = planWords(c.id, c.name);
  const label = buttonWords(c.button.label, name);
  // the spoken name as chat-core builds it: a trial's button adds the plan; a Work card the team's size
  const spoken = v.trialDays && !c.off ? t('labib.pw.ariaOf', { label, name: iso(name) }) : label;
  const aria = v.kind === 'work' && !c.current && !c.off ? t('labib.pw.ariaFor', { label: spoken, members: peopleWords(v.members) }) : spoken;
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
    rows: c.rows.map(rowWords),
    button: { ...c.button, label, aria },
  };
}

/** chat-core's `paywallView` in the interface's language (English as it is) */
export function paywallViewWords(v: PaywallView): PaywallView {
  return isAr() ? { ...v, cells: v.cells.map((c) => cellWords(c, v)) } : v;
}

type Card = { name: string; price: string; per?: string; sub: string; blurb: string; rows: PlanRow[] };

/** the Free card (under the Personal plans) */
export function freeCardWords(): Card {
  if (!isAr()) return FREE_CARD;
  const rows = ['own', 'bots', 'use', 'telegram', 'routines', 'systems'];
  return {
    name: t('labib.pw.free.name'), price: moneyWords(0, 'SAR'), per: t('labib.pw.free.per'), sub: t('labib.pw.free.sub'),
    blurb: t('labib.pw.free.blurb'),
    rows: FREE_CARD.rows.map((r, i) => ({ ...r, text: rows[i] ? t(`labib.pw.free.row.${rows[i]}`) : iso(r.text) })),
  };
}

/** the Custom card (last on Work) */
export function customCardWords(): Card {
  if (!isAr()) return CUSTOM_CARD;
  const rows = ['people', 'bigger', 'setup', 'line'];
  return {
    name: t('labib.pw.custom.name'), price: t('labib.pw.custom.price'), sub: t('labib.pw.custom.sub'), blurb: t('labib.pw.custom.blurb'),
    rows: CUSTOM_CARD.rows.map((r, i) => {
      const n = /(\d+)/.exec(r.text)?.[1] ?? '';
      return { ...r, text: rows[i] ? t(`labib.pw.custom.row.${rows[i]}`, { n: iso(n) }) : iso(r.text) };
    }),
  };
}
