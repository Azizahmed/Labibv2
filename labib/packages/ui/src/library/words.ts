/**
 * A ready agent's parts in the person's words: a routine's schedule ("Every day at 07:00"), and an app or site by its
 * name ("Gmail", "X in your browser"). Times stay 24-hour with Latin digits in both languages, as the rest of Labib.
 */
import { t, tn } from '@appubot/chat-core';
import { parseApp, type RoutineWhen } from '@labib/catalogue';

/** A schedule as a sentence. */
export function whenText(w: RoutineWhen): string {
  switch (w.kind) {
    case 'daily': return t('labib.when.daily', { time: w.time });
    case 'workdays': return t('labib.when.workdays', { time: w.time });
    case 'weekly': return t('labib.when.weekly', { day: t(`labib.when.day.${w.day}`), time: w.time });
    case 'monthly': return t('labib.when.monthly', { day: w.day, time: w.time });
    case 'every': return tn('labib.when.every', w.hours);
    case 'request': return t('labib.when.request');
  }
}

/** A string key's text, or undefined when there is none (t() hands the key back). */
const known = (key: string): string | undefined => { const s = t(key); return s === key ? undefined : s; };

/** An app's or a site's own name: Labib's words for the common ones, else its slug or domain as written. */
export function appName(app: string): string {
  const need = parseApp(app);
  if (!need) return app;
  if (need.kind === 'site') return known(`labib.app.site.${need.domain}`) ?? need.domain;
  return known(`labib.app.name.${need.slug}`) ?? need.slug.replace(/_direct$/, '').replace(/^./, (c) => c.toUpperCase());
}

/** How an app reads in a list: an app by its name, a site as "<name> in your browser". */
export const appLabel = (app: string): string => (app.startsWith('site:') ? t('labib.app.site', { name: appName(app) }) : appName(app));

export const isSite = (app: string): boolean => parseApp(app)?.kind === 'site';
