/**
 * A bot's cards (`component` parts, `show_component`) on the phone: the same logic as the desktop's drawing
 * (labib/packages/ui/src/genui), here without React or the DOM so it is tested in Node. The cards' rules are
 * @labib/genui's own: the props are checked with `checkProps`, what the person does is an event `UiEventSchema` takes,
 * and the card it makes on the computer is `cardAfterEvent`'s, which the phone also uses to show a tick at once.
 */
import {
  cardAfterEvent, checkProps, invoiceTotals, UiEventSchema,
  type ChartProps, type ComponentPart, type InvoiceProps, type TasksProps, type UiEvent,
} from '@labib/genui';
import type { Part } from '@appubot/protocol';
import { localeTag } from './i18n';
import { textDir } from './theme';

export type CardPart = Extract<Part, { type: 'component' }>;
export type Lang = 'ar' | 'en';

/** How a card draws now: still being made, failed, a kind this version knows, or one it doesn't (its words instead). */
export type CardView =
  | { state: 'loading'; message?: string }
  | { state: 'error'; message?: string }
  | { state: 'ready'; kind: string; props: Record<string, unknown> }
  | { state: 'unknown'; text: string };

/** Checked again here: a card from a newer Labib (a kind or a prop this version doesn't know) shows in words instead. */
export function cardView(part: Pick<CardPart, 'status' | 'kind' | 'props' | 'message' | 'text'>): CardView {
  if (part.status === 'loading') return { state: 'loading', ...(part.message ? { message: part.message } : {}) };
  if (part.status === 'error') return { state: 'error', ...(part.message ? { message: part.message } : {}) };
  const c = checkProps(part.kind, part.props);
  return c.ok ? { state: 'ready', kind: part.kind, props: c.props } : { state: 'unknown', text: part.text };
}

/** The card's heading: its own title, else its props'. */
export function cardTitle(part: Pick<CardPart, 'title' | 'props'>): { title?: string; subtitle?: string } {
  const title = part.title ?? (typeof part.props.title === 'string' ? part.props.title : undefined);
  const subtitle = typeof part.props.subtitle === 'string' ? part.props.subtitle : undefined;
  return { ...(title ? { title } : {}), ...(subtitle ? { subtitle } : {}) };
}

/** A piece of text's direction by its first letter (Arabic in an English card, and the other way round). */
export const dirOf = textDir;

/* ---------- events ---------- */

/** The events a card sends (`chat.ui`), each checked against @labib/genui's schema so nothing goes that the computer would refuse. */
export const cardEvents = {
  toggle: (item: string, done: boolean): UiEvent => UiEventSchema.parse({ type: 'toggle', item, done }),
  add: (text: string): UiEvent => UiEventSchema.parse({ type: 'add', text }),
  remove: (item: string): UiEvent => UiEventSchema.parse({ type: 'remove', item }),
  /** a card's own button, or one on an item */
  action: (action: string, item?: string): UiEvent => UiEventSchema.parse({ type: 'action', action, ...(item ? { item } : {}) }),
  /** the first screen for a new app, or (none given) the bot's own pick, in the person's words */
  choose: (item: string | undefined, userMessage: string): UiEvent => UiEventSchema.parse({ type: 'action', action: item ? 'choose' : 'any', ...(item ? { item } : {}), userMessage }),
  /** a declarative card's button: its event's name and context, the component that sent it, the button's words */
  uiAction: (o: { name: string; context?: Record<string, unknown>; source?: string; label?: string; userMessage?: string }): UiEvent =>
    UiEventSchema.parse({
      type: 'action', action: o.name,
      ...(o.context && Object.keys(o.context).length ? { context: o.context } : {}),
      ...(o.source ? { source: o.source } : {}),
      ...(o.label ? { label: o.label.slice(0, 120) } : {}),
      ...(o.userMessage ? { userMessage: o.userMessage.slice(0, 500) } : {}),
    }),
  /** a declarative card's input: its data model at `path` */
  input: (path: string, value: unknown): UiEvent => UiEventSchema.parse({ type: 'input', path, value }),
};

/** What `chat.ui` takes for an event on a card. */
export function cardCall(threadId: string, messageId: string, part: Pick<CardPart, 'id'>, ev: UiEvent): { threadId: string; messageId: string; componentId: string; event: Record<string, unknown> } {
  return { threadId, messageId, componentId: part.id, event: ev as Record<string, unknown> };
}

