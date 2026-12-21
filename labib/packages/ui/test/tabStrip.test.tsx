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

  it('draws the fixed tab with its own content, named by its words', () => {
    const out = render();
    expect(out).toMatch(/data-fixed="true" data-id="home"><button[^>]*aria-label="Echo, Home"[^>]*><b>Echo · Home<\/b>/);
  });

  // the owner, 2026-12-09: the "+" follows the last tab, as a browser's does (it sat right after Home before)
  const order = (out: string) => [...out.matchAll(/data-id="([^"]+)"|aria-label="(New thread)"|class="(lb-tabs-run)"/g)].map((m) => m[1] ?? m[2] ?? m[3]);
  it('puts the "+" after the last tab, outside the part that scrolls', () => {
    expect(order(render())).toEqual(['home', 'lb-tabs-run', 't1', 't2', 'New thread']);
    // its markup closes the row: nothing but the row's own end comes after it
    expect(render()).toMatch(/<button type="button" class="lb-tab-add" aria-label="New thread"><svg id="plus"><\/svg><\/button><\/div>$/);
  });

  it('puts the "+" right after the fixed tab when no other tab is open', () => {
    const out = render('home', { items: ITEMS.slice(0, 1) });
    expect(order(out)).toEqual(['home', 'lb-tabs-run', 'New thread']);
  });

  it('keeps the "+" in view when the tabs overflow: the run shrinks and scrolls, the "+" keeps its size at the end', () => {
    const css = readFileSync(join(__dirname, '../src/segmented/segmented.css'), 'utf8').replace(/\r\n/g, '\n'); // LF on a Windows checkout too
    const rule = (sel: string) => new RegExp(`(?:^|\\n)${sel.replace(/[.[\]]/g, '\\$&')} \\{([^}]*)\\}`).exec(css)?.[1] ?? '';
    // the bar clips rather than scrolls as a whole (so its ends, Home and "+", never scroll away) …
    expect(rule('.lb-seg.lb-tabs')).toMatch(/overflow: hidden/);
    // … the run between them sizes to its tabs (so "+" follows the last), shrinks to nothing and scrolls inside itself …
    expect(rule('.lb-tabs-run')).toMatch(/flex: 0 1 auto;[^]*min-width: 0;[^]*overflow-x: auto;/);
    // … and the "+" never shrinks
    expect(rule('.lb-tab-close,\n.lb-tab-add')).toMatch(/flex: none;/);
  });

  it('lets the caller wrap the ✕ and the "+" in a tooltip of its own', () => {
    const out = render('t1', { tip: (el, words, kind) => h('span', { className: `tip-${kind}`, 'data-words': words }, el) });
    expect(out).toContain('<span class="tip-add" data-words="New thread"><button');
    expect(out.match(/class="tip-close"/g)).toHaveLength(2);
  });

  it('shrinks its tabs together to a minimum, cutting their words, while the fixed one and the "+" keep their size', () => {
    const css = readFileSync(join(__dirname, '../src/segmented/segmented.css'), 'utf8').replace(/\r\n/g, '\n'); // LF on a Windows checkout too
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
