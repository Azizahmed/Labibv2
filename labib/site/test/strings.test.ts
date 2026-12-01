// Every word on the site in both languages (bilingual-ui): Arabic beside English, the same {params}, Latin digits.
import { test } from 'vitest';
import assert from 'node:assert/strict';
import { STRINGS, t, tn } from '../lib/strings';

const params = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
const PLURAL = /_(zero|one|two|few|many|other)$/;

test('every string has English and Arabic', () => {
  for (const [key, v] of Object.entries(STRINGS)) {
    assert.ok(v.en.trim(), `${key}: English is empty`);
    assert.ok(v.ar.trim(), `${key}: Arabic is empty`);
  }
});

test('both languages take the same {params} (Arabic plural forms may spell the count out)', () => {
  for (const [key, v] of Object.entries(STRINGS)) {
    const en = params(v.en), ar = params(v.ar);
    if (PLURAL.test(key)) assert.ok(ar.every((p) => en.includes(p)), `${key}: Arabic has a param English lacks`);
    else assert.deepEqual(ar, en, `${key}: params differ`);
  }
});

test('Arabic uses Latin digits', () => {
  for (const [key, v] of Object.entries(STRINGS)) assert.doesNotMatch(v.ar, /[\u0660-\u0669\u06F0-\u06F9]/, `${key}: Arabic-Indic digit`);
});

test('Arabic strings are written in Arabic (product names aside)', () => {
  const latinOnly = new Set(['lang.otherLabel', 'lang.other']);
  for (const [key, v] of Object.entries(STRINGS)) {
    if (latinOnly.has(key)) continue;
    assert.match(v.ar, /[\u0600-\u06FF]/, `${key}: no Arabic letters`);
  }
});

test('a plural has its _other form, and Arabic counts read right', () => {
  for (const key of Object.keys(STRINGS)) {
    const m = /^(.*)_(zero|one|two|few|many)$/.exec(key);
    if (m) assert.ok(`${m[1]}_other` in STRINGS, `${key}: no ${m[1]}_other`);
  }
  assert.equal(tn('ar', 'teams.agents', 2), 'وكيلان');
  assert.equal(tn('ar', 'teams.agents', 5), '5 وكلاء');
  assert.equal(tn('ar', 'price.upTo', 15), 'حتى 15 عضوًا');
  assert.equal(tn('en', 'teams.agents', 3), '3 agents');
});

test('numbers are written with Latin digits in Arabic too', () => {
  assert.equal(t('ar', 'price.yearly', { price: 1990 }), 'أو 1,990 ر.س سنويًا');
});
