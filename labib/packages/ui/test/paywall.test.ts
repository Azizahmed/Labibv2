/**
 * The plan cards in Arabic (setup's Plans step, Settings › Billing). chat-core's `paywallView` writes every line in
 * English; accountPages' `paywallViewWords`, `freeCardWords` and `customCardWords` say them in Arabic. This draws every
 * card the app can show from a catalog shaped like the backend's (SAR, its plan names) and fails on any line still in
 * English, so a line chat-core adds is caught.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { TRANSLATIONS, addTranslations, paywallView, setLocale } from '@appubot/chat-core';
import type { CloudCatalog, CloudShape } from '@appubot/protocol';
import { installTranslations } from '../src/i18n';
import {
  customCardWords, freeCardWords, paywallIntervalWords, paywallKindWords, paywallPeopleWords, paywallSpecWords, paywallViewWords, paywallWhereWords,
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

/**
 * what may stay in Latin letters in an Arabic line: product names, units, digits; and, for now, the plan names, which
 * the billing-arabic work says in Arabic (they come from the backend's catalog)
 */
const LATIN_OK = /\b(GB|vCPU|Claude|Telegram|Mac|Windows|Linux|PC|Starter|Pro|Max|Ultra|Team|Business|Scale)\b/g;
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
  for (const raw of views) {
    const v = paywallViewWords(raw);
    lines.add(paywallPeopleWords(v.people));
    for (const c of v.cells) {
      for (const s of [c.name, c.price, c.per, c.struck, c.sub, c.blurb, c.badge?.text, c.button.label, c.button.aria, ...c.rows.map((r) => r.text)]) if (s) lines.add(s);
    }
  }
  for (const card of [freeCardWords(), customCardWords()]) for (const s of [card.name, card.price, card.per, card.sub, card.blurb, ...card.rows.map((r) => r.text)]) if (s) lines.add(s);
  for (const k of ['personal', 'work'] as const) lines.add(paywallKindWords(k)).add(paywallSpecWords(k));
  for (const i of ['monthly', 'yearly'] as const) lines.add(paywallIntervalWords(i));
  for (const w of ['cloud', 'own'] as const) lines.add(paywallWhereWords(w));
  return [...lines];
}

describe('the plan cards in Arabic', () => {
  it('say every line in Arabic: names, prices, specs, trials, buttons and their spoken names', () => {
    const lines = everyArabicLine();
    expect(lines.length).toBeGreaterThan(100);
    expect(lines.filter(english)).toEqual([]);
  });
});
