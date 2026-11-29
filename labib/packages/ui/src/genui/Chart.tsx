// A chart card, drawn as SVG with no library: bars (grouped, stacked, across), lines, areas, pies and donuts, in the
// chart colours of the app's theme, with a legend and the value under the pointer. Axes always run left to right.
import { useMemo, useState, type PointerEvent } from 'react';
import type { ChartProps } from '@labib/genui';
import { numberFormat, useCardEnv } from './context';

const W = 600;
const H = 240;
const PAD = { top: 12, right: 12, bottom: 34, left: 48 };
const COLORS = ['var(--lb-c1)', 'var(--lb-c2)', 'var(--lb-c3)', 'var(--lb-c4)', 'var(--lb-c5)', 'var(--lb-c6)'];

/** Round tick steps (1, 2, 2.5, 5 × 10ⁿ) from the low to the high value, zero always on the axis. */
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

type Tip = { x: number; y: number; lines: string[] } | null;

export function ChartCard({ p }: { p: ChartProps }) {
  const env = useCardEnv();
  const fmt = useMemo(() => {
    const nf = numberFormat(env.lang, { maximumFractionDigits: 2, notation: 'compact' });
    const full = numberFormat(env.lang, { maximumFractionDigits: 2 });
    return { short: (n: number) => nf.format(n), full: (n: number) => `${full.format(n)}${p.unit ? ` ${p.unit}` : ''}` };
  }, [env.lang, p.unit]);
  const [tip, setTip] = useState<Tip>(null);
  if (p.kind === 'pie' || p.kind === 'donut') return <Pie p={p} fmt={fmt.full} />;

  const n = p.labels.length;
  const plotW = W - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;
  const stacked = p.stacked && p.kind !== 'line';
  const totals = p.labels.map((_, i) => p.series.reduce((s, se) => s + Math.max(0, se.values[i] ?? 0), 0));
  const negTotals = p.labels.map((_, i) => p.series.reduce((s, se) => s + Math.min(0, se.values[i] ?? 0), 0));
  const flat = p.series.flatMap((s) => s.values.filter((v): v is number => v !== null));
  const ticks = niceTicks(stacked ? Math.min(...negTotals) : Math.min(...flat, 0), stacked ? Math.max(...totals) : Math.max(...flat, 0));
  const lo = ticks[0]!;
  const hi = ticks[ticks.length - 1]!;
  const horizontal = p.kind === 'bar' && p.horizontal;
  // a value's place along the value axis, in the plot's own units
  const along = (v: number) => ((v - lo) / (hi - lo || 1)) * (horizontal ? plotW : plotH);
  const band = (horizontal ? plotH : plotW) / n;
  const labelEvery = Math.max(1, Math.ceil(n / (horizontal ? 14 : 10)));

  const tipAt = (e: PointerEvent<SVGElement>, i: number) => {
    const box = (e.currentTarget.ownerSVGElement ?? (e.currentTarget as unknown as SVGSVGElement)).getBoundingClientRect();
    const lines = [p.labels[i]!, ...p.series.map((s) => `${p.series.length > 1 ? `${s.name}: ` : ''}${s.values[i] === null ? '—' : fmt.full(s.values[i]!)}`)];
    setTip({ x: e.clientX - box.left, y: e.clientY - box.top, lines });
  };

  const bars = () => p.labels.flatMap((_, i) => {
    const groups = stacked ? 1 : p.series.length;
    const inner = band * 0.72;
    const each = inner / groups;
    let up = 0;
    let down = 0;
    return p.series.map((s, k) => {
      const v = s.values[i];
      if (v === null || v === undefined) return null;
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
      return horizontal
        ? <rect key={`${i}-${k}`} x={PAD.left + a} y={PAD.top + offset} width={len} height={thick} rx={3} fill={COLORS[k % 6]} onPointerMove={(e) => tipAt(e, i)} onPointerLeave={() => setTip(null)} />
        : <rect key={`${i}-${k}`} x={PAD.left + offset} y={PAD.top + plotH - b} width={thick} height={len} rx={3} fill={COLORS[k % 6]} onPointerMove={(e) => tipAt(e, i)} onPointerLeave={() => setTip(null)} />;
    });
  });

  const lines = () => {
    const x = (i: number) => PAD.left + (n === 1 ? plotW / 2 : (i / (n - 1)) * plotW);
    const y = (v: number) => PAD.top + plotH - along(v);
    let base = p.labels.map(() => 0);
    return p.series.map((s, k) => {
      const tops = s.values.map((v, i) => (v === null ? null : (stacked ? base[i]! : 0) + v));
      // a gap breaks the line
      const runs: { i: number; v: number }[][] = [[]];
      tops.forEach((v, i) => { if (v === null) { if (runs[runs.length - 1]!.length) runs.push([]); } else runs[runs.length - 1]!.push({ i, v }); });
      const bottoms = base;
      if (stacked) base = base.map((b, i) => b + (s.values[i] ?? 0));
      const color = COLORS[k % 6];
      return (
        <g key={k}>
          {runs.filter((r) => r.length).map((r, ri) => {
            const d = r.map((pt, j) => `${j ? 'L' : 'M'}${x(pt.i).toFixed(1)},${y(pt.v).toFixed(1)}`).join('');
            const area = p.kind === 'area' ? `${d}L${x(r[r.length - 1]!.i).toFixed(1)},${y(stacked ? bottoms[r[r.length - 1]!.i]! : Math.max(lo, 0)).toFixed(1)}${[...r].reverse().map((pt) => `L${x(pt.i).toFixed(1)},${y(stacked ? bottoms[pt.i]! : Math.max(lo, 0)).toFixed(1)}`).join('')}Z` : '';
            return (
              <g key={ri}>
                {area && <path d={area} fill={color} opacity={0.18} />}
                <path d={d} fill="none" stroke={color} strokeWidth={2.2} strokeLinejoin="round" strokeLinecap="round" />
                {n <= 24 && r.map((pt) => <circle key={pt.i} cx={x(pt.i)} cy={y(pt.v)} r={3} fill="var(--ab-surface)" stroke={color} strokeWidth={2} />)}
              </g>
            );
          })}
        </g>
      );
    }).concat(
      // one strip per label to read the values under the pointer
      p.labels.map((_, i) => <rect key={`hit-${i}`} x={x(i) - plotW / Math.max(1, n - 1) / 2} y={PAD.top} width={plotW / Math.max(1, n - 1)} height={plotH} fill="transparent" onPointerMove={(e) => tipAt(e, i)} onPointerLeave={() => setTip(null)} />),
    );
  };

  return (
    <div className="lb-gu-chart" dir="ltr">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={p.title ?? p.series.map((s) => s.name).join(', ')}>
        {ticks.map((tk) => {
          const pos = along(tk);
          return horizontal ? (
            <g key={tk}>
              <line className={tk === 0 ? 'lb-gu-axis' : 'lb-gu-grid'} x1={PAD.left + pos} x2={PAD.left + pos} y1={PAD.top} y2={PAD.top + plotH} />
              <text x={PAD.left + pos} y={H - PAD.bottom + 16} textAnchor="middle">{fmt.short(tk)}</text>
            </g>
          ) : (
            <g key={tk}>
              <line className={tk === 0 ? 'lb-gu-axis' : 'lb-gu-grid'} x1={PAD.left} x2={W - PAD.right} y1={PAD.top + plotH - pos} y2={PAD.top + plotH - pos} />
              <text x={PAD.left - 8} y={PAD.top + plotH - pos + 4} textAnchor="end">{fmt.short(tk)}</text>
            </g>
          );
        })}
        {p.labels.map((l, i) => {
          if (i % labelEvery) return null;
          const short = l.length > 14 ? `${l.slice(0, 13)}…` : l;
          if (horizontal) return <text key={i} x={PAD.left - 8} y={PAD.top + i * band + band / 2 + 4} textAnchor="end">{short}</text>;
          const cx = p.kind === 'bar' ? PAD.left + i * band + band / 2 : PAD.left + (n === 1 ? plotW / 2 : (i / (n - 1)) * plotW);
          return <text key={i} x={cx} y={H - PAD.bottom + 16} textAnchor="middle">{short}</text>;
        })}
        {p.kind === 'bar' ? bars() : lines()}
      </svg>
      {tip && (
        <div className="lb-gu-tip" style={{ left: tip.x, top: tip.y }}>
          {tip.lines.map((l, i) => <div key={i} style={i ? undefined : { fontWeight: 600 }}>{l}</div>)}
        </div>
      )}
      {p.series.length > 1 && <Legend names={p.series.map((s) => s.name)} />}
    </div>
  );
}

