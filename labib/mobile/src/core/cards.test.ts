import { describe, expect, test } from 'vitest';
import { sampleCards, type ChartProps, type InvoiceProps } from '@labib/genui';
import {
  cardAhead, cardCall, cardEvents, cardTitle, cardView, chartGeometry, dirOf, formatValue, invoiceView, isPicked, matchInitial, matchLogo, niceTicks, percentOf, pieSlices, statTrend, taskProgress,
  type CardPart,
} from './cards';

const sample = (id: string) => sampleCards().find((c) => c.id === id)! as unknown as CardPart;

describe('a card’s state', () => {
  test('every sample draws as its kind; loading and failed say so', () => {
    for (const c of sampleCards()) {
      const v = cardView(c as unknown as CardPart);
      if (c.status === 'loading') expect(v).toEqual({ state: 'loading', message: c.message });
      else if (c.status === 'error') expect(v).toEqual({ state: 'error', message: c.message });
      else expect(v).toMatchObject({ state: 'ready', kind: c.kind });
    }
  });
  // item 75: the score box is a kind the phone draws, and a real (long) built-in badge doesn't turn it into words
  test('a match draws as a match, with a badge the computer built in', () => {
    const built = `data:image/png;base64,${'A'.repeat(60_000)}`;
    const v = cardView({ status: 'ready', kind: 'match', props: { home: { name: 'الصقور', logo: built, score: 3 }, away: { name: 'النخيل', score: 1 } }, text: 'words' });
    expect(v).toMatchObject({ state: 'ready', kind: 'match', props: { status: 'finished' } });
    expect(matchLogo(built)).toBe(built);
    expect(matchLogo('https://x.sa/badge.png')).toBe('https://x.sa/badge.png');
    // never an SVG (React Native's Image draws none) nor anything but https or a built-in picture
    expect(matchLogo('data:image/svg+xml;base64,PHN2Zz4=')).toBeUndefined();
    expect(matchLogo('https://x.sa/badge.svg?v=2')).toBeUndefined();
    expect(matchLogo('http://x.sa/badge.png')).toBeUndefined();
    expect(matchLogo('/home/labib/badge.png')).toBeUndefined();
    expect(matchInitial(' الصقور')).toBe('ا');
  });
  test('a kind this version doesn’t know shows in words', () => {
    expect(cardView({ status: 'ready', kind: 'map', props: {}, text: '**Map**' })).toEqual({ state: 'unknown', text: '**Map**' });
    expect(cardView({ status: 'ready', kind: 'tasks', props: { items: 'nope' }, text: 'words' })).toEqual({ state: 'unknown', text: 'words' });
  });
  test('its heading', () => {
    expect(cardTitle(sample('cmp_sample_tasks'))).toEqual({ title: 'Before the trip', subtitle: 'Tick them off as you go' });
  });
});

describe('what the person does, as `chat.ui` events', () => {
  test('ticks, adds, removes, presses and typing, as the computer takes them', () => {
    expect(cardEvents.toggle('visa', true)).toEqual({ type: 'toggle', item: 'visa', done: true });
    expect(cardEvents.add('  Buy an adapter ')).toEqual({ type: 'add', text: 'Buy an adapter' });
    expect(cardEvents.remove('sim')).toEqual({ type: 'remove', item: 'sim' });
    expect(cardEvents.action('book', 'tp')).toEqual({ type: 'action', action: 'book', item: 'tp' });
    expect(cardEvents.action('refresh')).toEqual({ type: 'action', action: 'refresh' });
    expect(cardEvents.input('/email', 'a@b.co')).toEqual({ type: 'input', path: '/email', value: 'a@b.co' });
    expect(cardEvents.uiAction({ name: 'book_call', context: { who: 'Sara' }, source: 'go', label: 'Book the call' }))
      .toEqual({ type: 'action', action: 'book_call', context: { who: 'Sara' }, source: 'go', label: 'Book the call' });
  });
  test('an event the computer would refuse is never made', () => {
    expect(() => cardEvents.add('   ')).toThrow();
    expect(() => cardEvents.toggle('', true)).toThrow();
  });
  test('the call names the thread, the message and the card', () => {
    expect(cardCall('t1', 'm1', { id: 'cmp_1' }, cardEvents.remove('a'))).toEqual({ threadId: 't1', messageId: 'm1', componentId: 'cmp_1', event: { type: 'remove', item: 'a' } });
  });
});

describe('showing a change at once', () => {
  test('a tick and an added item, as the computer will make them', () => {
    const card = sample('cmp_sample_tasks');
    const ticked = cardAhead(card, cardEvents.toggle('visa', true))!;
    expect(ticked.rev).toBe(card.rev + 1);
    expect((ticked.props.items as { id: string; done: boolean }[]).find((i) => i.id === 'visa')!.done).toBe(true);
    const added = cardAhead(card, cardEvents.add('Buy an adapter'))!;
    expect((added.props.items as { text: string }[]).at(-1)!.text).toBe('Buy an adapter');
    expect(added.text).toContain('- [ ] Buy an adapter');
  });
  test('a declarative card’s input lands in its data model', () => {
    const ui = sample('cmp_sample_ui');
    expect((cardAhead(ui, cardEvents.input('/email', 'sara@x.co'))!.props.dataModel as Record<string, unknown>).email).toBe('sara@x.co');
  });
  test('a press isn’t shown ahead (it starts a turn), nor an event that doesn’t fit', () => {
    expect(cardAhead(sample('cmp_sample_cards'), cardEvents.action('book', 'tp'))).toBeNull();
    expect(cardAhead(sample('cmp_sample_tasks'), cardEvents.toggle('nope', true))).toBeNull();
    expect(cardAhead(sample('cmp_sample_table'), cardEvents.add('x'))).toBeNull();
  });
  test('the button pressed last shows as picked', () => {
    const card = { picks: [{ action: 'details', item: 'ek', at: 1 }, { action: 'book', item: 'tp', at: 2 }] };
    expect(isPicked(card, 'book', 'tp')).toBe(true);
    expect(isPicked(card, 'details', 'ek')).toBe(false);
    expect(isPicked({}, 'book')).toBe(false);
  });
});