/**
 * The card as the computer will make it after the event, to show at once (a tick, an added item, a typed value) while
 * the call goes; the computer's own copy replaces it when it comes. A button press is never shown ahead: it starts
 * a turn, and the card only remembers it. Null when the event doesn't fit (the computer will say why).
 */
export function cardAhead(part: CardPart, ev: UiEvent): CardPart | null {
  if (ev.type === 'action') return null;
  try {
    return cardAfterEvent(part as unknown as ComponentPart, ev).part as unknown as CardPart;
  } catch {
    return null;
  }
}

/** The button pressed last on a card (shown as picked), when it is this one. */
export function isPicked(part: Pick<CardPart, 'picks'>, action: string, item?: string): boolean {
  const last = part.picks?.at(-1);
  return !!last && last.action === action && last.item === item;
}

/* ---------- tasks ---------- */

export function taskProgress(items: readonly Pick<TasksProps['items'][number], 'done'>[]): { done: number; total: number; ratio: number } {
  const done = items.filter((i) => i.done).length;
  return { done, total: items.length, ratio: items.length ? done / items.length : 0 };
}

/* ---------- numbers ---------- */

/** Numbers in the interface's language, Latin digits in both (Saudi apps' own habit). */
export function numberFormat(lang: Lang, o: Intl.NumberFormatOptions = {}): Intl.NumberFormat {
  try { return new Intl.NumberFormat(localeTag(lang), o); } catch { return new Intl.NumberFormat('en', o); }
}

/** A table cell or an amount, by its column's format (the desktop's `formatValue`). */
export function formatValue(v: unknown, lang: Lang, format = 'text', currency?: string): string {
  if (v === null || v === undefined || v === '') return '';
  if (typeof v === 'boolean') return v ? '✓' : '—';
  const n = typeof v === 'number' ? v : format !== 'text' && format !== 'date' && /^-?\d+(\.\d+)?$/.test(String(v).trim()) ? Number(v) : NaN;
  try {
    if (format === 'currency' && Number.isFinite(n)) return numberFormat(lang, { style: 'currency', currency: currency ?? 'SAR', maximumFractionDigits: 2, minimumFractionDigits: 2 }).format(n);
    if (format === 'percent' && Number.isFinite(n)) return numberFormat(lang, { style: 'percent', maximumFractionDigits: 1 }).format(n / 100);
    if ((format === 'number' || typeof v === 'number') && Number.isFinite(n)) return numberFormat(lang, { maximumFractionDigits: 2 }).format(n);
    if (format === 'date') {
      const d = new Date(String(v));
      if (!Number.isNaN(d.getTime()) && /\d{4}-\d{2}-\d{2}/.test(String(v))) return new Intl.DateTimeFormat(localeTag(lang), { dateStyle: 'medium' }).format(d);
    }
  } catch { /* the words as given */ }
  return String(v);
}

export const isNumericFormat = (f: string | undefined): boolean => f === 'number' || f === 'currency' || f === 'percent';

/** A stat's change: its arrow, and whether the move is good news (costs going down are). */
export function statTrend(s: { trend?: 'up' | 'down' | 'flat'; good?: 'up' | 'down' }): { arrow: string; good?: boolean } {
  const arrow = s.trend === 'up' ? '↑' : s.trend === 'down' ? '↓' : s.trend === 'flat' ? '→' : '';
  return { arrow, ...(s.trend && s.trend !== 'flat' ? { good: s.trend === (s.good ?? 'up') } : {}) };
}

/** An invoice's lines and sums, worked out by @labib/genui's `invoiceTotals` (the bot can't get them wrong), as text. */
export function invoiceView(p: InvoiceProps, lang: Lang): {
  lines: { description: string; qty: string; price: string; amount: string }[];
  subtotal: string; discount?: string; tax?: string; total: string;
} {
  const t = invoiceTotals(p);
  const money = (n: number) => formatValue(n, lang, 'currency', p.currency);
  return {
    lines: p.lines.map((l) => ({ description: l.description, qty: formatValue(l.qty, lang, 'number'), price: money(l.unitPrice), amount: money(l.qty * l.unitPrice) })),
    subtotal: money(t.subtotal),
    ...(t.discount > 0 ? { discount: `−${money(t.discount)}` } : {}),
    ...(p.taxRate !== undefined ? { tax: money(t.tax) } : {}),
    total: money(t.total),
  };
}

/* ---------- a match's score box ---------- */

