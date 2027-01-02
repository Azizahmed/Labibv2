/**
 * The plan cards in Arabic (setup's Plans step, Settings › Billing). chat-core's `paywallView` writes every line in
 * English; accountPages' `paywallViewWords`, `freeCardWords` and `customCardWords` say them in Arabic. This draws every
 * card the app can show from a catalog shaped like the backend's (SAR, its plan names) and fails on any line still in
 * English, so a line chat-core adds is caught.
 */
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { TRANSLATIONS, addTranslations, paywallView, setLocale } from '@appubot/chat-core';
import type { CloudCatalog, CloudShape } from '@appubot/protocol';
import { installTranslations } from '../src/i18n';
import {
  customCardWords, freeCardWords, labibPaywallView, planOfferWords, subscriptionOfferWords, paywallIntervalWords, paywallKindWords, paywallPeopleWords, paywallSpecWords, paywallViewWords, paywallWhereWords,
  trialDaysFor,
} from '../src/accountPages';

// setLocale loads the language's table and settles a moment later (as test/i18n.test.ts waits for it)
beforeAll(async () => { installTranslations(); addTranslations(TRANSLATIONS); setLocale('ar'); await new Promise((r) => setTimeout(r, 50)); });

const sar = (halalas: number, interval: 'month' | 'year') => ({ amount: halalas, currency: 'SAR', display: `SAR ${halalas / 100}`, interval, taxInclusive: true });
const shape = (cpu: number, memory: number, disk: number): CloudShape => ({ cpu, memory, disk });
const personal = (id: 'starter' | 'pro' | 'max' | 'ultra', name: string, s: CloudShape, monthly: number) =>
  ({ id, name, blurb: `${name} blurb in English`, shape: s, monthly: sar(monthly, 'month'), yearly: sar(monthly * 10, 'year') });
const work = (id: 'team' | 'business' | 'scale', name: string, s: CloudShape, monthly: number, maxMembers: number) => ({
  id, name, blurb: `${name} blurb in English`, shape: s, minMembers: 2, maxMembers,
  base: { monthly: sar(monthly, 'month'), yearly: sar(monthly * 10, 'year') },
  perMember: { monthly: sar(4_900, 'month'), yearly: sar(49_000, 'year') },
});
/** labib/server/src/plans.ts `catalog()`, as it sells today */
const CATALOG: CloudCatalog = {
  plans: [personal('starter', 'Starter', shape(2, 4, 12), 8_900), personal('pro', 'Pro', shape(4, 8, 20), 19_900), personal('max', 'Max', shape(4, 16, 40), 29_900), personal('ultra', 'Ultra', shape(4, 32, 80), 40_900)],
  work: {
    plans: [work('team', 'Team', shape(4, 8, 20), 19_900, 5), work('business', 'Business', shape(4, 16, 40), 29_900, 15), work('scale', 'Scale', shape(4, 32, 80), 40_900, 30)],
    members: { min: 2, max: 30, default: 5 },
  },
  asOf: 0,
};

/** the same while a first plan starts with 3 free days, on Starter alone (the backend's `TRIAL_PLANS`) */
const TRIAL_CATALOG: CloudCatalog = { ...CATALOG, trialDays: 3, trialPlans: ['starter'] };

/** the same while the pre-launch offer is on: Starter at SAR 44 a month for a newcomer's first billing month (the backend's STARTER_OFFER*) */
const offerCatalog = (offer: { months?: number; endsAt?: number; amount?: number } = { months: 1 }): CloudCatalog => ({
  ...TRIAL_CATALOG,
  plans: TRIAL_CATALOG.plans.map((p) => (p.id === 'starter' ? { ...p, offer: { monthly: sar(offer.amount ?? 4_400, 'month'), ...(offer.months ? { months: offer.months } : {}), ...(offer.endsAt ? { endsAt: offer.endsAt } : {}) } } : p)),
});

