/**
 * The sidebar's cloud card says Labib's price and trial (Jadawel 1171 follow-up): the price from the backend's
 * catalog (SAR, VAT included), the trial from its `trialDays`, in English and Arabic; no dollars.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { TRANSLATIONS, addTranslations, setLocale } from '@appubot/chat-core';
import { cloudPromoCta, cloudPromoFrom, priceText, sarPrice, PLAN_MONTHLY_HALALAS } from '../src/cloudPromo';
import { installTranslations } from '../src/i18n';

beforeAll(() => { installTranslations(); addTranslations(TRANSLATIONS); });
const starter = sarPrice(PLAN_MONTHLY_HALALAS.starter, 'month');

describe('the cloud card', () => {
  it('in English: SAR from the catalog, and the trial when there is one', () => {
    setLocale('en');
    expect(cloudPromoFrom(0, starter)).toBe('from SAR 89 a month');
    expect(cloudPromoFrom(3, starter)).toBe('then from SAR 89 a month');
    expect(cloudPromoCta(3)).toBe('Try free for 3 days');
    expect(cloudPromoCta(1)).toBe('Try free for 1 day');
    expect(cloudPromoCta(0)).toBe('See plans');
  });

  it('in Arabic: the price in riyals with Latin digits, and the trial’s days in their plural', async () => {
    setLocale('ar');
    await new Promise((r) => setTimeout(r, 50));
    expect(priceText(starter, 'ar')).toBe('89 ر.س');
    expect(cloudPromoFrom(0, starter)).toBe('من 89 ر.س شهريًا');
    expect(cloudPromoCta(3)).toBe('جرّبه مجانًا 3 أيام');
    expect(cloudPromoCta(2)).toBe('جرّبه مجانًا يومين');
    expect(cloudPromoCta(14)).toBe('جرّبه مجانًا 14 يومًا');
    expect(cloudPromoCta(0)).toBe('اطّلع على الخطط');
    setLocale('en');
  });
});
