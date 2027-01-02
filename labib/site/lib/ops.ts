/** What the panel's records are made of, as the server says it (labib/server/src/ops), and dates and amounts as a form has them. */
export interface FieldDef { type: 'text' | 'long' | 'email' | 'phone' | 'url' | 'number' | 'date' | 'bool' | 'choice' | 'tags' | 'slug'; options?: readonly string[]; required?: boolean }
export interface KindDef { area: string; statuses: readonly string[]; over: readonly string[]; fields: Record<string, FieldDef>; person?: boolean; due?: { hours?: number }; money?: boolean }
export interface PanelMe { email: string; role: string; can: string[]; reads: string[]; writes: string[]; kinds: Record<string, KindDef> }
export interface RecordLine {
  id: string; ref: string; kind: string; status: string; title: string; accountId: string | null; assignee: string | null; dueAt: number | null; amount: number | null; data: Record<string, unknown>;
  createdBy: string; createdAt: number; updatedAt: number; closedAt: number | null; email: string | null; name: string | null; late: boolean;
}
export interface RecordEvent { id: string; at: number; by: string; kind: 'in' | 'out' | 'note' | 'change'; text: string; data: Record<string, unknown> | null }
export interface RecordPageData { record: RecordLine; events: RecordEvent[]; canWrite: boolean }
export type Call = <T>(path: string, body?: unknown, method?: string) => Promise<T>;

const RIYADH_MS = 3 * 3_600_000;
/** Riyadh's day of a moment, as a date input has it; with `time`, its minute too */
export const dayInput = (ms: unknown, time = false): string => (typeof ms === 'number' ? new Date(ms + RIYADH_MS).toISOString().slice(0, time ? 16 : 10) : '');
/** the moment a day typed in a form starts in Riyadh, or (`end`) its last minute: something due on a day isn't late that morning */
export const dayMs = (v: string, end = false): number | null => { const at = v ? Date.parse(`${v.length > 10 ? v : `${v}T${end ? '23:59' : '00:00'}`}:00Z`) - RIYADH_MS : NaN; return Number.isFinite(at) ? at : null; };
/** the smallest unit of an amount typed in riyals or dollars; null: it isn't an amount */
export const smallest = (v: string): number | null => { const n = Number(v.trim()); return v.trim() && Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : null; };

/** the days an asked-for deletion waits and can be called off (labib/server/src/services/deletion.ts; a test reads it there) */
export const DELETE_WAIT_DAYS = 14;

/** what the server won't take empty for the status picked, by the form's own names: an issued invoice has its number and amount, a running cost its amount */
export const neededNow = (kind: string, status: string): string[] => (kind === 'invoice' && status === 'issued' ? ['amount', 'f.number'] : kind === 'cost' && status === 'active' ? ['amount'] : []);

/** what a form holds: every field as an input has it */
export type FormState = Record<string, string | boolean>;
/** a moment, not only a day */
export const withTime = (field: string): boolean => field === 'startedAt';
export function formOf(def: KindDef, r?: RecordLine): FormState {
  const s: FormState = {
    title: r?.title ?? '', status: r?.status ?? def.statuses[0]!, assignee: r?.assignee ?? '', email: '', due: dayInput(r?.dueAt), amount: r?.amount == null ? '' : String(r.amount / 100),
  };
  for (const [k, f] of Object.entries(def.fields)) {
    const v = r?.data[k];
    s[`f.${k}`] = f.type === 'bool' ? v === true : f.type === 'date' ? dayInput(v, withTime(k)) : f.type === 'tags' ? (Array.isArray(v) ? v.join('، ') : '') : v == null ? (f.type === 'choice' && f.required ? f.options![0]! : '') : String(v);
  }
  return s;
}
/** what is sent of a form: only the day that was changed, so an hour the server set (72 hours to tell the authority) isn't lost */
export function bodyOf(def: KindDef, s: FormState, r?: RecordLine): Record<string, unknown> {
  const str = (k: string): string => String(s[k] ?? '').trim();
  const data: Record<string, unknown> = {};
  for (const [k, f] of Object.entries(def.fields)) {
    const v = s[`f.${k}`]!;
    if (f.type === 'bool') { data[k] = v === true; continue; }
    const text = String(v).trim();
    if (f.type === 'date' && r && text === dayInput(r.data[k], withTime(k))) continue;
    data[k] = f.type === 'tags' ? text.split(/[,،]/).map((x) => x.trim()).filter(Boolean) : !text ? null : f.type === 'number' ? Number(text) : f.type === 'date' ? dayMs(text) : text;
  }
  const due = str('due');
  return {
    title: str('title'), status: str('status'), assignee: str('assignee') || null, data,
    ...(str('email') ? { email: str('email') } : {}),
    ...(def.due && due !== dayInput(r?.dueAt) ? { dueAt: dayMs(due, true) } : {}),
    ...(def.money ? { amount: smallest(str('amount')) } : {}),
  };
}