/** what may stay in Latin letters in an Arabic line: product names, units, digits (plan names read as the site says them) */
const LATIN_OK = /\b(GB|Telegram|Slack|Discord|WhatsApp|Microsoft Teams|support@labib\.bot)\b/g;
const english = (line: string): boolean => /[A-Za-z]/.test(line.replace(LATIN_OK, ''));

/** every line the cards show or speak in Arabic, for each way they are drawn */
function everyArabicLine(): string[] {
  const lines = new Set<string>();
  const views = [];
  for (const kind of ['personal', 'work'] as const) {
    for (const interval of ['monthly', 'yearly'] as const) {
      for (const trialDays of [0, 1, 3, 7]) {
        for (const members of [2, 5, 8, 30]) views.push(paywallView(CATALOG, { mode: 'buy', kind, interval, members, trialDays }));
      }
      views.push(paywallView(CATALOG, { mode: 'buy', kind, interval, members: 3, soldOut: true }));
    }
    for (const plan of ['starter', 'pro', 'ultra'] as const) {
      for (const interval of ['monthly', 'yearly'] as const) views.push(paywallView(CATALOG, { mode: 'personal', kind, interval, members: 2, current: { plan, interval: 'monthly' } }));
    }
  }
  for (const plan of ['team', 'business'] as const) {
    for (const members of [2, 6, 12]) views.push(paywallView(CATALOG, { mode: 'team', kind: 'work', interval: 'monthly', members, current: { plan, interval: 'monthly', seats: 4 } }));
  }
  const drawn = views.map((raw) => paywallViewWords(raw));
  // and as the app draws them: the trial on Starter alone, Subscribe on the rest
  for (const kind of ['personal', 'work'] as const) {
    for (const interval of ['monthly', 'yearly'] as const) drawn.push(labibPaywallView(TRIAL_CATALOG, { mode: 'buy', kind, interval, members: 4, trialDays: 3 }));
  }
  // and under the pre-launch offer, for each number of months Arabic counts differently, with and without a last day
  for (const months of [undefined, 1, 2, 3, 11, 100]) {
    for (const endsAt of [undefined, Date.now() + 40 * 86_400_000]) {
      const v = labibPaywallView(offerCatalog({ ...(months ? { months } : {}), ...(endsAt ? { endsAt } : {}) }), { mode: 'buy', kind: 'personal', interval: 'monthly', members: 2, trialDays: 3 });
      drawn.push(v);
      for (const c of v.cells) if (c.offer) for (const s of [c.offer.badge, c.offer.off, c.offer.line, c.offer.until]) if (s) lines.add(s);
    }
  }
  for (const monthsLeft of [undefined, 0, 1, 2, 3, 11, 100]) {
    const w = subscriptionOfferWords({ price: sar(4_400, 'month'), regular: sar(8_900, 'month'), ...(monthsLeft !== undefined ? { monthsLeft } : {}) })!;
    lines.add(w.struck).add(w.line);
  }
  for (const v of drawn) {
    lines.add(paywallPeopleWords(v.people));
    for (const c of v.cells) {
      for (const s of [c.name, c.price, c.per, c.struck, c.sub, c.blurb, c.badge?.text, c.button.label, c.button.aria, paywallSpecWords(v.kind, c.id), ...c.rows.map((r) => r.text)]) if (s) lines.add(s);
    }
  }
  for (const card of [freeCardWords(), customCardWords()]) for (const s of [card.name, card.price, card.per, card.sub, card.blurb, ...card.rows.map((r) => r.text)]) if (s) lines.add(s);
  for (const k of ['personal', 'work'] as const) lines.add(paywallKindWords(k)).add(paywallSpecWords(k));
  for (const i of ['monthly', 'yearly'] as const) lines.add(paywallIntervalWords(i));
  for (const w of ['cloud', 'own'] as const) lines.add(paywallWhereWords(w));
  return [...lines];
}

