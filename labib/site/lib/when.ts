/** When a ready task runs, in words: the catalogue's own line (`@labib/catalogue` `parseWhen`), said as the app says it. */
import { t, tn, type Key, type Lang } from './strings';

export function whenWords(lang: Lang, line: string): string {
  const [kind, a, b] = line.trim().split(/\s+/);
  if (kind === 'request') return t(lang, 'when.request');
  if (kind === 'daily' && a) return t(lang, 'when.daily', { time: a });
  if (kind === 'workdays' && a) return t(lang, 'when.workdays', { time: a });
  if (kind === 'weekly' && a && b) return t(lang, 'when.weekly', { day: t(lang, `when.day.${a}` as Key), time: b });
  if (kind === 'monthly' && a && b) return t(lang, 'when.monthly', { day: a, time: b });
  const hours = kind === 'every' ? /^(\d+)h$/.exec(a ?? '')?.[1] : undefined;
  if (hours) return tn(lang, 'when.every', Number(hours));
  throw new Error(`a ready task's time this site has no words for: ${line}`);
}
