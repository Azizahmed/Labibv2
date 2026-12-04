/**
 * The plan cards in the window's language. chat-core's `paywallView` writes every line of a card in English (it is
 * shared with the phone and the backend's own page, and builds lines from the catalog: "8 GB memory · 4 vCPU",
 * "Start 3-day free trial"); `paywallText` says one of those lines in Arabic, by its key in ./strings.ts or by the
 * shape of a line built from numbers, names and prices. English, and a line it doesn't know, come back as they are.
 * `paywall.test.ts` runs every line the cards can show through it, so a line chat-core adds is caught there.
 */
import { getLocale, t, tn } from '@appubot/chat-core';
import { iso } from '../onboarding';
import { PAYWALL_EN } from './strings';

/** a value kept whole inside an Arabic line (only Arabic lines are built here) */
const whole = (value: string): string => iso(value, 'ar');

/** English line -> key, for the lines with nothing in them to fill */
const FIXED: ReadonlyMap<string, string> = new Map(
  Object.entries(PAYWALL_EN).filter(([k, v]) => !/\{\w+\}/.test(v) && !/_(one|other)$/.test(k)).map(([k, v]) => [v, k]),
);
/** a plan's English name (the backend's, and the Free and Custom cards') -> its key */
const PLAN_NAMES: ReadonlyMap<string, string> = new Map([
  ...Object.entries(PAYWALL_EN).filter(([k]) => k.startsWith('labib.paywall.plan.')).map(([k, v]): [string, string] => [v, k]),
  [PAYWALL_EN['labib.paywall.free']!, 'labib.paywall.free'],
  [PAYWALL_EN['labib.paywall.custom']!, 'labib.paywall.custom'],
]);

/** a plan's name: the backend's English, or its Arabic name; one we don't know stays as the backend wrote it */
function planName(name: string): string {
  const key = PLAN_NAMES.get(name);
  return key ? t(key) : whole(name);
}

/**
 * A price -> "89 ر.س", Latin digits as everywhere: the backend's `display` says "SAR 89", chat-core's `moneyText` (the
 * struck yearly price, "a month, billed yearly") "1,068 SAR".
 */
function price(text: string): string | null {
  const m = /^(?:SAR\s?([\d,]+(?:\.\d+)?)|([\d,]+(?:\.\d+)?)\s?SAR)$/.exec(text.trim());
  return m ? whole(`${m[1] ?? m[2]} ر.س`) : null;
}

/** each line built from parts: its pattern and how Arabic says it */
const SHAPES: { re: RegExp; ar: (m: RegExpExecArray) => string }[] = [
  // a number and its unit isolated together: after an Arabic word a bare "32" would run right to left, away from its "GB"
  { re: /^(\d+) GB memory · (\d+) vCPU$/, ar: (m) => t('labib.paywall.memory', { memory: whole(`${m[1]} GB`), cpu: whole(`${m[2]} vCPU`) }) },
  { re: /^(\d+) GB storage$/, ar: (m) => t('labib.paywall.storage', { disk: whole(`${m[1]} GB`) }) },
  { re: /^(Launch offer: .*Claude allowance), shared$/, ar: (m) => t('labib.paywall.creditShared', { credit: paywallText(m[1]!, 'ar') }) },
  {
    re: /^Unlimited bots, about (.+?)( or more)? working at once(, shared by the team)?$/,
    ar: (m) => t(m[3] ? 'labib.paywall.botsTeam' : 'labib.paywall.bots', { howMany: t(m[2] ? 'labib.paywall.aboutOrMore' : 'labib.paywall.about', { count: m[1]! }) }),
  },
  { re: /^Up to (\d+) members?$/, ar: (m) => tn('labib.paywall.upTo', Number(m[1])) },
  { re: /^More than (\d+) (?:people|person)$/, ar: (m) => tn('labib.paywall.custom.people', Number(m[1])) },
  { re: /^(\d+) (?:people|person)$/, ar: (m) => tn('labib.paywall.persons', Number(m[1])) },
  { re: /^(.+) \+ (.+) per extra member$/, ar: (m) => t('labib.paywall.perMember', { base: price(m[1]!) ?? whole(m[1]!), per: price(m[2]!) ?? whole(m[2]!) }) },
  { re: /^(.+) a month, billed yearly$/, ar: (m) => t('labib.paywall.billedYearly', { price: price(m[1]!) ?? whole(m[1]!) }) },
  { re: /^(\d+) days? free, then billed (monthly|yearly)$/, ar: (m) => tn(m[2] === 'yearly' ? 'labib.paywall.trialYearly' : 'labib.paywall.trialMonthly', Number(m[1])) },
  // a button's spoken name: "Start 3-day free trial of Pro for 5 members" (chat-core `paywallView`)
  { re: /^(.+) for (\d+) members?$/, ar: (m) => tn('labib.paywall.forMembers', Number(m[2]), { action: paywallText(m[1]!, 'ar') }) },
  { re: /^(.+) of (.+)$/, ar: (m) => t('labib.paywall.ofPlan', { action: paywallText(m[1]!, 'ar'), name: planName(m[2]!) }) },
  { re: /^Start (\d+)-day free trial$/, ar: (m) => tn('labib.setup.trialCta', Number(m[1])) },
  { re: /^Choose (.+)$/, ar: (m) => t('labib.paywall.choose', { name: planName(m[1]!) }) },
  { re: /^Upgrade to (.+)$/, ar: (m) => t('labib.paywall.upgrade', { name: planName(m[1]!) }) },
  { re: /^Downgrade to (.+)$/, ar: (m) => t('labib.paywall.downgrade', { name: planName(m[1]!) }) },
  { re: /^(.+) plan$/, ar: (m) => t('labib.paywall.planAria', { name: planName(m[1]!) }) },
];

/** One line of the plan cards in the window's language (see the file's comment). */
export function paywallText(text: string, lang: string = getLocale()): string {
  if (lang !== 'ar' || !text) return text;
  const key = FIXED.get(text);
  if (key) return t(key);
  const p = price(text);
  if (p) return p;
  for (const s of SHAPES) {
    const m = s.re.exec(text);
    if (m) return s.ar(m);
  }
  return text;
}
