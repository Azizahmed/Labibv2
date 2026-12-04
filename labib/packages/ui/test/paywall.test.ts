/**
 * The plan cards in Arabic (setup's Plans step, Settings › Billing). chat-core's `paywallView` writes every line in
 * English; `paywallText` says each one in Arabic. This draws every card the app can show from a catalog shaped like the
 * backend's (SAR, its plan names and blurbs) and fails on any line still in English, so a line chat-core adds is caught.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import {
  CUSTOM_CARD, CURRENT_PLAN, FREE_CARD, PAYWALL_INTERVAL_LABELS, PAYWALL_KIND_LABELS, PAYWALL_SPEC_LABEL, PAYWALL_WHERE,
  TRANSLATIONS, YEARLY_SAVING, addTranslations, paywallView, setLocale, stepperText,
} from '@appubot/chat-core';
import type { CloudCatalog, CloudShape } from '@appubot/protocol';
import { installTranslations } from '../src/i18n';
import { paywallText } from '../src/paywall';
import { PAYWALL_EN } from '../src/paywall/strings';

// setLocale loads the language's table and settles a moment later (as test/i18n.test.ts waits for it)
beforeAll(async () => { installTranslations(); addTranslations(TRANSLATIONS); setLocale('ar'); await new Promise((r) => setTimeout(r, 50)); });

const sar = (halalas: number, interval: 'month' | 'year') => ({ amount: halalas, currency: 'SAR', display: `SAR ${halalas / 100}`, interval, taxInclusive: true });
const shape = (cpu: number, memory: number, disk: number): CloudShape => ({ cpu, memory, disk });
const blurb = (id: string) => PAYWALL_EN[`labib.paywall.blurb.${id}`]!;
const personal = (id: 'starter' | 'pro' | 'max' | 'ultra', name: string, s: CloudShape, monthly: number) =>
  ({ id, name, blurb: blurb(id), shape: s, monthly: sar(monthly, 'month'), yearly: sar(monthly * 10, 'year') });
const work = (id: 'team' | 'business' | 'scale', name: string, s: CloudShape, monthly: number, maxMembers: number) => ({
  id, name, blurb: blurb(id), shape: s, minMembers: 2, maxMembers,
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

/** what may stay in Latin letters in an Arabic line: product names, units, digits */
const LATIN_OK = /\b(GB|vCPU|Claude|Telegram|Mac|Windows|Linux)\b/g;
const english = (line: string): boolean => /[A-Za-z]/.test(line.replace(LATIN_OK, ''));

/** every line a card shows or speaks, for each way the cards are drawn */
function everyLine(): string[] {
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
  for (const v of views) {
    lines.add(stepperText(v.people));
    for (const c of v.cells) {
      for (const s of [c.name, `${c.name} plan`, c.price, c.per, c.struck, c.sub, c.blurb, c.badge?.text, c.button.label, c.button.aria, ...c.rows.map((r) => r.text)]) if (s) lines.add(s);
    }
  }
  for (const s of [
    ...Object.values(PAYWALL_KIND_LABELS), ...Object.values(PAYWALL_INTERVAL_LABELS), ...Object.values(PAYWALL_SPEC_LABEL), ...Object.values(PAYWALL_WHERE).map((w) => w.label),
    YEARLY_SAVING, CURRENT_PLAN, 'Plans for', 'Billing', 'People', 'One person fewer', 'One person more', 'Your plan',
    FREE_CARD.name, `${FREE_CARD.name} plan`, FREE_CARD.price, FREE_CARD.per, FREE_CARD.sub, FREE_CARD.blurb, ...FREE_CARD.rows.map((r) => r.text),
    CUSTOM_CARD.name, `${CUSTOM_CARD.name} plan`, CUSTOM_CARD.price, CUSTOM_CARD.sub, CUSTOM_CARD.blurb, ...CUSTOM_CARD.rows.map((r) => r.text),
  ]) lines.add(s);
  return [...lines];
}

describe('the plan cards in Arabic', () => {
  it('say every line in Arabic: names, prices, specs, trials, buttons and their spoken names', () => {
    const lines = everyLine();
    expect(lines.length).toBeGreaterThan(150);
    const left = lines.filter((l) => english(paywallText(l, 'ar')));
    expect(left.map((l) => `${l}  ->  ${paywallText(l, 'ar')}`)).toEqual([]);
  });

  it('read naturally, with prices in riyals and names kept whole', () => {
    const ar = (s: string) => paywallText(s, 'ar').replace(/[\u2068\u2069]/g, '');
    expect(ar('SAR 199')).toBe('199 ر.س');
    expect(ar('1,990 SAR')).toBe('1,990 ر.س');
    expect(ar('Choose Pro')).toBe('اختر احترافي');
    expect(ar('8 GB memory · 4 vCPU')).toBe('ذاكرة 8 GB · 4 vCPU');
    expect(ar('3 days free, then billed monthly')).toBe('3 أيام مجانًا، ثم يُدفع شهريًا');
    expect(ar('74.17 SAR a month, billed yearly')).toBe('74.17 ر.س شهريًا، يُدفع سنويًا');
    expect(ar('SAR 199 + SAR 49 per extra member')).toBe('199 ر.س + 49 ر.س لكل عضو إضافي');
    expect(ar('More than 30 people')).toBe('أكثر من 30 شخصًا');
    expect(ar('Free plan')).toBe('الخطة المجانية');
    expect(ar('Start 3-day free trial of Business for 8 members')).toBe('ابدأ تجربة مجانية لمدة 3 أيام، خطة شركة لـ8 أعضاء');
    expect(ar('Upgrade to Max')).toBe('رقِّ إلى متقدم');
    expect(paywallText('SAR 199', 'ar')).toBe('\u2068199 ر.س\u2069');
    // a number stays beside its unit: after ذاكرة a bare "32" would run right to left, away from its GB
    expect(paywallText('32 GB memory · 4 vCPU', 'ar')).toBe('ذاكرة \u206832 GB\u2069 · \u20684 vCPU\u2069');
  });

  it('leave English, and a line they don’t know, as chat-core wrote it', () => {
    for (const l of everyLine()) expect(paywallText(l, 'en')).toBe(l);
    expect(paywallText('Something new', 'ar')).toBe('Something new');
  });
});