/** nothing a person reads on a plan card names the machine or promises what isn't so */
const SPEC = /vCPU|\bCPU\b|\bRAM\b|\bcores?\b|memory|unlimited|no hour limits|never stop|in seconds|bots?\b|ذاكرة|أنوية|نواة|معالج|بلا حد|غير محدود|لا يتوقف|بوت|AppuBot/i;
const FSI = '\u2068', PDI = '\u2069';
const plain = (s: string): string => s.replace(/[\u2068\u2069]/g, '');
/** the support address ends in `.bot`: it is not the word */
const spec = (l: string): boolean => SPEC.test(l.replace('support@labib.bot', ''));
const cards = (kind: 'personal' | 'work', members = 5) => paywallViewWords(paywallView(CATALOG, { mode: 'buy', kind, interval: 'monthly', members })).cells
  .map((c) => ({ id: c.id, name: c.name, over: paywallSpecWords(kind, c.id), blurb: c.blurb, rows: c.rows.map((r) => plain(r.text)) }));

describe('what each plan gives, as a person reads it', () => {
  const say = async (lang: 'ar' | 'en') => { setLocale(lang); await new Promise((r) => setTimeout(r, 50)); };
  afterEach(() => say('ar'));

  it('in English: agents at the same time, each plan as everything in the one before plus what is new, and no CPU or memory', async () => {
    await say('en');
    const free = freeCardWords();
    expect(free).toMatchObject({ name: 'Free', price: 'SAR 0' });
    expect(free.rows.map((r) => r.text)).toEqual(['Your own computer', 'As many agents as you like', 'Routines, Telegram, Slack and Discord', 'AI models included, or use your own account', '15 minutes of voice', '10 photos']);
    expect(cards('personal').map((c) => [c.name, c.over, c.rows])).toEqual([
      ['Starter', 'Everything in Free, plus', ['A cloud computer of your own, working around the clock', 'Up to 2 agents at the same time', '2 hours of voice a month', '100 photos a month', 'WhatsApp and Microsoft Teams', 'Your agents on your phone, even with your computer off', 'Share an agent with a link', '12 GB of storage']],
      ['Pro', 'Everything in Starter, plus', ['Up to 5 agents at the same time', '5 hours of voice a month', '200 photos a month', 'Enough capacity for busy websites all day', '20 GB of storage']],
      ['Max', 'Everything in Pro, plus', ['Up to 11 agents at the same time', '10 hours of voice a month', '400 photos a month', 'Enough capacity for heavy websites and long jobs', '40 GB of storage']],
      ['Ultra', 'Everything in Max, plus', ['Up to 25 agents at the same time', '20 hours of voice a month', '1000 photos a month', '80 GB of storage']],
    ]);
    expect(cards('work').map((c) => [c.name, c.over, c.rows])).toEqual([
      ['Team', 'Your team’s Labib computer in the cloud', ['Up to 5 members', 'Up to 5 agents at the same time', '5 hours of voice a month', '200 photos a month', '20 GB of storage', 'SAR 199 + SAR 49 per extra member', 'Shared agents, routines and apps', 'Each member signs in with their own account', 'Admin and member roles']],
      ['Business', 'Everything in Team, plus', ['Up to 15 members', 'Up to 11 agents at the same time', '10 hours of voice a month', '400 photos a month', '40 GB of storage', 'SAR 299 + SAR 49 per extra member']],
      ['Scale', 'Everything in Business, plus', ['Up to 30 members', 'Up to 25 agents at the same time', '20 hours of voice a month', '1000 photos a month', '80 GB of storage', 'SAR 409 + SAR 49 per extra member']],
    ]);
    const custom = customCardWords();
    expect(custom.blurb).toBe('More than 30 members? Contact us at support@labib.bot.');
    const all = [free, custom].flatMap((c) => [c.blurb, ...c.rows.map((r) => r.text)]).concat(cards('personal').concat(cards('work')).flatMap((c) => [c.over, c.blurb, ...c.rows]));
    expect(all.filter(spec)).toEqual([]);
  });

  it('in Arabic: «حتى N وكلاء في الوقت نفسه» with the count agreeing, قصوى for Ultra, and the company plans by size', () => {
    expect(freeCardWords().rows.map((r) => r.text)).toEqual(['يعمل على جهازك', 'أي عدد من الوكلاء', 'الروتينات، وTelegram وSlack وDiscord', 'نماذج ذكاء اصطناعي جاهزة، أو استخدم حسابك', '15 دقيقة من المحادثة الصوتية', '10 صور']);
    expect(cards('personal').map((c) => [c.name, c.over, c.rows])).toEqual([
      ['أساسي', 'كل ما في «مجاني»، ومعه', ['كمبيوتر سحابي مستقل يعمل حتى بعد إيقاف كمبيوترك', 'حتى وكيلين في الوقت نفسه', 'ساعتان من المحادثة الصوتية شهريا', '100 صورة شهريا', 'WhatsApp وMicrosoft Teams', 'الوكلاء على جوالك، حتى أثناء إغلاق كمبيوترك', 'مشاركة وكيل برابط', 'مساحة تخزين 12 GB']],
      ['احترافي', 'كل ما في «أساسي»، ومعه', ['حتى 5 وكلاء في الوقت نفسه', '5 ساعات من المحادثة الصوتية شهريا', '200 صورة شهريا', 'سعة تكفي للعمل في المواقع المزدحمة طوال اليوم', 'مساحة تخزين 20 GB']],
      ['متقدم', 'كل ما في «احترافي»، ومعه', ['حتى 11 وكيلا في الوقت نفسه', '10 ساعات من المحادثة الصوتية شهريا', '400 صورة شهريا', 'سعة تكفي للمواقع الثقيلة والمهام الطويلة', 'مساحة تخزين 40 GB']],
      ['قصوى', 'كل ما في «متقدم»، ومعه', ['حتى 25 وكيلا في الوقت نفسه', '20 ساعة من المحادثة الصوتية شهريا', '1000 صورة شهريا', 'مساحة تخزين 80 GB']],
    ]);
    const work = cards('work');
    expect(work.map((c) => [c.name, c.over, c.rows.slice(0, 5)])).toEqual([
      ['شركة صغيرة', 'كمبيوتر سحابي مشترك للفريق', ['حتى 5 أعضاء', 'حتى 5 وكلاء في الوقت نفسه', '5 ساعات من المحادثة الصوتية شهريا', '200 صورة شهريا', 'مساحة تخزين 20 GB']],
      ['شركة متوسطة', 'كل ما في «شركة صغيرة»، ومعه', ['حتى 15 عضوا', 'حتى 11 وكيلا في الوقت نفسه', '10 ساعات من المحادثة الصوتية شهريا', '400 صورة شهريا', 'مساحة تخزين 40 GB']],
      ['شركة كبيرة', 'كل ما في «شركة متوسطة»، ومعه', ['حتى 30 عضوا', 'حتى 25 وكيلا في الوقت نفسه', '20 ساعة من المحادثة الصوتية شهريا', '1000 صورة شهريا', 'مساحة تخزين 80 GB']],
    ]);
    expect(work[0]!.rows.slice(6)).toEqual(['وكلاء وروتينات وتطبيقات مشتركة', 'دخول كل عضو بحسابه', 'صلاحيات للمشرف وللعضو']);
    expect(customCardWords().blurb).toBe(`للفرق الأكبر من ${FSI}30${PDI} عضوا، راسل ${FSI}support@labib.bot${PDI}.`);
    expect(everyArabicLine().filter(spec)).toEqual([]);
  });
});

