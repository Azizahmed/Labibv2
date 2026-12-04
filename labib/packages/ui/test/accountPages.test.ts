/**
 * Settings › Account and management's numbers, prices and limits (@labib/ui/accountPages): English exactly as AppuBot's
 * helpers say it, Arabic with Latin digits, SAR as `199 ر.س` and every number or name set apart (FSI … PDI) so a
 * right-to-left line can't reorder "SAR 199 + 4" or "4 of 5".
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TRANSLATIONS, addTranslations, setLocale } from '@appubot/chat-core';
import {
  computerWords, dateWords, displayWords, freeCardWords, limitsSourcesWords, moneyWords, perWords, resetWords, rowWords, windowLabelWords,
} from '../src/accountPages';

const FSI = '\u2068', PDI = '\u2069', NBSP = '\u00a0';
const price = { amount: 49_900, currency: 'SAR', display: 'SAR 499', interval: 'month' as const };

describe('account pages’ words', () => {
  beforeAll(() => { addTranslations(TRANSLATIONS); setLocale('en'); });
  afterAll(() => setLocale('en'));

  it('say English as AppuBot did, with SAR as the catalog writes it', () => {
    setLocale('en');
    expect(moneyWords(39_800, 'SAR')).toBe('SAR 398');
    expect(perWords(price)).toBe('SAR 499 / month');
    expect(displayWords('499 SAR')).toBe('499 SAR'); // English is never rewritten
    expect(rowWords({ icon: 'chip', text: '8 GB memory · 4 vCPU' }).text).toBe('8 GB memory · 4 vCPU');
    expect(computerWords({ team: 'Acme' })).toBe('Acme Cloud Computer');
    expect(windowLabelWords('Week · Opus')).toBe('Week · Opus');
    expect(freeCardWords().name).toBe('Free');
  });

  it('say Arabic with Latin digits, SAR after the number and every number set apart', async () => {
    setLocale('ar');
    await new Promise((r) => setTimeout(r, 50)); // Labib's Arabic joins the table as the locale changes
    expect(moneyWords(19_900, 'SAR')).toBe(`${FSI}199${NBSP}ر.س${PDI}`);
    expect(moneyWords(1_234_500, 'SAR')).toBe(`${FSI}12,345${NBSP}ر.س${PDI}`);
    expect(perWords(price)).toBe(`${FSI}499${NBSP}ر.س${PDI} شهريًا`);
    // the catalog's English display and chat-core's own sum both come back as SAR in Arabic
    expect(displayWords('SAR 89')).toBe(`${FSI}89${NBSP}ر.س${PDI}`);
    expect(displayWords('499 SAR')).toBe(`${FSI}499${NBSP}ر.س${PDI}`);
    expect(displayWords('$49')).toBe(`${FSI}$49${PDI}`);
    expect(rowWords({ icon: 'chip', text: '8 GB memory · 4 vCPU' }).text).toBe(`ذاكرة ${FSI}8 GB${PDI} · ${FSI}4 vCPU${PDI}`);
    expect(rowWords({ icon: 'tag', text: 'SAR 199 + SAR 75 per extra member' }).text).toBe(`${FSI}199${NBSP}ر.س${PDI} + ${FSI}75${NBSP}ر.س${PDI} لكل عضو إضافي`);
    expect(rowWords({ icon: 'claude', text: 'Launch offer: much higher Claude allowance, shared' }).text).toBe('عرض الإطلاق: رصيد Claude أكبر بكثير ومشترك');
    expect(rowWords({ icon: 'bolt', text: 'Unlimited bots, about 15 or more working at once' }).text).toBe(`وكلاء بلا حد، يعمل منهم نحو ${FSI}15${PDI} أو أكثر معًا`);
    // a row this file doesn't know stays as it was, set apart (never guessed)
    expect(rowWords({ icon: 'check', text: 'Something new' }).text).toBe(`${FSI}Something new${PDI}`);
    expect(computerWords({ team: 'Acme' })).toBe(`الكمبيوتر السحابي لفريق ${FSI}Acme${PDI}`);
    expect(windowLabelWords('Week · Opus')).toBe(`أسبوعي · ${FSI}Opus${PDI}`);
    expect(windowLabelWords('7-day')).toMatch(/7/);
    expect(dateWords(Date.UTC(2026, 11, 14, 12), Date.UTC(2026, 11, 4))).toBe('14 ديسمبر');
    const now = Date.UTC(2026, 11, 4, 12);
    expect(resetWords(now + 3 * 3_600_000 + 10 * 60_000, now)).toContain(`${FSI}3 س 10 د${PDI}`);
    expect(limitsSourcesWords([])).not.toMatch(/[A-Za-z]{4,}/);
    expect(freeCardWords().price).toBe(`${FSI}0${NBSP}ر.س${PDI}`);
    setLocale('en');
  });
});
