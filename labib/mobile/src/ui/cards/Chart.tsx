/**
 * A chart card drawn with react-native-svg, as the desktop's (labib/packages/ui/src/genui/Chart.tsx): bars (grouped,
 * stacked, across), lines, areas, pies and donuts in the scheme's chart colours, with a legend. A tap on the chart
 * shows that label's values above it (the desktop's pointer tip). Axes always run left to right; the geometry is
 * core/cards.ts's `chartGeometry` and `pieSlices`.
 */
import { useMemo, useState } from 'react';
import { Pressable, View, type GestureResponderEvent } from 'react-native';
import Svg, { Circle, G, Line, Path, Rect, Text as SvgText } from 'react-native-svg';
import type { ChartProps } from '@labib/genui';
import { chartGeometry, numberFormat, percentOf, pieSlices, shortNumber } from '../../core/cards';
import { chartColor, FONT_NAMES } from '../../core/theme';
import { AppText } from '../kit';
import { space, useTheme } from '../theme';
import { useCardEnv } from './context';

const H = 210;
const PAD = { top: 10, right: 10, bottom: 28, left: 40 };

function Legend({ names, values }: { names: string[]; values?: string[] }) {
  const { c } = useTheme();
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 14, rowGap: 4, marginTop: space.sm }}>
      {names.map((nm, k) => (
        <View key={k} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <View style={{ width: 10, height: 10, borderRadius: 3, backgroundColor: chartColor(c, k) }} />
          <AppText size="note" tone="fg2" auto>{nm}{values?.[k] ? <AppText size="note" tone="muted">{` · ${values[k]}`}</AppText> : null}</AppText>
        </View>
      ))}
    </View>
  );
}

export function ChartCard({ p }: { p: ChartProps }) {
  if (p.kind === 'pie' || p.kind === 'donut') return <PieChart p={p} />;
  return <AxisChart p={p} />;
}

