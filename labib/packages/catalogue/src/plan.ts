/**
 * A ready agent's routines and apps as lines (`when: weekly sun 09:00`, `apps: site:x.com, gmail`): reading and writing
 * them, the cron schedule a routine becomes on hire (AppuBot's `routines.create` takes 5-field cron), and when a routine
 * was last due (the health check's "hasn't run when due"). Pure: no clock is read here, every caller passes its `now`.
 */
import * as L from './limits';
import { WEEKDAYS, type RoutineWhen, type Weekday } from './types';

export class WhenLineError extends Error {}

const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;

function timeOf(v: string | undefined): string {
  if (v === undefined || !TIME.test(v)) throw new WhenLineError(`${JSON.stringify(v ?? '')} is not a time (HH:MM, 00:00 to 23:59)`);
  return v;
}

/** Reads a `when:` value; throws `WhenLineError` naming what is wrong. */
export function parseWhen(line: string): RoutineWhen {
  const w = line.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const [kind, a, b] = w;
  const arity = (n: number) => { if (w.length !== n) throw new WhenLineError(`"${kind}" takes ${n - 1 === 0 ? 'nothing after it' : `${n - 1} more word${n - 1 === 1 ? '' : 's'}`}`); };
  switch (kind) {
    case 'daily': arity(2); return { kind, time: timeOf(a) };
    case 'workdays': arity(2); return { kind, time: timeOf(a) };
    case 'weekly': {
      arity(3);
      if (!(WEEKDAYS as readonly string[]).includes(a!)) throw new WhenLineError(`${JSON.stringify(a)} is not a day (${WEEKDAYS.join(', ')})`);
      return { kind, day: a as Weekday, time: timeOf(b) };
    }
    case 'monthly': {
      arity(3);
      const day = /^\d{1,2}$/.test(a!) ? Number(a) : NaN;
      if (!(day >= 1 && day <= 28)) throw new WhenLineError('a monthly routine runs on a day from 1 to 28');
      return { kind, day, time: timeOf(b) };
    }
    case 'every': {
      arity(2);
      const m = /^(\d{1,2})h$/.exec(a!);
      const hours = m ? Number(m[1]) : NaN;
      if (!(hours >= 1 && hours <= L.EVERY_HOURS_MAX)) throw new WhenLineError(`"every" takes 1h to ${L.EVERY_HOURS_MAX}h`);
      return { kind, hours };
    }
    case 'request': arity(1); return { kind };
    default:
      throw new WhenLineError(`${JSON.stringify(kind ?? '')} is not a schedule (daily, workdays, weekly, monthly, every, request)`);
  }
}

/** The `when:` value of a routine (what `parseWhen` reads back). */
export function writeWhen(w: RoutineWhen): string {
  switch (w.kind) {
    case 'daily': case 'workdays': return `${w.kind} ${w.time}`;
    case 'weekly': return `weekly ${w.day} ${w.time}`;
    case 'monthly': return `monthly ${w.day} ${w.time}`;
    case 'every': return `every ${w.hours}h`;
    case 'request': return 'request';
  }
}

const hm = (time: string): [number, number] => {
  const m = TIME.exec(time);
  if (!m) throw new WhenLineError(`${JSON.stringify(time)} is not a time`);
  return [Number(m[1]), Number(m[2])];
};

/** The cron schedule a routine is created with (minute hour day month weekday); `request` has none. */
export function cronOf(w: RoutineWhen): string | undefined {
  switch (w.kind) {
    case 'daily': { const [h, m] = hm(w.time); return `${m} ${h} * * *`; }
    // Sunday to Thursday: the Saudi work week
    case 'workdays': { const [h, m] = hm(w.time); return `${m} ${h} * * 0-4`; }
    case 'weekly': { const [h, m] = hm(w.time); return `${m} ${h} * * ${WEEKDAYS.indexOf(w.day)}`; }
    case 'monthly': { const [h, m] = hm(w.time); return `${m} ${h} ${w.day} * *`; }
    case 'every': return `0 */${w.hours} * * *`;
    case 'request': return undefined;
  }
}

