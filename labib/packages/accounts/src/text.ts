/**
 * The words the core writes for the pool, in English or Arabic, from the same tables the window uses
 * (`@labib/ui/accountsStrings`, keys `labib.accounts.*`).
 */
import type { LimitWindow } from '@appubot/protocol';
import { classifyWindowMinutes } from '@appubot/chat-core';
import { ACCOUNTS_AR, ACCOUNTS_EN } from '@labib/ui/accountsStrings';
import type { SwitchReason } from './pool';

export type Lang = 'en' | 'ar';

/** the computer's language as a tag ("ar-SA", "en-US"): Arabic or English, nothing else */
export const langOf = (tag: string | undefined): Lang => (/^ar\b/i.test(tag ?? '') ? 'ar' : 'en');

export function say(lang: Lang, key: string, params: Record<string, string | number> = {}): string {
  const text = (lang === 'ar' ? ACCOUNTS_AR[key] : undefined) ?? ACCOUNTS_EN[key] ?? key;
  return text.replace(/\{(\w+)\}/g, (m, k: string) => (k in params ? String(params[k]) : m));
}

/** "Account 3" / "الحساب 3" */
export const accountN = (lang: Lang, n: number): string => say(lang, 'labib.accounts.accountN', { n });

/** "5-hour", "weekly"… / "الساعات الخمس", "الأسبوع"… */
export function windowWord(lang: Lang, w: LimitWindow | undefined): string {
  const kind = classifyWindowMinutes(w?.minutes) ?? (w && /5.?h/i.test(`${w.id} ${w.label}`) ? 'session' : w && /week|7.?day/i.test(`${w.id} ${w.label}`) ? 'weekly' : undefined);
  return say(lang, `labib.accounts.window.${kind ?? 'other'}`);
}

/** The chat's line when its bot moves to another account: "Switched to Account 2: Account 1 reached its 5-hour limit". */
export function switchLine(lang: Lang, o: { to: string; from: string; reason: SwitchReason; window?: LimitWindow }): string {
  if (o.reason === 'limit') return say(lang, 'labib.accounts.switched.limit', { to: o.to, from: o.from, window: windowWord(lang, o.window) });
  return say(lang, `labib.accounts.switched.${o.reason}`, { to: o.to, from: o.from });
}

/** The chat's line when its bot leaves an account that isn't its person's own: "Switched to Account 1: this bot uses only its owner’s own accounts". */
export const notYoursLine = (lang: Lang, to: string): string => say(lang, 'labib.accounts.switched.notYours', { to });