/**
 * A side's badge the phone can draw: an https picture or one the computer built in, but never an SVG. React Native's
 * `Image` draws none, and a stranger's SVG is not given to react-native-svg (a filter it can't read closes the app,
 * nativeSvg.ts). Without one the side shows its name's first letter.
 */
export function matchLogo(logo: string | undefined): string | undefined {
  if (!logo || !/^(https:\/\/|data:image\/)/i.test(logo)) return undefined;
  if (/^data:image\/svg/i.test(logo) || /\.svg(\?|#|$)/i.test(logo)) return undefined;
  return logo;
}

/** The first letter of a side's name, for the disc that stands in for a badge. */
export const matchInitial = (name: string): string => [...name.trim()][0] ?? '';

/* ---------- charts ---------- */

/** Round tick steps (1, 2, 2.5, 5 × 10ⁿ) from the low to the high value, zero always on the axis (the desktop's `niceTicks`). */
export function niceTicks(lo: number, hi: number, count = 5): number[] {
  const min = Math.min(0, lo);
  const max = Math.max(0, hi);
  if (min === max) return [0, 1];
  const raw = (max - min) / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? 10 * mag;
  const out: number[] = [];
  for (let v = Math.floor(min / step) * step; v <= max + step * 1e-9; v += step) out.push(Math.round(v / step) * step);
  if (out[out.length - 1]! < max) out.push(out[out.length - 1]! + step);
  return out;
}

export interface ChartBox { width: number; height: number; pad: { top: number; right: number; bottom: number; left: number } }
export interface Bar { series: number; label: number; x: number; y: number; w: number; h: number }
export interface Line { series: number; d: string; area?: string; points: { x: number; y: number; label: number }[] }
export interface Slice { index: number; d: string; full?: { r: number; stroke?: number } }

export interface ChartGeometry {
  ticks: { value: number; pos: number }[];
  /** where each label's name goes along the label axis */
  labels: { index: number; pos: number; text: string }[];
  horizontal: boolean;
  bars: Bar[];
  lines: Line[];
}

/**
 * Where everything of a bar, line or area chart goes in a box (the desktop's `ChartCard`, in numbers): the value
 * axis's ticks, the labels (thinned when crowded), grouped or stacked bars (across when `horizontal`), and lines with
 * the area under them; a null value is a gap.
 */
export function chartGeometry(p: ChartProps, box: ChartBox): ChartGeometry {
  const { width: W, height: H, pad } = box;
  const n = p.labels.length;
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;
  const stacked = p.stacked && p.kind !== 'line';
  const totals = p.labels.map((_, i) => p.series.reduce((s, se) => s + Math.max(0, se.values[i] ?? 0), 0));
  const negTotals = p.labels.map((_, i) => p.series.reduce((s, se) => s + Math.min(0, se.values[i] ?? 0), 0));
  const flat = p.series.flatMap((s) => s.values.filter((v): v is number => v !== null));
  const ticks = niceTicks(stacked ? Math.min(...negTotals) : Math.min(...flat, 0), stacked ? Math.max(...totals) : Math.max(...flat, 0), 4);
  const lo = ticks[0]!;
  const hi = ticks[ticks.length - 1]!;
  const horizontal = p.kind === 'bar' && p.horizontal;
  const along = (v: number) => ((v - lo) / (hi - lo || 1)) * (horizontal ? plotW : plotH);
  const band = (horizontal ? plotH : plotW) / n;
  const every = Math.max(1, Math.ceil(n / (horizontal ? 12 : 6)));
  const lineX = (i: number) => pad.left + (n === 1 ? plotW / 2 : (i / (n - 1)) * plotW);
  const labels = p.labels.flatMap((text, i) => (i % every ? [] : [{
    index: i, text: text.length > 12 ? `${text.slice(0, 11)}…` : text,
    pos: horizontal ? pad.top + i * band + band / 2 : p.kind === 'bar' ? pad.left + i * band + band / 2 : lineX(i),
  }]));
  const tickPos = ticks.map((value) => ({ value, pos: horizontal ? pad.left + along(value) : pad.top + plotH - along(value) }));

  const bars: Bar[] = [];
  const lines: Line[] = [];
  if (p.kind === 'bar') {
    p.labels.forEach((_, i) => {
      const groups = stacked ? 1 : p.series.length;
      const inner = band * 0.72;
      const each = inner / groups;
      let up = 0;
      let down = 0;
      p.series.forEach((s, k) => {
        const v = s.values[i];
        if (v === null || v === undefined) return;
        let from: number;
        let to: number;
        if (stacked) {
          if (v >= 0) { from = up; to = up + v; up = to; } else { from = down + v; to = down; down = from; }
        } else { from = Math.min(0, v); to = Math.max(0, v); }
        const a = along(from);
        const b = along(to);
        const offset = i * band + (band - inner) / 2 + (stacked ? 0 : k * each);
        const thick = Math.max(1, (stacked ? inner : each) - (groups > 1 ? 2 : 0));
        const len = Math.max(v === 0 ? 0 : 1, b - a);
        bars.push(horizontal
          ? { series: k, label: i, x: pad.left + a, y: pad.top + offset, w: len, h: thick }
          : { series: k, label: i, x: pad.left + offset, y: pad.top + plotH - b, w: thick, h: len });
      });
    });
  } else {
    const y = (v: number) => pad.top + plotH - along(v);
    let base = p.labels.map(() => 0);
    p.series.forEach((s, k) => {
      const tops = s.values.map((v, i) => (v === null ? null : (stacked ? base[i]! : 0) + v));
      const bottoms = base;
      if (stacked) base = base.map((b, i) => b + (s.values[i] ?? 0));
      const runs: { i: number; v: number }[][] = [[]];
      tops.forEach((v, i) => { if (v === null) { if (runs[runs.length - 1]!.length) runs.push([]); } else runs[runs.length - 1]!.push({ i, v }); });
      for (const r of runs.filter((x) => x.length)) {
        const d = r.map((pt, j) => `${j ? 'L' : 'M'}${lineX(pt.i).toFixed(1)},${y(pt.v).toFixed(1)}`).join('');
        const floor = (i: number) => y(stacked ? bottoms[i]! : Math.max(lo, 0)).toFixed(1);
        const area = p.kind === 'area'
          ? `${d}L${lineX(r[r.length - 1]!.i).toFixed(1)},${floor(r[r.length - 1]!.i)}${[...r].reverse().map((pt) => `L${lineX(pt.i).toFixed(1)},${floor(pt.i)}`).join('')}Z`
          : undefined;
        lines.push({ series: k, d, ...(area ? { area } : {}), points: r.map((pt) => ({ x: lineX(pt.i), y: y(pt.v), label: pt.i })) });
      }
    });
  }
  return { ticks: tickPos, labels, horizontal, bars, lines };
}

/** A pie or donut's slices in a `size` square (one series; negative and missing values count as nothing). */
export function pieSlices(values: readonly (number | null)[], size: number, donut: boolean): { slices: Slice[]; total: number } {
  const vals = values.map((v) => Math.max(0, v ?? 0));
  const total = vals.reduce((a, b) => a + b, 0);
  const c = size / 2;
  const r = c - 2;
  const inner = donut ? r * 0.6 : 0;
  const pt = (a: number, rad: number) => `${(c + rad * Math.cos(a)).toFixed(2)},${(c + rad * Math.sin(a)).toFixed(2)}`;
  let angle = -Math.PI / 2;
  const slices: Slice[] = [];
  vals.forEach((v, index) => {
    const sweep = total ? (v / total) * Math.PI * 2 : 0;
    const a0 = angle;
    const a1 = angle + sweep;
    angle = a1;
    if (v <= 0) return;
    // a whole circle is drawn as one (an arc can't start and end at one point)
    if (sweep >= Math.PI * 2 - 1e-6) {
      slices.push({ index, d: '', full: donut ? { r: (r + inner) / 2, stroke: r - inner } : { r } });
      return;
    }
    const large = sweep > Math.PI ? 1 : 0;
    const d = donut
      ? `M${pt(a0, r)}A${r},${r} 0 ${large} 1 ${pt(a1, r)}L${pt(a1, inner)}A${inner},${inner} 0 ${large} 0 ${pt(a0, inner)}Z`
      : `M${c},${c}L${pt(a0, r)}A${r},${r} 0 ${large} 1 ${pt(a1, r)}Z`;
    slices.push({ index, d });
  });
  return { slices, total };
}

/** A share of the whole as a whole percent ("58%"). */
export const percentOf = (v: number, total: number): string => `${total ? Math.round((v / total) * 100) : 0}%`;

/** A chart's axis numbers, short ("2.5K"). */
export function shortNumber(n: number, lang: Lang): string {
  return numberFormat(lang, { maximumFractionDigits: 1, notation: 'compact' }).format(n);
}