describe('numbers', () => {
  test('a table’s formats, Latin digits in Arabic too', () => {
    expect(formatValue(4599, 'en', 'currency', 'SAR')).toMatch(/SAR\s?4,599\.00/);
    expect(formatValue(92, 'en', 'percent')).toBe('92%');
    expect(formatValue(1234.5, 'ar', 'number')).toMatch(/1[,٬]234[.٫]5/);
    expect(formatValue(true, 'en')).toBe('✓');
    expect(formatValue(null, 'en')).toBe('');
    expect(formatValue('M4', 'en', 'number')).toBe('M4');
  });
  test('task progress and a stat’s trend', () => {
    expect(taskProgress([{ done: true }, { done: false }])).toEqual({ done: 1, total: 2, ratio: 0.5 });
    expect(taskProgress([])).toEqual({ done: 0, total: 0, ratio: 0 });
    expect(statTrend({ trend: 'up', good: 'down' })).toEqual({ arrow: '↑', good: false });
    expect(statTrend({ trend: 'down', good: 'down' })).toEqual({ arrow: '↓', good: true });
    expect(statTrend({ trend: 'flat' })).toEqual({ arrow: '→' });
  });
  test('an invoice’s sums are @labib/genui’s invoiceTotals', () => {
    const p = sample('cmp_sample_invoice').props as unknown as InvoiceProps;
    const v = invoiceView(p, 'en');
    expect(v.lines).toHaveLength(2);
    expect(v.lines[1]!.amount).toMatch(/7,200\.00/);
    expect(v.subtotal).toMatch(/15,200\.00/);
    expect(v.tax).toMatch(/2,280\.00/);
    expect(v.total).toMatch(/17,480\.00/);
    expect(v.discount).toBeUndefined();
  });
});

describe('charts', () => {
  const box = { width: 320, height: 200, pad: { top: 10, right: 10, bottom: 28, left: 40 } };
  test('round ticks, zero always on the axis', () => {
    expect(niceTicks(0, 2300, 5)).toEqual([0, 500, 1000, 1500, 2000, 2500]);
    expect(niceTicks(-3, 7, 5)).toContain(0);
  });
  test('grouped bars: one per series per label, inside the plot', () => {
    const p = sample('cmp_sample_chart').props as unknown as ChartProps;
    const g = chartGeometry(p, box);
    expect(g.bars).toHaveLength(p.labels.length * p.series.length);
    for (const b of g.bars) {
      expect(b.x).toBeGreaterThanOrEqual(box.pad.left);
      expect(b.y + b.h).toBeLessThanOrEqual(box.height - box.pad.bottom + 0.01);
    }
    expect(g.labels.map((l) => l.text)).toEqual(p.labels);
  });
  test('an area chart: a line and its area per series; a gap breaks the line', () => {
    const p = sample('cmp_sample_line').props as unknown as ChartProps;
    const g = chartGeometry(p, box);
    expect(g.lines).toHaveLength(2);
    expect(g.lines[0]!.area).toMatch(/Z$/);
    const gap = chartGeometry({ ...p, kind: 'line', series: [{ name: 'x', values: [1, 2, null, 4, 5, 6, 7] }] }, box);
    expect(gap.lines).toHaveLength(2);
    expect(gap.lines[0]!.area).toBeUndefined();
  });
  test('stacked bars sit on each other', () => {
    const p: ChartProps = { kind: 'bar', stacked: true, horizontal: false, labels: ['a'], series: [{ name: 'x', values: [2] }, { name: 'y', values: [3] }] };
    const [lower, upper] = chartGeometry(p, box).bars;
    expect(upper!.y + upper!.h).toBeCloseTo(lower!.y, 5);
  });
  test('a donut’s slices, and a whole circle for one value', () => {
    const { slices, total } = pieSlices([4500, 1900, 700, 650], 150, true);
    expect(total).toBe(7750);
    expect(slices).toHaveLength(4);
    expect(slices[0]!.d).toMatch(/^M.*A.*L.*A.*Z$/);
    expect(pieSlices([5, 0, null], 150, false).slices).toEqual([{ index: 0, d: '', full: { r: 73 } }]);
    expect(percentOf(4500, 7750)).toBe('58%');
  });
});

describe('direction', () => {
  test('by the first letter', () => {
    expect(dirOf('شريحة اتصال دولية')).toBe('rtl');
    expect(dirOf('Renew passport')).toBe('ltr');
    expect(dirOf('123 —')).toBeUndefined();
  });
});
