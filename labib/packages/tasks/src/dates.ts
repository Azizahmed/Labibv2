/** Days for My tasks: a task's dates are the day alone (YYYY-MM-DD), read in the computer's own time zone. */
import type { Task } from '@appubot/protocol';

const pad = (n: number): string => String(n).padStart(2, '0');

/** the day `d` falls on where this runs, as YYYY-MM-DD */
export function dayKey(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** YYYY-MM-DD as a local date at noon (clear of daylight-saving edges) */
export function fromDayKey(key: string): Date {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y!, (m ?? 1) - 1, d ?? 1, 12);
}

export function addDays(key: string, n: number): string {
  const d = fromDayKey(key);
  d.setDate(d.getDate() + n);
  return dayKey(d);
}

/** an open task of the person's that is due today or before (the rail's badge, the only reminder for now: decision 3) */
export function isDueNow(t: Task, today: string): boolean {
  return t.status !== 'done' && t.review !== 'dismissed' && t.assignee.kind === 'person' && !!t.due && t.due <= today;
}

/** how many of these tasks are open and due today or overdue (the rail's badge) */
export function dueNowCount(items: readonly Task[], today: string): number {
  return items.reduce((n, t) => n + (isDueNow(t, today) ? 1 : 0), 0);
}

/* ------------------------------------------------------------------ times of day */

/** a due time as the protocol keeps it: HH:MM on the computer's 24-hour clock */
export const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Arabic-Indic and Persian digits to Latin */
const latinDigits = (s: string): string => s.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)).replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));

/**
 * Words that put an hour in the afternoon or evening, or in the morning, in English and Arabic. (`\b` knows only Latin
 * letters, so the Arabic single letters «م» and «ص» stand between spaces or the ends.)
 */
const AFTER = /\b(pm|p\.m\.?|afternoon|evening|tonight|night)\b|(^|\s)م(\s|$|\.)|مساء|العصر|عصر|المغرب|العشاء|الليل|ليل\u064B?ا\u064B?|بعد الظهر/u;
const BEFORE = /\b(am|a\.m\.?|morning)\b|(^|\s)ص(\s|$|\.)|صباح|الفجر|فجر|الضحى/u;
const NOON = /\bnoon\b|الظهر|ظهر/u;
const NIGHT = /\bnight\b|الليل|ليل/u;

/**
 * A time of day as people write it, to HH:MM: "17:00", "5 pm", "5:30 p.m.", "17h", "noon", "midnight", «٥ العصر»,
 * «5:30 م», «الساعة 9 صباحا», «12 الظهر». With no morning or evening word the hour is read on a 24-hour clock ("5" is
 * 05:00). null when it isn't a time.
 */
export function parseTime(input: string): string | null {
  const s = latinDigits(input.trim().toLowerCase()).replace(/\s+/g, ' ');
  if (!s) return null;
  if (/\bmidnight\b|منتصف الليل/u.test(s)) return '00:00';
  if (/^(noon|midday|الظهر|الظهيرة)$/u.test(s)) return '12:00';
  const m = s.match(/(\d{1,2})(?:\s*[:.٫]\s*(\d{2}))?(?:\s*h\b)?/u);
  if (!m) return null;
  let h = Number(m[1]);
  const min = m[2] === undefined ? 0 : Number(m[2]);
  if (h > 23 || min > 59) return null;
  // the rest of the words, without the number, say which half of the day
  const words = s.replace(m[0], ' ');
  if (AFTER.test(words)) {
    if (h > 12) return null;
    // "12 at night" is midnight; any other hour moves to the afternoon or evening
    if (h === 12) h = NIGHT.test(words) ? 0 : 12;
    else h += 12;
  } else if (BEFORE.test(words)) {
    if (h > 12) return null;
    if (h === 12) h = 0;
  } else if (NOON.test(words)) {
    // around noon: 12 is noon, 1 to 5 the early afternoon
    if (h >= 1 && h <= 5) h += 12;
  }
  return `${pad(h)}:${pad(min)}`;
}

/** HH:MM as minutes after midnight */
export const minutesOf = (time: string): number => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

/** minutes after midnight as HH:MM (wrapping past midnight) */
export const timeOf = (minutes: number): string => {
  const m = ((Math.round(minutes) % 1440) + 1440) % 1440;
  return `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
};

/** the length between a start and an end time in minutes (an end before the start runs past midnight); null when equal */
export function lengthBetween(start: string, end: string): number | null {
  const d = (minutesOf(end) - minutesOf(start) + 1440) % 1440;
  return d === 0 ? null : d;
}

/**
 * A time for a person to read: "5:00 PM" in English, «5:00 م» in Arabic (Latin digits), or on a 24-hour clock
 * ("17:00") when the person chose one.
 */
export function timeWords(time: string, lang: 'en' | 'ar', clock: '12h' | '24h' = '12h'): string {
  const total = minutesOf(time);
  const h = Math.floor(total / 60);
  const mm = pad(total % 60);
  if (clock === '24h') return `${pad(h)}:${mm}`;
  const h12 = h % 12 === 0 ? 12 : h % 12;
  const pm = h >= 12;
  return lang === 'ar' ? `${h12}:${mm} ${pm ? 'م' : 'ص'}` : `${h12}:${mm} ${pm ? 'PM' : 'AM'}`;
}

/** a meeting's length for a person to read: "30 min", "1 h", "1 h 30 min" («30 د», «1 س», «1 س 30 د») */
export function durationWords(minutes: number, lang: 'en' | 'ar'): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  const [hu, mu] = lang === 'ar' ? ['س', 'د'] : ['h', 'min'];
  return [h ? `${h} ${hu}` : '', m ? `${m} ${mu}` : ''].filter(Boolean).join(' ');
}
