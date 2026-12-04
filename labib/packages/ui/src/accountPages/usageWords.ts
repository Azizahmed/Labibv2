/**
 * Settings › Usage's numbers and limits in the interface's language. AppuBot's helpers (chat-core `limits.ts`,
 * `usage.ts`) are English only and shared with the phone, so English goes through them unchanged and Arabic is said
 * here: Latin digits, durations as "3 س 10 د", times and dates in `ar-SA-u-nu-latn`, every number set apart.
 */
import {
  USAGE_RANGES, backInText, clockHours, extraUsageText, formatResetDuration, getLocale, limitLeftText,
  limitsSourcesText, limitsStatusText, resetText, t, updatedAgoText, usageSourceNames,
} from '@appubot/chat-core';
import type { ProviderLimits, UsageRange } from '@appubot/protocol';
import { iso } from './words';
import { limitsLineWords } from '../serverWords';

const isAr = (): boolean => getLocale() === 'ar';
const AR = 'ar-SA-u-nu-latn';
const DAY = 86_400_000;

/** a list in the interface's language: "A, B and C" / "A وB وC" */
export function listWords(names: readonly string[]): string {
  if (!isAr()) return names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
  return names.map(iso).join(' و');
}

/** "3 س 10 د" (Arabic) for chat-core's "3h 10m" */
function durationWords(ms: number): string {
  if (!isAr()) return formatResetDuration(ms);
  if (ms <= 0) return t('labib.usage.now');
  const mins = Math.floor(ms / 60_000);
  const hours = Math.floor(mins / 60);
  const parts = hours >= 24
    ? [`${Math.floor(hours / 24)} ي`, hours % 24 ? `${hours % 24} س` : '']
    : hours ? [`${hours} س`, mins % 60 ? `${mins % 60} د` : ''] : [`${mins} د`];
  return iso(parts.filter(Boolean).join(' '));
}

const timeAr = (ts: number): string => new Date(ts).toLocaleTimeString(AR, { hour: 'numeric', minute: '2-digit', ...clockHours() });

/** "Resets in 3h 10m · 16:40", "Resets Thu 09:00", "Resets 3 Dec"; '' unknown */
export function resetWords(resetsAt: number | undefined, now = Date.now()): string {
  if (!isAr()) return resetText(resetsAt, now);
  if (!resetsAt) return '';
  const diff = resetsAt - now;
  if (diff <= 0) return t('labib.usage.resetsSoon');
  if (diff < DAY) return t('labib.usage.resetsIn', { in: durationWords(diff), time: iso(timeAr(resetsAt)) });
  const when = diff < 7 * DAY
    ? new Date(resetsAt).toLocaleString(AR, { weekday: 'long', hour: 'numeric', minute: '2-digit', ...clockHours() })
    : new Date(resetsAt).toLocaleDateString(AR, { day: 'numeric', month: 'long' });
  return t('labib.usage.resetsOn', { when });
}

/** "Back in 47m", or "Used up" */
export function backInWords(backAt: number | undefined, now = Date.now()): string {
  if (!isAr()) return backInText(backAt, now);
  return backAt && backAt > now ? t('labib.usage.backIn', { in: durationWords(backAt - now) }) : t('labib.usage.usedUp');
}

/** "62% left" */
export const leftWords = (left: number): string => (isAr() ? t('labib.usage.left', { pct: iso(`${Math.round(left)}%`) }) : limitLeftText(left));

/** a window's label ("5-hour", "Week · Opus") with the window's own part in Arabic and the model names kept */
export function windowLabelWords(label: string): string {
  if (!isAr()) return label;
  const [head = '', ...rest] = label.split(' · ');
  const n = /^(\d+)-(day|hour|min)$/.exec(head);
  const word = head === 'Day' ? t('labib.usage.window.day') : head === 'Week' ? t('labib.usage.window.week')
    : head === 'Month' ? t('labib.usage.window.month') : head === 'Limit' ? t('labib.usage.window.limit')
    : n ? t(`labib.usage.window.n${n[2]}`, { n: n[1]! }) : head;
  return [word, ...rest.map(iso)].join(' · ');
}