describe('the plan cards in Arabic', () => {
  it('say every line in Arabic: names, prices, specs, trials, buttons and their spoken names', () => {
    const lines = everyArabicLine();
    expect(lines.length).toBeGreaterThan(100);
    expect(lines.filter(english)).toEqual([]);
  });
});

describe('the free trial is Starter’s alone', () => {
  const say = async (lang: 'ar' | 'en') => { setLocale(lang); await new Promise((r) => setTimeout(r, 50)); };
  afterEach(() => say('ar'));
  const buttons = (kind: 'personal' | 'work', interval: 'monthly' | 'yearly' = 'monthly') => labibPaywallView(TRIAL_CATALOG, { mode: 'buy', kind, interval, members: 3, trialDays: 3 }).cells
    .map((c) => [c.id, plain(c.button.label), plain(c.sub), plain(c.button.aria)]);

  it('in English: Starter starts its trial, every other plan says Subscribe and shows no trial line', async () => {
    await say('en');
    expect(buttons('personal')).toEqual([
      ['starter', 'Start 3-day free trial', '3 days free, then billed monthly', 'Start 3-day free trial of Starter'],
      ['pro', 'Subscribe', 'Billed monthly', 'Subscribe to Pro'],
      ['max', 'Subscribe', 'Billed monthly', 'Subscribe to Max'],
      ['ultra', 'Subscribe', 'Billed monthly', 'Subscribe to Ultra'],
    ]);
    expect(buttons('work')).toEqual([
      ['team', 'Start the team', '3 people · Billed monthly', 'Start the team on Team for 3 people'],
      ['business', 'Start the team', '3 people · Billed monthly', 'Start the team on Business for 3 people'],
      ['scale', 'Start the team', '3 people · Billed monthly', 'Start the team on Scale for 3 people'],
    ]);
    // the team cards hold no trial at all
    expect(labibPaywallView(TRIAL_CATALOG, { mode: 'buy', kind: 'work', interval: 'monthly', members: 3, trialDays: 3 }).trialDays).toBe(0);
    expect(buttons('personal', 'yearly').map((b) => b[1])).toEqual(['Start 3-day free trial', 'Subscribe', 'Subscribe', 'Subscribe']);
  });

  it('in Arabic: «بدء تجربة مجانية» on أساسي, «اشترك» on the rest', () => {
    expect(buttons('personal')).toEqual([
      ['starter', 'بدء تجربة مجانية لمدة 3 أيام', '3 أيام مجانا، ثم يُدفع شهريا', 'بدء تجربة مجانية لمدة 3 أيام: أساسي'],
      ['pro', 'اشتراك', 'يُدفع شهريا', 'الاشتراك في احترافي'],
      ['max', 'اشتراك', 'يُدفع شهريا', 'الاشتراك في متقدم'],
      ['ultra', 'اشتراك', 'يُدفع شهريا', 'الاشتراك في قصوى'],
    ]);
    expect(buttons('work').map((b) => [b[1], b[2]])).toEqual(Array(3).fill(['إنشاء الفريق', '3 أشخاص · يُدفع شهريا']));
  });

  it('someone who has had a plan sees no trial anywhere, and a backend from before the rule keeps its trial on every plan', async () => {
    await say('en');
    expect(labibPaywallView(TRIAL_CATALOG, { mode: 'buy', kind: 'personal', interval: 'monthly', members: 2, trialDays: 0 }).cells.map((c) => c.button.label)).toEqual(['Subscribe', 'Subscribe', 'Subscribe', 'Subscribe']);
    expect(labibPaywallView({ ...CATALOG, trialDays: 3 }, { mode: 'buy', kind: 'personal', interval: 'monthly', members: 2, trialDays: 3 }).cells.map((c) => c.button.label)).toEqual(Array(4).fill('Start 3-day free trial'));
    // someone changing a plan keeps the moves' own buttons
    expect(labibPaywallView(TRIAL_CATALOG, { mode: 'personal', kind: 'personal', interval: 'monthly', members: 2, current: { plan: 'starter', interval: 'monthly' }, trialDays: 3 }).cells.map((c) => c.button.label)).toEqual(['Your plan', 'Upgrade to Pro', 'Upgrade to Max', 'Upgrade to Ultra']);
  });

  it('the days a picked plan starts with: Starter’s, none for the others', () => {
    expect(trialDaysFor(TRIAL_CATALOG, { trialDays: 3 }, 'starter')).toBe(3);
    expect(trialDaysFor(TRIAL_CATALOG, { trialDays: 3 }, 'pro')).toBe(0);
    expect(trialDaysFor(TRIAL_CATALOG, null, 'team')).toBe(0);
    expect(trialDaysFor(TRIAL_CATALOG, { trialDays: 0 }, 'starter')).toBe(0);
  });
});

