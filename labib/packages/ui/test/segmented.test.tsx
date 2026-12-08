import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Segmented, hiddenSides, scrollToShow, segmentTarget } from '../src/segmented';

const ITEMS = [
  { id: 'threads', label: 'Threads' },
  { id: 'computer', label: 'Computer' },
  { id: 'browser', label: 'Browser' },
  { id: 'advanced', label: 'Advanced' },
] as const;
type Id = (typeof ITEMS)[number]['id'];
const render = (props: Partial<Parameters<typeof Segmented<Id>>[0]> = {}) =>
  renderToStaticMarkup(h(Segmented<Id>, { items: ITEMS, value: 'threads', onChange: () => {}, label: 'Panel sections', ...props }));

describe('the arrows along the bar', () => {
  it('move to the next and the one before, round the ends, and Home and End go to the ends', () => {
    expect(segmentTarget('ArrowRight', 0, 4)).toBe(1);
    expect(segmentTarget('ArrowDown', 3, 4)).toBe(0);
    expect(segmentTarget('ArrowLeft', 0, 4)).toBe(3);
    expect(segmentTarget('ArrowUp', 2, 4)).toBe(1);
    expect(segmentTarget('Home', 2, 4)).toBe(0);
    expect(segmentTarget('End', 0, 4)).toBe(3);
    expect(segmentTarget('Enter', 0, 4)).toBeNull();
    expect(segmentTarget('ArrowRight', 0, 0)).toBeNull();
  });

  it('flip in Arabic, where the row runs right to left: ← is the next one', () => {
    expect(segmentTarget('ArrowLeft', 0, 4, true)).toBe(1);
    expect(segmentTarget('ArrowRight', 0, 4, true)).toBe(3);
    // up and down, Home and End read the same either way
    expect(segmentTarget('ArrowDown', 0, 4, true)).toBe(1);
    expect(segmentTarget('End', 0, 4, true)).toBe(3);
  });

  it('pass over an entry that can\'t be picked', () => {
    const off = (i: number) => i === 1;
    expect(segmentTarget('ArrowRight', 0, 4, false, off)).toBe(2);
    expect(segmentTarget('ArrowLeft', 2, 4, false, off)).toBe(0);
    expect(segmentTarget('Home', 3, 4, false, (i) => i === 0)).toBe(1);
    expect(segmentTarget('ArrowRight', 0, 2, false, () => true)).toBeNull();
  });
});

describe('the bar', () => {
  it('as tabs: a named tablist, the open one selected and the only one in the Tab order, its panel named', () => {
    const out = render({ kind: 'tabs', value: 'computer', controls: 'panel-1' });
    expect(out).toMatch(/^<div role="tablist" aria-label="Panel sections" aria-orientation="horizontal" class="lb-seg"/);
    expect(out.match(/role="tab"/g)).toHaveLength(4);
    expect(out).toMatch(/role="tab" aria-selected="true" aria-controls="panel-1" tabindex="0" data-on="true" data-id="computer"/);
    expect(out.match(/tabindex="-1"/g)).toHaveLength(3);
    expect(out.match(/aria-selected="false"/g)).toHaveLength(3);
    expect(out).not.toContain('aria-checked');
  });

  it('as a choice (the default): a named radiogroup of radios, the chosen one checked', () => {
    const out = render({ value: 'browser' });
    expect(out).toMatch(/^<div role="radiogroup" aria-label="Panel sections" class="lb-seg"/);
    expect(out).toMatch(/role="radio" aria-checked="true" tabindex="0" data-on="true" data-id="browser"/);
    expect(out.match(/role="radio" aria-checked="false"/g)).toHaveLength(3);
    expect(out).not.toContain('aria-selected');
  });

  it('keeps a hidden semibold copy of each entry\'s words, so choosing one never shifts the row', () => {
    expect(render()).toContain('<span class="lb-seg-text" data-text="Computer">Computer</span>');
  });

  it('with no entry chosen, the first that can be picked is the one in the Tab order', () => {
    const out = renderToStaticMarkup(h(Segmented<string>, { items: [{ id: 'a', label: 'A', disabled: true }, { id: 'b', label: 'B' }], value: 'z', onChange: () => {}, label: 'x' }));
    expect(out).toMatch(/disabled="" data-id="a"/);
    expect(out).toMatch(/tabindex="0" data-id="b"/);
    expect(out).not.toContain('data-on');
  });

  it('draws icons, icon-only entries named for a screen reader, a count, a few more words, its size and full width', () => {
    const out = renderToStaticMarkup(h(Segmented<string>, {
      label: 'Agents', value: 'a', onChange: () => {}, size: 'sm', fill: true,
      items: [
        { id: 'a', label: 'Claude', icon: h('svg', { id: 'i-a' }), badge: 3, extra: h('em', null, 'save 20%') },
        { id: 'b', label: 'Codex, by OpenAI', icon: h('svg', { id: 'i-b' }), iconOnly: true },
      ],
    }));
    expect(out).toContain('data-size="sm" data-fill="true"');
    expect(out).toContain('<span class="lb-seg-icon" aria-hidden="true"><svg id="i-a"></svg></span>');
    expect(out).toContain('<span class="lb-seg-badge">3</span>');
    expect(out).toContain('<span class="lb-seg-extra"><em>save 20%</em></span>');
    expect(out).toMatch(/aria-label="Codex, by OpenAI" title="Codex, by OpenAI"[^>]*data-bare="true"/);
    expect(out).not.toContain('data-text="Codex, by OpenAI"');
  });

  it('lets the caller wrap an entry (a tooltip of its own) without losing it', () => {
    const out = render({ wrap: (entry, it) => (it.id === 'browser' ? h('span', { className: 'tip' }, entry) : entry) });
    expect(out).toMatch(/<span class="lb-seg-wrap"><span class="tip"><button[^>]*data-id="browser"/);
    expect(out.match(/<button/g)).toHaveLength(4);
  });
});