/** which models a window counts: "Every model", "Other models", or their names as they are */
export function windowModelsWords(text: string): string {
  if (!isAr()) return text;
  if (text === 'Every model') return t('labib.usage.models.every');
  if (text === 'Other models') return t('labib.usage.models.other');
  if (text === 'Every other model') return t('labib.usage.models.everyOther');
  return iso(text);
}

/** "updated 2 min ago" (lower case, inside a line) */
export function updatedAgoWords(updatedAt: number, now = Date.now()): string {
  if (!isAr()) return updatedAgoText(updatedAt, now);
  const s = Math.max(0, Math.round((now - updatedAt) / 1000));
  if (s < 60) return t('labib.usage.updated.now');
  const m = Math.round(s / 60);
  if (m < 60) return t('labib.usage.updated.min', { n: m });
  const h = Math.round(m / 60);
  return h < 24 ? t('labib.usage.updated.hours', { n: h }) : t('labib.usage.updated.days', { n: Math.round(h / 24) });
}

/** the card's status line */
/**
 * A limits line the core wrote ("Your own providers: no plan limits"), in the window's language: in Arabic its own
 * Arabic when Labib knows it (serverWords), else the English set apart.
 */
export function limitsMessageWords(message: string): string {
  if (!isAr()) return message;
  const ar = limitsLineWords(message, 'ar');
  return ar === message ? iso(message) : ar;
}

export function limitsStatusWords(l: ProviderLimits, now = Date.now()): string {
  if (!isAr()) return limitsStatusText(l, now);
  switch (l.status) {
    case 'ok': return updatedAgoWords(l.updatedAt, now);
    case 'live': return t('labib.usage.status.live');
    // the core's own line, said in Arabic when Labib knows it (serverWords), else kept whole as it came
    case 'error': return l.message ? t('labib.usage.status.errorWhy', { why: limitsMessageWords(l.message) }) : t('labib.usage.status.error');
    case 'unavailable': return l.message ? limitsMessageWords(l.message) : t('labib.usage.status.none');
    case 'signed_out': return t('labib.usage.status.signedOut');
  }
}

/** "Read from Claude and ChatGPT with your own sign-in." */
export function limitsSourcesWords(limits: readonly ProviderLimits[]): string {
  const en = limitsSourcesText(limits);
  if (!isAr()) return en;
  const m = /^Read from (.+) with your own sign-in\.$/.exec(en);
  // chat-core says "the agents" when no source answered
  if (!m || m[1] === 'the agents') return t('labib.usage.sources.agents');
  const names = m[1]!.split(/, | and /).map((n) => (n === 'your plan' ? t('labib.usage.sources.plan') : n));
  return t('labib.usage.sources', { names: listWords(names) });
}

/** "$12.40 of $50 this month", "$12.40 this month", "On", "Off" */
export function extraUsageWords(extra: NonNullable<ProviderLimits['extra']>): string {
  if (!isAr()) return extraUsageText(extra);
  const money = (n: number) => iso(`$${Number.isInteger(n) ? n : n.toFixed(2)}`);
  if (extra.usedUsd !== undefined && extra.limitUsd !== undefined) return t('labib.usage.extra.of', { used: money(extra.usedUsd), limit: money(extra.limitUsd) });
  if (extra.usedUsd !== undefined) return t('labib.usage.extra.used', { used: money(extra.usedUsd) });
  return t(extra.enabled ? 'labib.usage.on' : 'labib.usage.off');
}

/** the range switch's label and the phrase ("in the last 7 days") */
export function rangeWords(id: UsageRange): { label: string; phrase: string } {
  const r = USAGE_RANGES.find((x) => x.id === id);
  if (!isAr()) return { label: r?.label ?? id, phrase: r?.phrase ?? '' };
  return { label: t(`labib.usage.range.${id}`), phrase: t(`labib.usage.rangePhrase.${id}`) };
}

/** "Claude Code, Codex and Grok" from what a summary read */
export const sourceNamesWords = (sources: readonly { name: string }[]): string => {
  if (!isAr()) return usageSourceNames(sources);
  return listWords([...new Set(sources.map((s) => s.name.split(' · ')[0]!.trim()).filter(Boolean))]);
};

/** dates and hours on the chart and the activity grid: the interface's language, Latin digits in Arabic */
export const usageLocale = (fallback: string | undefined): string | undefined => (isAr() ? `${AR}-ca-gregory` : fallback);

