/** The subscriber's page: both languages say the same things, and what the server answers is named, never shown raw. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ACCOUNT_WORDS, computerState, paymentState, planName, planState, purposeName, say, voiceLeft, voiceLength } from '../lib/accountWords';

const server = (f: string) => readFileSync(new URL(`../../server/src/${f}`, import.meta.url), 'utf8');
const listed = (text: string) => [...text.matchAll(/'([a-z_-]+)'/g)].map((m) => m[1]!);
const params = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe('the account page’s words', () => {
  it('has every line in Arabic and English, with the same {params} and Latin digits', () => {
    for (const [k, ar] of Object.entries(ACCOUNT_WORDS.ar)) {
      const en = ACCOUNT_WORDS.en[k as keyof typeof ACCOUNT_WORDS.en];
      expect(ar, k).toMatch(/[\u0600-\u06FF]/);
      expect(ar, k).not.toMatch(/[\u064B-\u064D\u0660-\u0669!—]/);
      expect(en, k).not.toMatch(/[\u0600-\u06FF!—]/);
      expect(params(en), k).toEqual(params(ar));
    }
    expect(say('ar', 'ends', { date: '7 يناير 2027' })).toBe('تنتهي في 7 يناير 2027.');
  });

  it('calls a resting computer active, and never says it sleeps', () => {
    for (const s of ['running', 'asleep', 'waking']) {
      expect(computerState(s, 'ar')).toEqual({ words: 'مفعّل', tone: 'ok' });
      expect(computerState(s, 'en')).toEqual({ words: 'Active', tone: 'ok' });
    }
    for (const f of ['lib/accountWords.ts', 'components/AccountParts.tsx']) expect(readFileSync(new URL(`../${f}`, import.meta.url), 'utf8')).not.toMatch(/السكون|يستيقظ|Asleep|wakes/);
  });

  it('has a name for every state, plan and payment the server can answer', () => {
    const tables = server('db/tables.ts');
    const states = listed(/export type ComputerState = ([^;]+);/.exec(tables)![1]!);
    expect(states).toContain('export-only');
    const [, purposes, paid] = /purpose: ([^;]+); amount: number; currency: string; status: ([^;]+);/.exec(tables)!;
    const subs = listed(/status: ('pending' \| 'active'[^;]+);/.exec(tables)![1]!);
    for (const lang of ['ar', 'en'] as const) {
      const named = (word: string, id: string) => { expect(word, `${lang} ${id}`).not.toBe(id); if (lang === 'ar') expect(word, id).toMatch(/[\u0600-\u06FF]/); };
      for (const s of states) named(computerState(s, lang).words, s);
      for (const s of subs) named(planState(s, lang).words, s);
      for (const s of listed(purposes!)) named(purposeName(s, lang), s);
      for (const s of listed(paid!)) named(paymentState(s, lang).words, s);
      for (const s of ['starter', 'pro', 'max', 'ultra', 'team', 'business', 'scale']) named(planName(s, lang), s);
    }
  });

  it('counts the voice that is left out of all of it', () => {
    const v = { remainingSeconds: 7440, free: { seconds: 900, usedSeconds: 900 }, plan: { seconds: 18_000, usedSeconds: 10_560, renewsAt: 1 }, bought: { seconds: 0, usedSeconds: 0 } };
    expect(voiceLeft(v)).toEqual({ left: 7440, total: 18_900, share: 7440 / 18_900 });
    expect(voiceLeft({ remainingSeconds: 0 }).share).toBe(0);
    expect(voiceLength(36_900, 'ar')).toBe('10 س 15 د');
    expect(voiceLength(36_000, 'en')).toBe('10 h');
    expect(voiceLength(0, 'en')).toBe('0 min');
  });
});