// a row wider than its room (the English agent panel at the 1040-px window: 334 px in 272) scrolls inside its bar
describe('a row wider than its room', () => {
  it('fades the sides that hide more of it, left to right and right to left, and none when it fits', () => {
    expect(hiddenSides(0, 268, 272, false)).toEqual({ left: false, right: false });
    expect(hiddenSides(0, 334, 272, false)).toEqual({ left: false, right: true });
    expect(hiddenSides(30, 334, 272, false)).toEqual({ left: true, right: true });
    expect(hiddenSides(62, 334, 272, false)).toEqual({ left: true, right: false });
    // right to left it starts at its right end, scrollLeft running down to minus the overflow
    expect(hiddenSides(0, 334, 272, true)).toEqual({ left: true, right: false });
    expect(hiddenSides(-62, 334, 272, true)).toEqual({ left: false, right: true });
  });

  it('scrolls just enough to show the chosen entry whole, and not at all when it shows', () => {
    const row = { left: 1000, right: 1272 };
    expect(scrollToShow(row, { left: 1010, right: 1090 })).toBe(0);
    // Advanced, cut off at the end: in, with a little room beside it
    expect(scrollToShow(row, { left: 1240, right: 1330 })).toBe(58 + 16);
    expect(scrollToShow(row, { left: 960, right: 1040 })).toBe(-40 - 16);
  });

  it('draws no fade while it fits, as before', () => {
    expect(render()).not.toContain('data-more');
  });
});

describe('its look (segmented.css)', () => {
  const css = readFileSync(join(__dirname, '../src/segmented/segmented.css'), 'utf8');
  it('is a shaded rounded bar with the chosen entry a filled block, in light and in dark', () => {
    expect(css).toMatch(/\.lb-seg \{[^}]*background: var\(--lb-seg-bar\)/);
    expect(css).toMatch(/\.lb-seg \{[^}]*border-radius: 12px/);
    expect(css).toMatch(/\.lb-seg-item\[data-on\] \{[^}]*background: var\(--lb-seg-block\)/);
    // dark: the block darker than the bar, as in the owner's example
    expect(css).toMatch(/\.dark \.lb-seg \{[^}]*--lb-seg-block: rgba\(0, 0, 0, \.42\)/);
  });
  it('takes its colours from the theme\'s tokens (the original look and the Labib theme alike)', () => {
    expect(css).toContain('var(--ab-fg)');
    expect(css).toContain('var(--ab-muted)');
    expect(css).toContain('var(--ab-tone-raised');
  });
  it('scrolls a row too wide for its room, fading only the side that hides more', () => {
    expect(css).toMatch(/\.lb-seg \{[^}]*max-width: 100%[^}]*overflow-x: auto/);
    expect(css).toMatch(/\.lb-seg\[data-more-right\] \{ mask-image/);
    expect(css).toMatch(/\.lb-seg\[data-more-left\] \{ mask-image/);
  });
  it('lays out with logical properties only, so it mirrors in Arabic', () => {
    expect(css).not.toMatch(/(margin|padding)-(left|right)|\b(left|right):|text-align: (left|right)/);
  });
});
