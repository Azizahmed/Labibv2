/**
 * LABIB: a routine's schedule and times in the window's language (@labib/ui/chatWords for the schedule, labib.ft.rt.*
 * for the rest). English is chat-core's own (`cronToHuman`, `timeUntil`) word for word; Arabic with Latin digits.
 */
import { clockHours, cronToHuman, getLocale, t, timeUntil } from '@appubot/chat-core';
import { agoWords } from '@labib/ui/appWords';
import { cronWords as cronWordsAr } from '@labib/ui/chatWords';

const AR = 'ar-SA-u-nu-latn';

/**
 * chat-core `cronToHuman` in the window's language: "Sunday to Thursday at 9:00 AM" / «من الأحد إلى الخميس …». One source for
 * schedule text: @labib/ui/chatWords' `cronWords` (its `scheduleTextWords`), as the chat's routine card says it.
 */
export const cronWords = (expr: string, lang: string = getLocale()): string => (lang === 'ar' ? cronWordsAr(expr, lang) : cronToHuman(expr));

/** chat-core `timeUntil` in the window's language: "in 5m" / «بعد 5 د». */
export function untilWords(ts: number | undefined, now = Date.now(), lang: string = getLocale()): string {
  if (lang !== 'ar') return timeUntil(ts, now);
  if (!ts) return '-';
  const s = Math.round((ts - now) / 1000);
  if (s <= 0) return t('labib.ft.rt.due');
  if (s < 60) return t('labib.ft.rt.in.s', { n: s });
  const m = Math.round(s / 60);
  if (m < 60) return t('labib.ft.rt.in.m', { n: m });
  const h = Math.round(m / 60);
  if (h < 48) return t('labib.ft.rt.in.h', { n: h });
  return new Date(ts).toLocaleString(AR, { weekday: 'long', hour: 'numeric', minute: '2-digit', ...clockHours() });
}

/** A routine row's second line: "Next in 5m · Last 2h ago · Notifies you" / «التشغيل التالي بعد 5 د · …». */
export function routineLineWords(
  r: { enabled: boolean; nextRunAt?: number; lastRunAt?: number; deliverTo: string },
  now: number,
  lang: string = getLocale(),
): string {
  const last = agoWords(r.lastRunAt, now, lang);
  return [
    r.enabled ? t('labib.ft.rt.next', { when: untilWords(r.nextRunAt, now, lang) }) : t('labib.ft.rt.paused'),
    last ? t('labib.ft.rt.last', { when: last }) : t('labib.ft.rt.lastNever'),
    t(r.deliverTo === 'notify' ? 'labib.ft.rt.notifies' : 'labib.ft.rt.staysInChat'),
  ].join(' · ');
}

/** The examples in the empty Routines tab. */
export const routineExamples = (): string[] => [t('labib.ft.rt.example1'), t('labib.ft.rt.example2'), t('labib.ft.rt.example3')];
