/**
 * The sidebar's cloud card says Labib's price and trial (Jadawel 1171 follow-up): the price from the backend's
 * catalog (SAR, VAT included), the trial from its `trialDays`, in English and Arabic; no dollars.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { TRANSLATIONS, addTranslations, setLocale } from '@appubot/chat-core';
import { cheapestMonthlyPrice, cloudPromoCta, cloudPromoFrom, priceText, sarPrice, PLAN_MONTHLY_HALALAS } from '../src/cloudPromo';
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
    expect(cloudPromoFrom(0, starter)).toBe('من 89 ر.س شهريا');
    expect(cloudPromoCta(3)).toBe('تجربة مجانية لمدة 3 أيام');
    expect(cloudPromoCta(2)).toBe('تجربة مجانية ليومين');
    expect(cloudPromoCta(14)).toBe('تجربة مجانية لمدة 14 يوما');
    expect(cloudPromoCta(0)).toBe('عرض الباقات');
    setLocale('en');
  });

  it('uses an active pre-launch offer price (SAR 44) over the regular price (SAR 89)', () => {
    const offerPrice = sarPrice(4_400, 'month');
    const pro = sarPrice(PLAN_MONTHLY_HALALAS.pro, 'month');
    const now = Date.UTC(2026, 11, 12);
    expect(cheapestMonthlyPrice([{ monthly: starter, offer: { monthly: offerPrice } }, { monthly: pro }], now)).toEqual(offerPrice);
    expect(cheapestMonthlyPrice([{ monthly: starter, offer: { monthly: offerPrice, endsAt: now - 1 } }, { monthly: pro }], now)).toEqual(starter);
    setLocale('en');
    expect(cloudPromoFrom(3, offerPrice)).toBe('then from SAR 44 a month');
  });
});
