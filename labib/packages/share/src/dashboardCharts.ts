/**
 * A dashboard's charts for its public page (`dashboardPage.ts`): plain SVG text at a given size, drawn on the computer, so
 * the page needs no script. The app draws its own, moving, from the same data (apps/desktop `components/charts`); these
 * keep its series colours and its number formats. Flows (sankey) aren't drawn here: the page lists them.
 */
import type { DashboardCard } from '@appubot/protocol';
import { escapeHtml as esc } from './document';
import type { ShareLang } from './strings';

export type Chart = Extract<DashboardCard, { kind: 'chart' }>['data'];

/** a number as the app writes it: Latin digits, two decimals at most */
export const num = (v: number): string => new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(v);

/** a number in its unit: a currency code as that currency, a percent or a word after it, a currency sign before it */
export function withUnit(v: number, unit?: string, compact = false): string {
  const u = unit?.trim() ?? '';
  const short = compact && Math.abs(v) >= 10_000;
  const o: Intl.NumberFormatOptions = { notation: short ? 'compact' : 'standard', maximumFractionDigits: short ? 1 : 2 };
  if (/^[A-Z]{3}$/.test(u)) {
    try { return new Intl.NumberFormat('en-US', { ...o, style: 'currency', currency: u, minimumFractionDigits: 0 }).format(v); } catch { /* a word, then */ }
  }
  const n = new Intl.NumberFormat('en-US', o).format(v);
  if (!u) return n;
  if (u === '%') return `${n}%`;
  if (/^[^\w\s\u0600-\u06ff]$/.test(u)) return v < 0 ? `-${u}${n.slice(1)}` : `${u}${n}`;
  return `${n} ${u}`;
}

const color = (i: number): string => `var(--s${(i % 8) + 1})`;
const px = (n: number): string => String(Math.round(n * 10) / 10);
const DATE = /^\d{4}-\d{2}-\d{2}/;

