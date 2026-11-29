/**
 * A bot's form cards on the phone (`question` parts with a `form`: `ask_form`, the Vault's, an app's, Telegram's, and
 * the Allow cards for a routine, a bot or a goal), answered with `chat.answerForm`. The rules of a value are
 * chat-core's (`fieldProblem`, `cleanFormValues`, `initialFormValues`), the same as the desktop's FormCard; this adds
 * what a phone may do: it never takes a secret (a Vault item, a Telegram token, a password field are typed on the
 * computer), nor a file, nor connects an app (that needs the computer's browser), and it can always decline.
 *
 * Pure, and the voice call screen's too: `openForms` lists what waits on the person in a thread.
 */
import { cleanFormValues, codeLength, fieldProblem, formAnswerRows, initialFormValues, ratingMax, type FormValues } from '@appubot/chat-core';
import type { FormField, FormValue, Message, Part, QuestionForm } from '@appubot/protocol';
import type { MessageKey, Params } from './i18n';

export type QuestionPart = Extract<Part, { type: 'question' }>;
export type { FormValues };

/**
 * What the phone can do with a card:
 * - `fill`: fill it in here (a plain form, an Allow card)
 * - `pick`: a Vault card with items already saved: pick one (adding a new one is the computer's)
 * - `computer`: it needs the computer (a secret, a file, an app to connect, a Telegram token); the phone can decline it
 */
export type FormMode = { mode: 'fill' } | { mode: 'pick' } | { mode: 'computer'; why: 'secret' | 'file' | 'app' | 'telegram' | 'vault' };

export function formMode(form: QuestionForm): FormMode {
  switch (form.kind) {
    case 'vault': return form.vault?.saved.length ? { mode: 'pick' } : { mode: 'computer', why: 'vault' };
    case 'app': return { mode: 'computer', why: 'app' };
    case 'telegram': return { mode: 'computer', why: 'telegram' };
    default: break;
  }
  if (form.fields.some((f) => f.type === 'secret')) return { mode: 'computer', why: 'secret' };
  if (form.fields.some((f) => f.type === 'file' && f.required)) return { mode: 'computer', why: 'file' };
  return { mode: 'fill' };
}

/** The fields the phone shows: an optional file is left out (the phone can't pick one), and a bot card's name is in its head. */
export function phoneFields(form: QuestionForm): FormField[] {
  return form.fields.filter((f) => !(f.type === 'file' && !f.required) && !(form.kind === 'bot' && f.id === 'name'));
}

/** Whether the card says Allow / Don't allow (a routine, a bot, a goal) rather than Send / Decline. */
export const isAllowCard = (form: Pick<QuestionForm, 'kind'>): boolean => form.kind === 'routine' || form.kind === 'bot' || form.kind === 'goal';

/** The values a card starts with (what the bot filled in; toggles off). */
export const startValues = (form: QuestionForm): FormValues => initialFormValues(form.fields);

/** A field's value changed: the values with it (a multichoice's option taken in or out). */
export function withValue(values: FormValues, field: Pick<FormField, 'id' | 'type'>, value: FormValue): FormValues {
  return { ...values, [field.id]: value };
}

/** A multichoice's option, ticked or unticked. */
export function toggleChoice(current: FormValue | undefined, option: string): string[] {
  const list = Array.isArray(current) ? current : [];
  return list.includes(option) ? list.filter((x) => x !== option) : [...list, option];
}

const PROBLEMS: [RegExp, MessageKey][] = [
  [/^Required$/, 'form.problem.required'],
  [/^Not an email/, 'form.problem.email'],
  [/^Not a web address/, 'form.problem.url'],
  [/^Not a number/, 'form.problem.number'],
  [/^Not a phone/, 'form.problem.phone'],
  [/^Pick a date/, 'form.problem.date'],
  [/^Pick a time/, 'form.problem.time'],
  [/^Pick one/, 'form.problem.choice'],
  [/^Pick from the list/, 'form.problem.choice'],
  [/^1 to \d+/, 'form.problem.rating'],
  [/^Enter all \d+/, 'form.problem.code'],
];

/** What is wrong with a field's value, as the app's words (key and params), or nothing. */
export function fieldIssue(field: FormField, value: FormValue | undefined): { key: MessageKey; params?: Params } | undefined {
  const p = fieldProblem(field, value);
  if (!p) return undefined;
  const key = PROBLEMS.find(([re]) => re.test(p))?.[1] ?? 'form.problem.generic';
  if (key === 'form.problem.rating') return { key, params: { max: ratingMax(field) } };
  if (key === 'form.problem.code') return { key, params: { count: codeLength(field) } };
  return { key };
}