const pad = (n: number): string => String(n).padStart(2, '0');

/** A cron schedule read back as a routine's `when`, for the shapes `cronOf` writes; anything else: undefined. */
export function whenOfCron(cron: string): RoutineWhen | undefined {
  const f = cron.trim().split(/\s+/);
  if (f.length !== 5) return undefined;
  const [mi, ho, dom, mon, dow] = f as [string, string, string, string, string];
  const every = /^\*\/(\d{1,2})$/.exec(ho);
  if (mi === '0' && every && dom === '*' && mon === '*' && dow === '*') {
    const hours = Number(every[1]);
    return hours >= 1 && hours <= L.EVERY_HOURS_MAX ? { kind: 'every', hours } : undefined;
  }
  if (!/^\d{1,2}$/.test(mi) || !/^\d{1,2}$/.test(ho) || mon !== '*') return undefined;
  const m = Number(mi);
  const h = Number(ho);
  if (m > 59 || h > 23) return undefined;
  const time = `${pad(h)}:${pad(m)}`;
  if (dom === '*' && dow === '*') return { kind: 'daily', time };
  if (dom === '*' && dow === '0-4') return { kind: 'workdays', time };
  if (dom === '*' && /^[0-6]$/.test(dow)) return { kind: 'weekly', day: WEEKDAYS[Number(dow)]!, time };
  if (dow === '*' && /^\d{1,2}$/.test(dom) && Number(dom) >= 1 && Number(dom) <= 28) return { kind: 'monthly', day: Number(dom), time };
  return undefined;
}

/**
 * The last time before `now` a routine with this cron schedule was due, on the computer's own clock (the shapes
 * `whenOfCron` reads); undefined for any other schedule, which the health check then judges by its `nextRunAt` alone.
 */
export function lastDue(cron: string, now: number): number | undefined {
  const w = whenOfCron(cron);
  if (!w || w.kind === 'request') return undefined;
  const d = new Date(now);
  if (w.kind === 'every') {
    d.setMinutes(0, 0, 0);
    while (d.getHours() % w.hours !== 0) d.setHours(d.getHours() - 1);
    return d.getTime();
  }
  const [h, m] = hm(w.time);
  // walk back a day at a time (at most a month and a bit) to the first day the routine runs at or before now
  for (let back = 0; back <= 62; back++) {
    const at = new Date(d.getFullYear(), d.getMonth(), d.getDate() - back, h, m, 0, 0);
    if (at.getTime() > now) continue;
    const dow = at.getDay();
    const ok = w.kind === 'daily' || (w.kind === 'workdays' && dow <= 4) || (w.kind === 'weekly' && WEEKDAYS[dow] === w.day) || (w.kind === 'monthly' && at.getDate() === w.day);
    if (ok) return at.getTime();
  }
  return undefined;
}

/* ---------- apps ---------- */

/** What an agent needs connected: an app Labib's Apps connect, or a site read in the person's own signed-in browser. */
export type AppNeed = { kind: 'app'; slug: string } | { kind: 'site'; domain: string };

const SLUG = /^[a-z0-9][a-z0-9_-]{0,39}$/;
const DOMAIN = /^(?=.{3,80}$)([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/;

/** Reads one of an `apps:` line's values (`gmail`, `site:x.com`); undefined when it is neither. */
export function parseApp(v: string): AppNeed | undefined {
  const s = v.trim().toLowerCase();
  if (s.startsWith('site:')) {
    const domain = s.slice(5).replace(/^www\./, '');
    return DOMAIN.test(domain) ? { kind: 'site', domain } : undefined;
  }
  return SLUG.test(s) ? { kind: 'app', slug: s } : undefined;
}

/** The value an `apps:` line holds for a need (what `parseApp` reads back). */
export const writeApp = (a: AppNeed): string => (a.kind === 'site' ? `site:${a.domain}` : a.slug);