/** labels that are all dates are written short, in the page's language */
function shortLabels(labels: readonly string[], lang: ShareLang): string[] {
  if (!labels.length || !labels.every((l) => DATE.test(l) && Number.isFinite(Date.parse(l)))) return [...labels];
  const span = Date.parse(labels.at(-1)!) - Date.parse(labels[0]!);
  const o: Intl.DateTimeFormatOptions = span > 400 * 86_400_000 ? { month: 'short', year: 'numeric' }
    : span < 2 * 86_400_000 && labels.some((l) => l.length > 10) ? { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' } : { day: 'numeric', month: 'short' };
  const f = new Intl.DateTimeFormat(lang === 'ar' ? 'ar-SA-u-nu-latn-ca-gregory' : 'en-GB', { ...o, ...(labels.some((l) => l.length > 10) ? {} : { timeZone: 'UTC' }) });
  return labels.map((l) => f.format(new Date(l)));
}

/** about `n` round steps covering lo to hi */
export function ticks(lo: number, hi: number, n = 4): number[] {
  if (!(hi > lo)) { const d = Math.abs(hi) || 1; return ticks(Math.min(0, lo), lo < 0 ? Math.max(0, hi) : hi === 0 ? d : hi, n); }
  const raw = (hi - lo) / n;
  const p = 10 ** Math.floor(Math.log10(raw));
  const step = ([1, 2, 2.5, 5, 10].find((m) => m * p >= raw * 0.999) ?? 10) * p;
  const out: number[] = [];
  const first = Math.floor(lo / step + 1e-9);
  const last = Math.ceil(hi / step - 1e-9);
  for (let i = first; i <= last; i++) out.push(Number((i * step).toPrecision(12)));
  return out;
}

const cut = (s: string, max: number): string => ([...s].length > max ? `${[...s].slice(0, Math.max(1, max - 1)).join('')}…` : s);
const text = (x: number, y: number, s: string, o: { anchor?: 'start' | 'middle' | 'end'; size?: number; strong?: boolean } = {}): string =>
  `<text x="${px(x)}" y="${px(y)}" font-size="${o.size ?? 11}"${o.anchor && o.anchor !== 'start' ? ` text-anchor="${o.anchor}"` : ''}${o.strong ? ' font-weight="600" fill="currentColor"' : ' fill="var(--muted)"'}>${esc(s)}</text>`;
const rect = (x: number, y: number, w: number, h: number, fill: string, tip?: string, r = 2): string =>
  `<rect x="${px(x)}" y="${px(y)}" width="${px(Math.max(0, w))}" height="${px(Math.max(0, h))}" rx="${px(Math.min(r, Math.max(0, w) / 2, Math.max(0, h) / 2))}" fill="${fill}">${tip ? `<title>${esc(tip)}</title>` : ''}</rect>`;
const line = (x1: number, y1: number, x2: number, y2: number, stroke = 'var(--border)'): string => `<line x1="${px(x1)}" y1="${px(y1)}" x2="${px(x2)}" y2="${px(y2)}" stroke="${stroke}"/>`;

/** thousands of points as the ones a screen can show: each stretch keeps its lowest and its highest */
function thin(points: [number, number][], max: number): [number, number][] {
  if (points.length <= max) return points;
  const size = Math.ceil((points.length * 2) / max);
  const out: [number, number][] = [];
  for (let i = 0; i < points.length; i += size) {
    const part = points.slice(i, i + size);
    let lo = part[0]!;
    let hi = part[0]!;
    for (const p of part) { if (p[1] < lo[1]) lo = p; if (p[1] > hi[1]) hi = p; }
    out.push(...(lo[0] <= hi[0] ? (lo === hi ? [lo] : [lo, hi]) : [hi, lo]));
  }
  return out;
}

interface Frame { x0: number; x1: number; y0: number; y1: number; y: (v: number) => number; grid: string }

/** the plot's box with its value axis at the start of the drawing */
function frame(lo: number, hi: number, W: number, H: number, unit: string | undefined): Frame {
  const steps = ticks(lo, hi, H > 200 ? 5 : 3);
  const names = steps.map((v) => withUnit(v, unit, true));
  const x0 = Math.min(W * 0.3, Math.max(...names.map(wide)) + 10);
  const [y0, y1] = [10, H - 24];
  const [min, max] = [steps[0]!, steps.at(-1)!];
  const y = (v: number) => y1 - ((v - min) / (max - min || 1)) * (y1 - y0);
  return { x0, x1: W - 6, y0, y1, y, grid: steps.map((v, i) => line(x0, y(v), W - 6, y(v)) + text(x0 - 6, y(v) + 4, names[i]!, { anchor: 'end' })).join('') };
}

/** about how wide `s` is drawn at the axis size: the page is drawn without a browser to measure it, so a little over */
const wide = (s: string): number => [...s].reduce((n, ch) => n + (/[mwMW@%]/.test(ch) ? 9.6 : /[A-Z]/.test(ch) ? 7.6 : 6.4), 0);

/** as many of the labels under the plot as fit, evenly, none past the drawing's end (`end`) */
function under(labels: readonly string[], at: (i: number) => number, W: number, H: number, end: number): string {
  if (!labels.length) return '';
  const room = Math.max(...labels.map((l) => Math.min(14, [...l].length))) * 6.6 + 10;
  const every = Math.max(1, Math.ceil((labels.length * room) / Math.max(1, W)));
  return labels.map((l, i) => {
    if (i % every) return '';
    const s = cut(l, 14);
    const half = wide(s) / 2;
    return text(Math.min(Math.max(at(i), half), end - half), H - 7, s, { anchor: 'middle' });
  }).join('');
}

function lines(c: Chart, W: number, H: number, labels: string[]): string {
  const n = Math.max(labels.length, ...c.series.map((s) => s.values.length));
  const area = c.type === 'area';
  const sums: number[] = Array(n).fill(0);
  // stacked areas sit on the ones before them
  const rows = c.series.map((s) => Array.from({ length: n }, (_, i): { v: number | null; base: number } => {
    const v = s.values[i] ?? null;
    if (!c.stacked || !area) return { v, base: 0 };
    const base = sums[i]!;
    sums[i] = base + (v ?? 0);
    return { v: v === null ? null : base + v, base };
  }));
  const all = rows.flatMap((r) => r.flatMap((p) => (p.v === null ? [] : [p.v])));
  if (!all.length) return '';
  const lo = all.reduce((a, b) => Math.min(a, b));
  const hi = all.reduce((a, b) => Math.max(a, b));
  // an area is read from zero; a line may start nearer its values
  const f = frame(area || (lo >= 0 && lo < hi * 0.5) ? Math.min(0, lo) : lo, Math.max(area ? 0 : lo, hi), W, H, c.unit);
  const x = (i: number) => (n < 2 ? (f.x0 + f.x1) / 2 : f.x0 + (i / (n - 1)) * (f.x1 - f.x0));
  const body = rows.map((r, si) => {
    const runs: { i: number; v: number; base: number }[][] = [[]];
    r.forEach((p, i) => { if (p.v === null) runs.push([]); else runs.at(-1)!.push({ i, v: p.v, base: p.base }); });
    return runs.filter((run) => run.length).map((run) => {
      const top = thin(run.map((p): [number, number] => [x(p.i), f.y(p.v)]), 500);
      const path = top.map(([a, b], i) => `${i ? 'L' : 'M'}${px(a)} ${px(b)}`).join('');
      const foot = area ? thin(run.map((p): [number, number] => [x(p.i), f.y(p.base)]), 500).reverse() : [];
      return (area ? `<path d="${path}${foot.map(([a, b]) => `L${px(a)} ${px(b)}`).join('')}Z" fill="${color(si)}" fill-opacity=".22"/>` : '')
        + (run.length === 1 ? `<circle cx="${px(top[0]![0])}" cy="${px(top[0]![1])}" r="3" fill="${color(si)}"/>` : `<path d="${path}" fill="none" stroke="${color(si)}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`);
    }).join('');
  }).join('');
  return f.grid + body + under(labels, x, f.x1 - f.x0, H, W);
}

function bars(c: Chart, W: number, H: number, labels: string[]): string {
  const n = Math.max(labels.length, ...c.series.map((s) => s.values.length));
  const value = (si: number, i: number) => c.series[si]!.values[i] ?? 0;
  const each = Array.from({ length: n }, (_, i) => c.series.map((_s, si) => value(si, i)));
  const ups = each.map((vs) => (c.stacked ? vs.filter((v) => v > 0).reduce((a, b) => a + b, 0) : Math.max(0, ...vs)));
  const downs = each.map((vs) => (c.stacked ? vs.filter((v) => v < 0).reduce((a, b) => a + b, 0) : Math.min(0, ...vs)));
  const hi = ups.reduce((a, b) => Math.max(a, b), 0);
  const lo = downs.reduce((a, b) => Math.min(a, b), 0);
  const tip = (si: number, i: number) => `${labels[i] ?? ''} · ${c.series[si]!.name}: ${withUnit(value(si, i), c.unit)}`;
  const lanes = c.stacked ? 1 : c.series.length;
  /** each bar as where it starts and ends in value, and its lane */
  const parts = (i: number) => {
    let up = 0;
    let down = 0;
    return c.series.map((_s, si) => {
      const v = value(si, i);
      if (!c.stacked) return { from: 0, to: v, lane: si };
      const from = v < 0 ? down : up;
      if (v < 0) down += v; else up += v;
      return { from, to: from + v, lane: 0 };
    });
  };
  if (c.horizontal) {
    const steps = ticks(lo, hi, W > 400 ? 5 : 3);
    const x0 = Math.min(W * 0.36, Math.max(0, ...labels.map((l) => wide(cut(l, 20)))) + 10);
    const [min, max] = [steps[0]!, steps.at(-1)!];
    const x = (v: number) => x0 + ((v - min) / (max - min || 1)) * (W - 26 - x0);
    const row = Math.max(14, (H - 28) / Math.max(1, n));
    const tall = row * n + 28;
    const thick = Math.min(26, (row * 0.72) / lanes);
    return `<!--${px(tall)}-->${steps.map((v) => line(x(v), 6, x(v), tall - 22) + text(x(v), tall - 7, withUnit(v, c.unit, true), { anchor: 'middle' })).join('')}${Array.from({ length: n }, (_, i) => {
      const mid = 6 + row * (i + 0.5);
      return text(x0 - 6, mid + 4, cut(labels[i] ?? '', 20), { anchor: 'end' })
        + parts(i).map((p, si) => rect(Math.min(x(p.from), x(p.to)), mid - (thick * lanes) / 2 + p.lane * thick, Math.abs(x(p.to) - x(p.from)), thick - 1, color(si), tip(si, i))).join('');
    }).join('')}`;
  }
  const f = frame(lo, hi, W, H, c.unit);
  const band = (f.x1 - f.x0) / Math.max(1, n);
  const thick = Math.min(44, (band * 0.72) / lanes);
  const mid = (i: number) => f.x0 + band * (i + 0.5);
  return f.grid + Array.from({ length: n }, (_, i) => parts(i).map((p, si) =>
    rect(mid(i) - (thick * lanes) / 2 + p.lane * thick, Math.min(f.y(p.from), f.y(p.to)), thick - (lanes > 1 ? 1 : 0), Math.abs(f.y(p.to) - f.y(p.from)), color(si), tip(si, i))).join('')).join('') + under(labels, mid, f.x1 - f.x0, H, W);
}

function pie(c: Chart, W: number, H: number, labels: string[]): string {
  const values = labels.map((_, i) => Math.max(0, c.series[0]?.values[i] ?? 0));
  const total = values.reduce((a, b) => a + b, 0);
  if (!total) return '';
  const r = Math.min(H / 2 - 8, W * 0.22);
  const [cx, cy, ring] = [r + 8, H / 2, r * 0.36];
  const round = 2 * Math.PI * (r - ring / 2);
  let at = 0;
  const slices = values.map((v, i) => {
    const len = (v / total) * round;
    const s = `<circle cx="${px(cx)}" cy="${px(cy)}" r="${px(r - ring / 2)}" fill="none" stroke="${color(i)}" stroke-width="${px(ring)}" stroke-dasharray="${px(Math.max(0, len - 1.5))} ${px(round)}" stroke-dashoffset="${px(-at)}" transform="rotate(-90 ${px(cx)} ${px(cy)})"/>`;
    at += len;
    return v ? s : '';
  }).join('');
  const rows = Math.min(labels.length, Math.max(1, Math.floor((H - 8) / 20)));
  const top = H / 2 - (rows * 20) / 2 + 14;
  const x = cx + r + 18;
  return slices + labels.slice(0, rows).map((l, i) => rect(x, top + i * 20 - 9, 10, 10, color(i), undefined, 3)
    + text(x + 16, top + i * 20, cut(l, Math.floor((W - x - 90) / 6.4))) + text(W - 4, top + i * 20, `${withUnit(values[i]!, c.unit, true)} · ${Math.round((values[i]! / total) * 100)}%`, { anchor: 'end', strong: true })).join('');
}

function funnel(c: Chart, W: number, H: number, labels: string[]): string {
  const values = labels.map((_, i) => Math.max(0, c.series[0]?.values[i] ?? 0));
  const max = Math.max(...values, 0);
  if (!max) return '';
  const row = H / Math.max(1, values.length);
  return values.map((v, i) => {
    const w = Math.max(3, (v / max) * W);
    const y = i * row;
    return text(W / 2, y + 12, `${cut(labels[i]!, 24)} · ${withUnit(v, c.unit)}${i ? ` · ${Math.round((v / max) * 100)}%` : ''}`, { anchor: 'middle' }) + rect((W - w) / 2, y + 17, w, Math.max(4, row - 23), color(0), undefined, 6);
  }).join('');
}

function radar(c: Chart, W: number, H: number, labels: string[]): string {
  const n = labels.length;
  const max = Math.max(...c.series.flatMap((s) => s.values.map((v) => v ?? 0)), 0);
  if (n < 3 || !max) return '';
  const r = Math.min(H / 2 - 22, W / 2 - 60);
  const at = (i: number, k: number): [number, number] => { const a = (i / n) * 2 * Math.PI - Math.PI / 2; return [W / 2 + Math.cos(a) * r * k, H / 2 + Math.sin(a) * r * k]; };
  const ring = (k: (i: number) => number) => labels.map((_, i) => at(i, k(i)).map(px).join(',')).join(' ');
  return [0.25, 0.5, 0.75, 1].map((k) => `<polygon points="${ring(() => k)}" fill="none" stroke="var(--border)"/>`).join('')
    + c.series.map((s, si) => `<polygon points="${ring((i) => Math.max(0, s.values[i] ?? 0) / max)}" fill="${color(si)}" fill-opacity=".18" stroke="${color(si)}" stroke-width="2" stroke-linejoin="round"/>`).join('')
    + labels.map((l, i) => { const [x, y] = at(i, 1.12); return text(x, y + 4, cut(l, 14), { anchor: Math.abs(x - W / 2) < 8 ? 'middle' : x > W / 2 ? 'start' : 'end' }); }).join('');
}

function scatter(c: Chart, W: number, H: number): string {
  const all = c.series.flatMap((s) => s.points ?? []);
  if (!all.length) return '';
  const [xs, ys] = [all.map((p) => p[0]), all.map((p) => p[1])];
  const least = (l: number[]) => l.reduce((a, b) => Math.min(a, b));
  const most = (l: number[]) => l.reduce((a, b) => Math.max(a, b));
  const f = frame(least(ys), most(ys), W, H, c.unit);
  const steps = ticks(least(xs), most(xs), W > 400 ? 6 : 3);
  const [min, max] = [steps[0]!, steps.at(-1)!];
  const x = (v: number) => f.x0 + 6 + ((v - min) / (max - min || 1)) * (f.x1 - f.x0 - 18);
  const names = [c.axes?.y, c.axes?.x].filter(Boolean).join(' / ');
  return f.grid + steps.map((v) => text(x(v), H - 7, withUnit(v, undefined, true), { anchor: 'middle' })).join('')
    + c.series.map((s, si) => (s.points ?? []).slice(0, 1500).map((p) => `<circle cx="${px(x(p[0]))}" cy="${px(f.y(p[1]))}" r="3.5" fill="${color(si)}" fill-opacity=".75"/>`).join('')).join('')
    + (names ? text(W - 6, 10, names, { anchor: 'end' }) : '');
}

function candles(c: Chart, W: number, H: number, labels: string[]): string {
  // the newest that fit, two pixels each at least
  const from = Math.max(0, (c.candles?.length ?? 0) - Math.floor(W / 4));
  const list = (c.candles ?? []).slice(from);
  if (!list.length) return '';
  const f = frame(list.reduce((a, k) => Math.min(a, k.low), Infinity), list.reduce((a, k) => Math.max(a, k.high), -Infinity), W, H, c.unit);
  const band = (f.x1 - f.x0) / list.length;
  const mid = (i: number) => f.x0 + band * (i + 0.5);
  return f.grid + list.map((k, i) => {
    const fill = k.close >= k.open ? 'var(--ok)' : 'var(--bad)';
    return line(mid(i), f.y(k.high), mid(i), f.y(k.low), fill) + rect(mid(i) - band * 0.33, f.y(Math.max(k.open, k.close)), band * 0.66, Math.max(1, Math.abs(f.y(k.open) - f.y(k.close))), fill, `${labels[from + i] ?? ''}: ${num(k.open)} → ${num(k.close)}`, 1);
  }).join('') + under(labels.slice(from), mid, f.x1 - f.x0, H, W);
}

function gantt(c: Chart, W: number, lang: ShareLang): { body: string; height: number } {
  const DAY = 86_400_000;
  const tasks = (c.tasks ?? []).slice(0, 60).map((t) => ({ ...t, a: Date.parse(t.start), b: Date.parse(t.end) + DAY }));
  if (!tasks.length) return { body: '', height: 10 };
  const lo = Math.min(...tasks.map((t) => t.a));
  const hi = Math.max(...tasks.map((t) => t.b));
  const x0 = Math.min(W * 0.36, Math.max(...tasks.map((t) => wide(cut(t.name, 24)))) + 10);
  const x = (t: number) => x0 + ((t - lo) / (hi - lo)) * (W - 8 - x0);
  const groups = [...new Set(tasks.map((t) => t.group ?? ''))];
  const height = tasks.length * 26 + 26;
  const n = W > 400 ? 5 : 3;
  const days = Array.from({ length: n }, (_, i) => lo + ((hi - DAY - lo) * i) / (n - 1));
  const names = shortLabels(days.map((d) => new Date(d).toISOString().slice(0, 10)), lang);
  return {
    height,
    body: days.map((d, i) => line(x(d), 4, x(d), height - 22) + text(x(d), height - 7, names[i]!, { anchor: i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle' })).join('')
      + tasks.map((t, i) => text(x0 - 6, i * 26 + 20, cut(t.name, 24), { anchor: 'end' }) + rect(x(t.a), i * 26 + 8, Math.max(3, x(t.b) - x(t.a)), 16, color(groups.indexOf(t.group ?? '')), `${t.name}: ${t.start} → ${t.end}`, 5)).join(''),
  };
}

/** the chart as an SVG W by H (taller when its rows need it) */
export function chartSvg(c: Chart, title: string, W: number, H: number, lang: ShareLang): string {
  const labels = shortLabels(c.labels, lang);
  let height = H;
  let body = '';
  switch (c.type) {
    case 'line': case 'area': body = lines(c, W, H, labels); break;
    case 'bar': {
      body = bars(c, W, H, labels);
      // sideways bars say how tall their rows came out
      const own = /^<!--([\d.]+)-->/.exec(body);
      if (own) { height = Number(own[1]); body = body.slice(own[0].length); }
      break;
    }
    case 'pie': body = pie(c, W, H, labels); break;
    case 'funnel': body = funnel(c, W, H, labels); break;
    case 'radar': body = radar(c, W, H, labels); break;
    case 'scatter': body = scatter(c, W, H); break;
    case 'candlestick': body = candles(c, W, H, labels); break;
    case 'gantt': ({ body, height } = gantt(c, W, lang)); break;
    case 'sankey': break;
  }
  return `<svg role="img" aria-label="${esc(title)}" viewBox="0 0 ${px(W)} ${px(height)}">${body}</svg>`;
}