/** Every shown field's issue, by field id (empty: the card can be sent). */
export function formIssues(fields: readonly FormField[], values: FormValues): Record<string, { key: MessageKey; params?: Params }> {
  const out: Record<string, { key: MessageKey; params?: Params }> = {};
  for (const f of fields) {
    const issue = fieldIssue(f, values[f.id]);
    if (issue) out[f.id] = issue;
  }
  return out;
}

/** What `chat.answerForm` gets: the values cleaned to the card's fields (a bot card's name included), no secret ever. */
export function answerValues(form: QuestionForm, values: FormValues): FormValues {
  const fields = form.fields.filter((f) => f.type !== 'secret' && f.type !== 'file');
  return cleanFormValues(fields, values);
}

/** A card the turn moved past without an answer: it no longer goes anywhere. */
export const isExpired = (part: QuestionPart, message: Pick<Message, 'status'>): boolean =>
  part.answer === undefined && !part.declined && message.status !== 'streaming';

export const isAnswered = (part: QuestionPart): boolean => part.answer !== undefined || !!part.declined;

/** What an answered plain form said, as rows (secrets as dots): what the bot asked, then the person's answers. */
export const answeredRows = (part: QuestionPart): { label: string; value: string; secret: boolean }[] =>
  part.form && !part.declined ? formAnswerRows(part.form.fields, part.values ?? {}) : [];

/**
 * The forms and questions waiting on the person in a thread, newest last: for the chat and for the voice call screen,
 * which shows them over its controls so the call never has to end to answer one.
 */
export function openForms(messages: readonly Message[]): { messageId: string; part: QuestionPart }[] {
  return messages.flatMap((m) => (m.role === 'agent' && m.status === 'streaming'
    ? m.parts.flatMap((p) => (p.type === 'question' && p.form && !isAnswered(p) ? [{ messageId: m.id, part: p }] : []))
    : []));
}

/* ---------- dates and times (the phone's own pickers: no native picker needed) ---------- */

export interface DateParts { y: number; m: number; d: number }

/** `2026-11-29` as its parts (month 1–12), or null. */
export function parseDateValue(v: FormValue | undefined): DateParts | null {
  const m = typeof v === 'string' ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(v.trim()) : null;
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > daysIn(y, mo)) return null;
  return { y, m: mo, d };
}

export const dateValue = (p: DateParts): string => `${String(p.y).padStart(4, '0')}-${String(p.m).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`;
export const daysIn = (y: number, m: number): number => new Date(Date.UTC(y, m, 0)).getUTCDate();

/** The month after or before (`by` months). */
export function shiftMonth(y: number, m: number, by: number): { y: number; m: number } {
  const i = y * 12 + (m - 1) + by;
  return { y: Math.floor(i / 12), m: (i % 12) + 1 };
}

/**
 * A month's calendar as weeks of day numbers (null before the first and after the last), weeks starting on
 * `weekStart` (0 Sunday … 6 Saturday: Saudi calendars start on Sunday, as the desktop's picker does).
 */
export function monthGrid(y: number, m: number, weekStart = 0): (number | null)[][] {
  const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  const lead = (first - weekStart + 7) % 7;
  const cells: (number | null)[] = [...Array<null>(lead).fill(null), ...Array.from({ length: daysIn(y, m) }, (_, i) => i + 1)];
  while (cells.length % 7) cells.push(null);
  const weeks: (number | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

/** `14:05` as hours and minutes, or null. */
export function parseTimeValue(v: FormValue | undefined): { h: number; min: number } | null {
  const m = typeof v === 'string' ? /^(\d{1,2}):(\d{2})$/.exec(v.trim()) : null;
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  return h < 24 && min < 60 ? { h, min } : null;
}

export const timeValue = (h: number, min: number): string => `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;

/** A time moved by `minutes` (round the clock); from 09:00 when there is none yet. */
export function stepTime(v: FormValue | undefined, minutes: number): string {
  const t = parseTimeValue(v) ?? { h: 9, min: 0 };
  const total = (((t.h * 60 + t.min + minutes) % 1440) + 1440) % 1440;
  return timeValue(Math.floor(total / 60), total % 60);
}

/** A one-time code as typed: letters and digits only, no longer than the field takes. */
export const cleanCode = (field: Pick<FormField, 'max'>, typed: string): string => typed.replace(/[^A-Za-z0-9]/g, '').slice(0, codeLength(field));
