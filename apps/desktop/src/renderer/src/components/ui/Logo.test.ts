/**
 * LABIB: the logo inside the app is Labib's mark, for light and for dark (the owner, wave 4, 2026-12-08: it replaces the
 * owl), and AppuBot's mark (its icon's visor and happy eyes, chat-core APP_MARK) is drawn nowhere.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { TeamTile } from '../../features/cloud/PlanParts';
import { Logo, LogoMark } from './Logo';

const MARK = 'src="data:image/svg+xml;charset=utf-8,';

describe('Labib\'s logo in the app', () => {
  it('is the mark for light and the one for dark (the owner, wave 4): no owl anywhere', () => {
    const html = renderToStaticMarkup(h(Logo, { size: 48 }));
    expect(html.split(MARK)).toHaveLength(3);
    expect(html).not.toMatch(/app-icon\.png|labib-owl\.png/);
  });

  it('in Settings › About is that mark', () => {
    const about = readFileSync(join(__dirname, '../../features/settings/sections/About.tsx'), 'utf8');
    expect(about).toMatch(/<Logo size=\{48\}/);
  });

  it('a team\'s tile wears it on the team\'s colour, never the owl nor AppuBot\'s visor and eyes', () => {
    const tile = renderToStaticMarkup(h(TeamTile, { name: 'Acme', size: 40 }));
    expect(tile).toContain(MARK);
    for (const html of [tile, renderToStaticMarkup(h(LogoMark, { size: 40 }))]) {
      expect(html).not.toMatch(/labib-owl\.png|app-icon\.png/);
      // the visor was an SVG rect with a rotated group and stroked eye arcs
      expect(html).not.toContain('<svg');
      expect(html).not.toContain('stroke-linecap');
    }
  });
});