describe('the pre-launch offer on Starter', () => {
  const say = async (lang: 'ar' | 'en') => { setLocale(lang); await new Promise((r) => setTimeout(r, 50)); };
  afterEach(() => say('ar'));
  const buy = (catalog: CloudCatalog, interval: 'monthly' | 'yearly' = 'monthly') => labibPaywallView(catalog, { mode: 'buy', kind: 'personal', interval, members: 2, trialDays: 3 }).cells;
  const card = (c: ReturnType<typeof buy>[number]) => ({ price: plain(c.price), struck: plain(c.struck), badge: c.badge?.text, button: plain(c.button.label), off: c.offer && plain(c.offer.off), line: c.offer && plain(c.offer.line), per: c.per });

  it('in English: SAR 89 struck through beside SAR 44, the label, and the later price said on the card', async () => {
    await say('en');
    const [starter, pro, max, ultra] = buy(offerCatalog());
    expect(card(starter!)).toEqual({ price: 'SAR 44', struck: 'SAR 89', badge: 'Pre-launch offer', button: 'Start 3-day free trial', off: '50% off', line: 'SAR 44 for your first month, then SAR 89 a month', per: 'first month' });
    // the other plans are as they were: their price, no struck one, Subscribe
    expect([pro, max, ultra].map((c) => card(c!))).toEqual([
      { price: 'SAR 199', struck: '', badge: 'Most popular', button: 'Subscribe', off: undefined, line: undefined, per: '/ month' },
      { price: 'SAR 299', struck: '', badge: undefined, button: 'Subscribe', off: undefined, line: undefined, per: '/ month' },
      { price: 'SAR 409', struck: '', badge: undefined, button: 'Subscribe', off: undefined, line: undefined, per: '/ month' },
    ]);
    // the code still takes more months: each is charged at the price, so it stays "/ month"
    const three = buy(offerCatalog({ months: 3 }))[0]!;
    expect(card(three)).toMatchObject({ line: 'SAR 44 a month for your first 3 months, then SAR 89 a month', per: '/ month' });
    expect(plain(planOfferWords(offerCatalog({}), 'starter', 'monthly')!.line)).toBe('SAR 44 a month for as long as you stay on this plan, in place of SAR 89');
    expect(buy(offerCatalog({}))[0]!.per).toBe('/ month');
    expect(planOfferWords(offerCatalog({ months: 3, endsAt: Date.UTC(2027, 0, 31, 12) }), 'starter', 'monthly', Date.UTC(2026, 11, 10))!.until).toBe('Offer ends Jan 31, 2027');
    // the percent is rounded down, never up: 29 of 89 is 67.4% off
    expect(planOfferWords(offerCatalog({ months: 3, amount: 2_900 }), 'starter', 'monthly')!.off).toBe('67% off');
  });

  it('in Arabic: «عرض ما قبل الإطلاق», «خصم 50%» and «لأول شهر، ثم 89 ر.س شهريا»', () => {
    const [starter, pro] = buy(offerCatalog());
    expect(card(starter!)).toEqual({ price: '44\u00a0ر.س', struck: '89\u00a0ر.س', badge: 'عرض ما قبل الإطلاق', button: 'بدء تجربة مجانية لمدة 3 أيام', off: 'خصم 50%', line: '44\u00a0ر.س لأول شهر، ثم 89\u00a0ر.س شهريا', per: 'لأول شهر' });
    expect(card(pro!)).toMatchObject({ price: '199\u00a0ر.س', struck: '', button: 'اشتراك' });
    expect(plain(planOfferWords(offerCatalog({ months: 2 }), 'starter', 'monthly')!.line)).toBe('44\u00a0ر.س شهريا لأول شهرين، ثم 89\u00a0ر.س شهريا');
  });

  it('reads SAR 89 again with the offer off, past its last day, on yearly, and for someone changing a plan', async () => {
    await say('en');
    const plainly = { price: 'SAR 89', struck: '', badge: undefined, off: undefined, line: undefined };
    expect(card(buy(TRIAL_CATALOG)[0]!)).toMatchObject(plainly);
    expect(card(buy(offerCatalog({ months: 3, endsAt: Date.now() - 1_000 }))[0]!)).toMatchObject(plainly);
    expect(card(buy(offerCatalog(), 'yearly')[0]!)).toMatchObject({ price: 'SAR 890', off: undefined, line: undefined });
    const changing = labibPaywallView(offerCatalog(), { mode: 'personal', kind: 'personal', interval: 'monthly', members: 2, current: { plan: 'pro', interval: 'monthly' } }).cells[0]!;
    expect(card(changing)).toMatchObject({ price: 'SAR 89', struck: '', button: 'Downgrade to Starter', line: undefined });
    // a price that is not lower is not called an offer
    expect(planOfferWords(offerCatalog({ months: 3, amount: 8_900 }), 'starter', 'monthly')).toBeNull();
    expect(planOfferWords(offerCatalog(), 'pro', 'monthly')).toBeNull();
  });

  it('Billing says how many months are left at the price and what comes after', async () => {
    const offer = (monthsLeft?: number) => ({ price: sar(4_400, 'month'), regular: sar(8_900, 'month'), ...(monthsLeft !== undefined ? { monthsLeft } : {}) });
    expect(subscriptionOfferWords(undefined)).toBeNull();
    expect(plain(subscriptionOfferWords(offer(2))!.line)).toBe('عرض ما قبل الإطلاق: شهران آخران بهذا السعر، ثم 89\u00a0ر.س شهريا');
    expect(plain(subscriptionOfferWords(offer(3))!.struck)).toBe('89\u00a0ر.س شهريا');
    await say('en');
    expect(subscriptionOfferWords(offer(2))).toEqual({ struck: 'SAR 89 / month', line: 'Pre-launch offer: 2 more months at this price, then SAR 89 a month' });
    expect(subscriptionOfferWords(offer(1))!.line).toBe('Pre-launch offer: one more month at this price, then SAR 89 a month');
    expect(subscriptionOfferWords(offer())!.line).toBe('Pre-launch offer: this price for as long as you stay on this plan');
  });
});

