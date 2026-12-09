// Wave 5: TabStrip, the chat's tabs (the shared bar's look, with tabs that close and shrink, and a "+" among them).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { TabStrip, type TabStripItem } from '../src/segmented';

const ITEMS: TabStripItem<string>[] = [
  { id: 'home', label: 'Echo, Home', content: h('b', null, 'Echo · Home'), fixed: true },
  { id: 't1', label: 'Invoices for March' },
  { id: 't2', label: 'Trip' },
];
const render = (value = 't1', more: Partial<Parameters<typeof TabStrip<string>>[0]> = {}) => renderToStaticMarkup(h(TabStrip<string>, {
  items: ITEMS, value, onChange: () => {}, onClose: () => {}, label: 'Tabs of Echo’s chat',
  closeLabel: (it) => `Close ${it.label}`, closeIcon: h('svg', { id: 'x' }),
  add: { label: 'New thread', onAdd: () => {}, icon: h('svg', { id: 'plus' }) }, ...more,
}));

describe('the tab strip', () => {
  it('is a named tablist in the shared bar, the tab on screen selected and the only tab in the Tab order', () => {
    const out = render();
    expect(out).toMatch(/^<div role="tablist" aria-label="Tabs of Echo’s chat" aria-orientation="horizontal" class="lb-seg lb-tabs"/);
    expect(out.match(/role="tab"/g)).toHaveLength(3);
    expect(out).toMatch(/aria-selected="true" tabindex="0" title="Invoices for March"/);
    expect(out.match(/role="tab" aria-selected="false" tabindex="-1"/g)).toHaveLength(2);
  });

  it('gives every tab but the fixed one a ✕, named for its tab; only the one on screen\'s ✕ is in the Tab order', () => {
    const out = render('t2');
    expect(out).not.toContain('Close Echo, Home');
    expect(out).toContain('aria-label="Close Invoices for March" tabindex="-1"');
    expect(out).toContain('aria-label="Close Trip" tabindex="0"');
    expect(out.match(/class="lb-tab-close"/g)).toHaveLength(2);
  });

  it('draws the fixed tab with its own content, named by its words, and puts the "+" right after it', () => {
    const out = render();
    expect(out).toMatch(/data-fixed="true" data-id="home"><button[^>]*aria-label="Echo, Home"[^>]*><b>Echo · Home<\/b>/);
    const plus = out.indexOf('aria-label="New thread"');
    expect(plus).toBeGreaterThan(out.indexOf('data-id="home"'));
    expect(plus).toBeLessThan(out.indexOf('data-id="t1"'));
    expect(out).toContain('<svg id="plus"></svg>');
    // only the tabs after them sit in the part that scrolls below the tabs' minimum: Home and "+" always show
    const run = out.indexOf('class="lb-tabs-run"');
    expect(run).toBeGreaterThan(plus);
    expect(out.indexOf('data-id="t1"')).toBeGreaterThan(run);
  });

  it('lets the caller wrap the ✕ and the "+" in a tooltip of its own', () => {
    const out = render('t1', { tip: (el, words, kind) => h('span', { className: `tip-${kind}`, 'data-words': words }, el) });
    expect(out).toContain('<span class="tip-add" data-words="New thread"><button');
    expect(out.match(/class="tip-close"/g)).toHaveLength(2);
  });

  it('shrinks its tabs together to a minimum, cutting their words, while the fixed one and the "+" keep their size', () => {
    const css = readFileSync(join(__dirname, '../src/segmented/segmented.css'), 'utf8');
    const rule = (sel: string) => new RegExp(`${sel.replace(/[.[\]]/g, '\\$&')} \\{([^}]*)\\}`).exec(css)?.[1] ?? '';
    expect(rule('.lb-tab')).toMatch(/flex: 0 1 auto;[^]*width: 176px;[^]*min-width: 64px;/);
    expect(rule('.lb-tab[data-fixed]')).toMatch(/flex: none; width: auto;/);
    expect(rule('.lb-tab-text')).toMatch(/overflow: hidden; text-overflow: ellipsis/);
    expect(css).toMatch(/\.lb-tab-add \{[^}]*width: var\(--lb-seg-h\)/);
    // a narrow tab drops its ✕ unless it is the one on screen
    expect(css).toMatch(/@container \(max-width: 96px\) \{\s*\.lb-tab:not\(\[data-on\]\) \.lb-tab-close \{ display: none; \}/);
    // logical sides only, so it mirrors in Arabic
    const tabRules = css.slice(css.indexOf('TabStrip (TabStrip.tsx'));
    expect(tabRules).not.toMatch(/(margin|padding)-(left|right)|[^-]left:|[^-]right:/);
  });
});