function Legend({ names, values }: { names: string[]; values?: string[] }) {
  return (
    <div className="lb-gu-legend">
      {names.map((nm, k) => (
        <span key={k}><span className="lb-gu-swatch" style={{ background: COLORS[k % 6] }} />{nm}{values?.[k] ? <span className="lb-gu-muted"> · {values[k]}</span> : null}</span>
      ))}
    </div>
  );
}

function Pie({ p, fmt }: { p: ChartProps; fmt: (n: number) => string }) {
  const values = p.series[0]!.values.map((v) => Math.max(0, v ?? 0));
  const total = values.reduce((a, b) => a + b, 0) || 1;
  const r = 70;
  const inner = p.kind === 'donut' ? 42 : 0;
  let angle = -Math.PI / 2;
  const pt = (a: number, rad: number) => `${(80 + rad * Math.cos(a)).toFixed(2)},${(80 + rad * Math.sin(a)).toFixed(2)}`;
  const slices = values.map((v, k) => {
    const sweep = (v / total) * Math.PI * 2;
    const a0 = angle;
    const a1 = angle + sweep;
    angle = a1;
    if (v <= 0) return null;
    // a whole circle is two halves (an arc can't start and end at one point)
    if (sweep >= Math.PI * 2 - 1e-6) {
      return inner
        ? <circle key={k} cx={80} cy={80} r={(r + inner) / 2} fill="none" stroke={COLORS[k % 6]} strokeWidth={r - inner} />
        : <circle key={k} cx={80} cy={80} r={r} fill={COLORS[k % 6]} />;
    }
    const large = sweep > Math.PI ? 1 : 0;
    const d = inner
      ? `M${pt(a0, r)}A${r},${r} 0 ${large} 1 ${pt(a1, r)}L${pt(a1, inner)}A${inner},${inner} 0 ${large} 0 ${pt(a0, inner)}Z`
      : `M80,80L${pt(a0, r)}A${r},${r} 0 ${large} 1 ${pt(a1, r)}Z`;
    return <path key={k} d={d} fill={COLORS[k % 6]} stroke="var(--ab-surface)" strokeWidth={1.5}><title>{`${p.labels[k]}: ${fmt(v)}`}</title></path>;
  });
  const pct = (v: number) => `${Math.round((v / total) * 100)}%`;
  return (
    <div className="lb-gu-pie">
      <svg viewBox="0 0 160 160" role="img" aria-label={p.title ?? p.series[0]!.name}>{slices}</svg>
      <Legend names={p.labels} values={values.map((v) => `${fmt(v)} (${pct(v)})`)} />
    </div>
  );
}