describe('a team about to start', () => {
  const at = (members: number) => labibPaywallView(CATALOG, { mode: 'buy', kind: 'work', interval: 'monthly', members }).cells;
  it('marks the smallest plan that takes everybody, never a larger one', () => {
    const marked = (members: number) => at(members).filter((c) => c.highlight || c.badge || c.button.primary).map((c) => [c.id, c.badge?.text]);
    expect(marked(2)).toEqual([['team', 'تناسب فريقك']]);
    expect(marked(5)).toEqual([['team', 'تناسب فريقك']]);
    expect(marked(6)).toEqual([['business', 'تناسب فريقك']]);
    expect(marked(30)).toEqual([['scale', 'تناسب فريقك']]);
  });
  it('in English its price is written as every other price', async () => {
    setLocale('en'); await new Promise((r) => setTimeout(r, 50));
    try { expect(at(5)[0]).toMatchObject({ price: 'SAR 395', button: { label: 'Start the team' } }); } finally { setLocale('ar'); await new Promise((r) => setTimeout(r, 50)); }
  });
  it('a plan too small keeps saying how many it takes', () => {
    expect(at(6)[0]).toMatchObject({ id: 'team', off: true, button: { label: 'حتى 5 أعضاء', disabled: true } });
  });
  it('a team changing its plan is not starting one', () => {
    const cells = labibPaywallView(CATALOG, { mode: 'team', kind: 'work', interval: 'monthly', members: 5, current: { plan: 'team', interval: 'monthly', seats: 5 } }).cells;
    expect(cells.map((c) => c.button.label)).not.toContain('إنشاء الفريق');
  });
});
