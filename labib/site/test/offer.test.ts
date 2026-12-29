// The pricing page's pre-launch offer: read from the server's catalog, shown only when it is a real, open offer, and
// always with the price that comes after.
import { test } from 'vitest';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CATALOG_URL, offerWords, starterOffer } from '../lib/offer';
import { PERSONAL } from '../lib/plans';
import { STRINGS, t } from '../lib/strings';

const NOW = Date.UTC(2026, 11, 10);
const sar = (amount: number) => ({ amount, currency: 'SAR', display: `SAR ${amount / 100}`, interval: 'month', taxInclusive: true });
const catalog = (offer?: unknown) => ({ plans: [{ id: 'starter', monthly: sar(8_900), ...(offer ? { offer } : {}) }, { id: 'pro', monthly: sar(19_900) }], asOf: NOW });
const starter = PERSONAL[0]!.monthly;

test('the page is built with Starter’s own price, and asks Labib’s own server for the catalog', () => {
  assert.equal(starter, 89);
  assert.equal(CATALOG_URL, 'https://run.labib.bot/v1/billing/catalog?v=2');
  const page = readFileSync(join(import.meta.dirname, '..', 'lib', 'useStarterOffer.ts'), 'utf8');
  assert.match(page, /credentials: 'omit'/);
});

test('an offer on Starter is read with its price, months, last day and the percent off rounded down', () => {
  assert.deepEqual(starterOffer(catalog({ monthly: sar(4_400), months: 1 }), starter, NOW), { price: 44, months: 1, percent: 50 });
  assert.deepEqual(starterOffer(catalog({ monthly: sar(2_900), months: 6, endsAt: NOW + 1 }), starter, NOW), { price: 29, months: 6, endsAt: NOW + 1, percent: 67 });
  assert.deepEqual(starterOffer(catalog({ monthly: sar(4_400) }), starter, NOW), { price: 44, percent: 50 });
});

test('no offer: the catalog has none, it is over, it is not lower, it is not in SAR, or the answer is not a catalog', () => {
  assert.equal(starterOffer(catalog(), starter, NOW), null);
  assert.equal(starterOffer(catalog({ monthly: sar(4_400), months: 3, endsAt: NOW - 1 }), starter, NOW), null);
  assert.equal(starterOffer(catalog({ monthly: sar(8_900), months: 3 }), starter, NOW), null);
  assert.equal(starterOffer(catalog({ monthly: { ...sar(4_400), currency: 'USD' } }), starter, NOW), null);
  assert.equal(starterOffer(catalog({ monthly: { amount: '4400', currency: 'SAR' } }), starter, NOW), null);
  for (const junk of [null, undefined, 'error', 5, {}, { plans: 'x' }, { plans: [null] }]) assert.equal(starterOffer(junk, starter, NOW), null);
});

test('the home page writes no offer of its own: its line has the plan’s price, or the catalog’s offer with what comes after', () => {
  const offer = starterOffer(catalog({ monthly: sar(4_400), months: 1 }), starter, NOW)!;
  assert.equal(t('en', 'cloud.from', { price: starter }), 'From 89 SAR a month, VAT included.');
  assert.equal(t('en', 'cloud.offer', { line: offerWords('en', offer, starter).line }), 'Pre-launch offer on Starter: 44 SAR for your first month, then 89 SAR a month.');
  assert.equal(t('ar', 'cloud.offer', { line: offerWords('ar', offer, starter).line }), 'عرض ما قبل الإطلاق على باقة «أساسي»: 44 ر.س لأول شهر، ثم 89 ر.س شهريا.');
  for (const [key, v] of Object.entries(STRINGS)) assert.doesNotMatch(`${v.en} ${v.ar}`, /\b44\b/, `${key} writes the offer’s price`);
});

test('the card names the offer and says the later price, in both languages', () => {
  const offer = starterOffer(catalog({ monthly: sar(4_400), months: 1, endsAt: Date.UTC(2027, 0, 31, 12) }), starter, NOW)!;
  assert.deepEqual(offerWords('en', offer, starter), { badge: 'Pre-launch offer', off: '50% off', line: '44 SAR for your first month, then 89 SAR a month', until: 'Offer ends 31 January 2027' });
  assert.deepEqual(offerWords('ar', offer, starter), { badge: 'عرض ما قبل الإطلاق', off: 'خصم 50%', line: '44 ر.س لأول شهر، ثم 89 ر.س شهريا', until: 'ينتهي العرض في 31 يناير 2027' });
  assert.equal(offerWords('ar', { price: 44, months: 2, percent: 50 }, starter).line, '44 ر.س شهريا لأول شهرين، ثم 89 ر.س شهريا');
  assert.equal(offerWords('en', { price: 44, months: 3, percent: 50 }, starter).line, '44 SAR a month for your first 3 months, then 89 SAR a month');
  assert.equal(offerWords('ar', { price: 44, months: 3, percent: 50 }, starter).line, '44 ر.س شهريا لأول 3 أشهر، ثم 89 ر.س شهريا');
  assert.equal(offerWords('en', { price: 44, percent: 50 }, starter).line, '44 SAR a month for as long as you stay on this plan, in place of 89 SAR');
  assert.equal(offerWords('ar', { price: 44, percent: 50 }, starter).until, undefined);
});
