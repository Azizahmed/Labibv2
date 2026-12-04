/**
 * LABIB: the logo inside the app follows the look (the owner, 2026-12-04), and AppuBot's mark (its icon's visor and happy
 * eyes, chat-core APP_MARK) is drawn nowhere: a team's tile wears Labib's logo on the team's colour.
 */
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import { labibTheme } from '@labib/ui/theme';
import { TeamTile } from '../../features/cloud/PlanParts';
import { Logo, LogoMark } from './Logo';

afterEach(() => labibTheme.set('default'));

const MARK = 'src="data:image/svg+xml;charset=utf-8,';

describe('Labib\'s logo in the app', () => {
  it('is the owl in the original look and the mark in the Labib theme', () => {
    expect(renderToStaticMarkup(h(Logo, { size: 48 }))).toMatch(/src="[^"]*app-icon\.png"/);
    labibTheme.set('labib');
    expect(renderToStaticMarkup(h(Logo, { size: 48 }))).toContain(MARK);
  });

  it('a team\'s tile wears it on the team\'s colour, never AppuBot\'s visor and eyes', () => {
    const owl = renderToStaticMarkup(h(TeamTile, { name: 'Acme', size: 40 }));
    expect(owl).toMatch(/src="[^"]*labib-owl\.png"/);
    labibTheme.set('labib');
    const mark = renderToStaticMarkup(h(TeamTile, { name: 'Acme', size: 40 }));
    expect(mark).toContain(MARK);
    for (const html of [owl, mark, renderToStaticMarkup(h(LogoMark, { size: 40 }))]) {
      // the visor was an SVG rect with a rotated group and stroked eye arcs
      expect(html).not.toContain('<svg');
      expect(html).not.toContain('stroke-linecap');
    }
  });
});
