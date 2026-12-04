/**
 * LABIB: a routine's schedule and times in the window's language (labib.ft.cron.*, labib.ft.rt.*). English is
 * chat-core's own (`cronToHuman`, `timeUntil`) word for word; Arabic says the same shapes, with Latin digits.
 */
import { clockHours, cronToHuman, getLocale, t, timeUntil, tn } from '@appubot/chat-core';
import { agoWords, iso, listWords } from '@labib/ui/appWords';

const AR = 'ar-SA-u-nu-latn';

/** "9:00 ص" */
function timeAr(h: string, m: string): string {
  const hh = Number(h);
  const mm = Number(m);
  if (!Number.isFinite(hh) || !Number.isFinite(mm)) return `${h}:${m}`;
  return new Date(2000, 0, 1, hh, mm).toLocaleTimeString(AR, { hour: 'numeric', minute: '2-digit', ...clockHours() });
}

/** chat-core `cronToHuman` in the window's language: "Weekdays at 9:00 AM" / «من الاثنين إلى الجمعة الساعة 9:00 ص». */
export function cronWords(expr: string, lang: string = getLocale()): string {
  if (lang !== 'ar') return cronToHuman(expr);
  const f = expr.trim().split(/\s+/);
  if (f.length === 6) f.shift();
  if (f.length !== 5) return iso(expr, lang);
  const [min, hour, dom, mon, dow] = f as [string, string, string, string, string];
  const num = /^\d+$/;
  const anyDay = dom === '*' && mon === '*' && dow === '*';
  if (min === '*' && hour === '*' && anyDay) return t('labib.ft.cron.everyMinute');
  const everyMin = /^\*\/(\d+)$/.exec(min);
  if (everyMin && hour === '*' && anyDay) return tn('labib.ft.cron.everyMinutes', Number(everyMin[1]));
  if (num.test(min) && hour === '*' && anyDay) return min === '0' ? t('labib.ft.cron.everyHour') : t('labib.ft.cron.everyHourAt', { minute: min.padStart(2, '0') });
  const everyHour = /^\*\/(\d+)$/.exec(hour);
  if (num.test(min) && everyHour && anyDay) return tn('labib.ft.cron.everyHours', Number(everyHour[1]));
  if (num.test(min) && num.test(hour) && mon === '*') {
    const time = timeAr(hour, min);
    if (dom === '*' && dow === '*') return t('labib.ft.cron.daily', { time });
    if (dom === '*' && (dow === '1-5' || dow === 'MON-FRI')) return t('labib.ft.cron.weekdays', { time });
    if (dom === '*' && (dow === '0,6' || dow === '6,0' || dow === 'SAT,SUN')) return t('labib.ft.cron.weekends', { time });
    if (dom === '*' && /^\d$/.test(dow)) return t('labib.ft.cron.weekly', { day: t(`labib.ft.day.${Number(dow) % 7}`), time });
    if (dom === '*' && /^[\d,-]+$/.test(dow)) {
      const days = new Set<number>();
      for (const part of dow.split(',')) {
        const r = /^(\d)-(\d)$/.exec(part);
        if (r) for (let d = Number(r[1]); d <= Number(r[2]); d++) days.add(d % 7);
        else if (/^\d$/.test(part)) days.add(Number(part) % 7);
      }
      const names = [...days].sort((a, b) => a - b).map((d) => t(`labib.ft.dayShort.${d}`));
      if (names.length > 1) return t('labib.ft.cron.days', { days: listWords(names, 'and', lang), time });
    }
    if (num.test(dom) && dow === '*') return t('labib.ft.cron.monthly', { day: dom, time });
  }
  return iso(expr, lang);
}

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
