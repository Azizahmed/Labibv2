// LABIB: Usage's tiles in Arabic read "K741" and "0$" (release check 6cb8435, Found C): a figure's parts are a flex row,
// laid out from the right on an Arabic page, so the figure says it reads left to right.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { RollingText } from './AnimatedCounter';

describe('RollingText', () => {
  it('lays a figure and its unit out left to right, whatever the page’s direction', () => {
    for (const text of ['741K', '$0', '$12.40', '1.2 GB']) {
      const html = renderToStaticMarkup(createElement('div', { dir: 'rtl' }, createElement(RollingText, { text })));
      expect(html, text).toMatch(/<span[^>]*data-slot="animated-counter"[^>]*dir="ltr"|<span[^>]*dir="ltr"[^>]*data-slot="animated-counter"/);
    }
  });

  it('leaves text with no number in it as it is', () => {
    expect(renderToStaticMarkup(createElement(RollingText, { text: '—' }))).toBe('<span>—</span>');
  });
});