function AxisChart({ p }: { p: ChartProps }) {
  const env = useCardEnv();
  const { c } = useTheme();
  const [width, setWidth] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  const full = useMemo(() => numberFormat(env.lang, { maximumFractionDigits: 2 }), [env.lang]);
  const geo = useMemo(() => (width ? chartGeometry(p, { width, height: H, pad: PAD }) : null), [p, width]);
  const font = FONT_NAMES.geist.regular;

  const pick = (e: GestureResponderEvent) => {
    if (!geo || !p.labels.length) return;
    const { locationX, locationY } = e.nativeEvent;
    const at = geo.horizontal ? locationY : locationX;
    let best = 0;
    let dist = Infinity;
    for (let i = 0; i < p.labels.length; i++) {
      const pos = geo.horizontal ? PAD.top + ((i + 0.5) * (H - PAD.top - PAD.bottom)) / p.labels.length
        : p.kind === 'bar' ? PAD.left + ((i + 0.5) * (width - PAD.left - PAD.right)) / p.labels.length
          : PAD.left + (p.labels.length === 1 ? (width - PAD.left - PAD.right) / 2 : (i / (p.labels.length - 1)) * (width - PAD.left - PAD.right));
      if (Math.abs(pos - at) < dist) { dist = Math.abs(pos - at); best = i; }
    }
    setPicked((cur) => (cur === best ? null : best));
  };
  const tip = picked === null ? null : [p.labels[picked]!, ...p.series.map((s) => `${p.series.length > 1 ? `${s.name}: ` : ''}${s.values[picked] === null || s.values[picked] === undefined ? '—' : `${full.format(s.values[picked]!)}${p.unit ? ` ${p.unit}` : ''}`}`)];

  return (
    // the axes run left to right in either language
    <View style={{ direction: 'ltr' }} accessibilityLabel={p.title ?? p.series.map((s) => s.name).join(', ')}>
      <View style={{ minHeight: 20, marginBottom: 4 }}>
        {tip ? <AppText size="note" tone="fg2" auto numberOfLines={2}><AppText size="note" weight="semibold">{tip[0]}</AppText>{`  ${tip.slice(1).join(' · ')}`}</AppText> : null}
      </View>
      <Pressable onLayout={(e) => setWidth(Math.round(e.nativeEvent.layout.width))} onPress={pick} style={{ height: H }}>
        {geo ? (
          <Svg width={width} height={H}>
            {geo.ticks.map((tk) => (geo.horizontal ? (
              <G key={tk.value}>
                <Line x1={tk.pos} x2={tk.pos} y1={PAD.top} y2={H - PAD.bottom} stroke={tk.value === 0 ? c.border : c.borderSubtle} strokeWidth={1} />
                <SvgText x={tk.pos} y={H - PAD.bottom + 16} fontSize={10} fontFamily={font} fill={c.muted} textAnchor="middle">{shortNumber(tk.value, env.lang)}</SvgText>
              </G>
            ) : (
              <G key={tk.value}>
                <Line x1={PAD.left} x2={width - PAD.right} y1={tk.pos} y2={tk.pos} stroke={tk.value === 0 ? c.border : c.borderSubtle} strokeWidth={1} />
                <SvgText x={PAD.left - 6} y={tk.pos + 3.5} fontSize={10} fontFamily={font} fill={c.muted} textAnchor="end">{shortNumber(tk.value, env.lang)}</SvgText>
              </G>
            )))}
            {geo.labels.map((l) => (geo.horizontal
              ? <SvgText key={l.index} x={PAD.left - 6} y={l.pos + 3.5} fontSize={10} fontFamily={font} fill={picked === l.index ? c.fg : c.muted} textAnchor="end">{l.text}</SvgText>
              : <SvgText key={l.index} x={l.pos} y={H - PAD.bottom + 16} fontSize={10} fontFamily={font} fill={picked === l.index ? c.fg : c.muted} textAnchor="middle">{l.text}</SvgText>))}
            {geo.bars.map((b, i) => (
              <Rect key={i} x={b.x} y={b.y} width={b.w} height={b.h} rx={3} fill={chartColor(c, b.series)} opacity={picked === null || picked === b.label ? 1 : 0.45} />
            ))}
            {geo.lines.map((ln, i) => (
              <G key={i}>
                {ln.area ? <Path d={ln.area} fill={chartColor(c, ln.series)} opacity={0.18} /> : null}
                <Path d={ln.d} fill="none" stroke={chartColor(c, ln.series)} strokeWidth={2.2} strokeLinejoin="round" strokeLinecap="round" />
                {ln.points.length <= 24 ? ln.points.map((pt) => (
                  <Circle key={pt.label} cx={pt.x} cy={pt.y} r={picked === pt.label ? 4.5 : 3} fill={c.raised} stroke={chartColor(c, ln.series)} strokeWidth={2} />
                )) : null}
              </G>
            ))}
          </Svg>
        ) : null}
      </Pressable>
      {p.series.length > 1 ? <Legend names={p.series.map((s) => s.name)} /> : null}
    </View>
  );
}

function PieChart({ p }: { p: ChartProps }) {
  const env = useCardEnv();
  const { c } = useTheme();
  const size = 150;
  const series = p.series[0]!;
  const { slices, total } = useMemo(() => pieSlices(series.values, size, p.kind === 'donut'), [series.values, p.kind]);
  const full = numberFormat(env.lang, { maximumFractionDigits: 2 });
  const values = series.values.map((v) => Math.max(0, v ?? 0));
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.lg, flexWrap: 'wrap' }} accessibilityLabel={p.title ?? series.name}>
      <Svg width={size} height={size}>
        {slices.map((sl) => (sl.full
          ? (sl.full.stroke
            ? <Circle key={sl.index} cx={size / 2} cy={size / 2} r={sl.full.r} fill="none" stroke={chartColor(c, sl.index)} strokeWidth={sl.full.stroke} />
            : <Circle key={sl.index} cx={size / 2} cy={size / 2} r={sl.full.r} fill={chartColor(c, sl.index)} />)
          : <Path key={sl.index} d={sl.d} fill={chartColor(c, sl.index)} stroke={c.raised} strokeWidth={1.5} />))}
      </Svg>
      <View style={{ flex: 1, minWidth: 140 }}>
        <View style={{ gap: 6 }}>
          {p.labels.map((nm, k) => (
            <View key={k} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <View style={{ width: 10, height: 10, borderRadius: 3, backgroundColor: chartColor(c, k) }} />
              <AppText size="small" auto style={{ flexShrink: 1 }}>
                {nm}
                <AppText size="small" tone="muted">{` · ${full.format(values[k] ?? 0)}${p.unit ? ` ${p.unit}` : ''} (${percentOf(values[k] ?? 0, total)})`}</AppText>
              </AppText>
            </View>
          ))}
        </View>
      </View>
    </View>
  );
}

export { Legend };
