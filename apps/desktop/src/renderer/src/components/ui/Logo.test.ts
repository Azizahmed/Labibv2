/**
 * LABIB: the logo inside the app is the new brand kit's mark in every look (the owner, wave 4, 2026-12-08: it replaces the
 * owl), and AppuBot's mark (its icon's visor and happy eyes, chat-core APP_MARK) is drawn nowhere.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import { labibTheme } from '@labib/ui/theme';
import { TeamTile } from '../../features/cloud/PlanParts';
import { Logo, LogoMark } from './Logo';

afterEach(() => labibTheme.set('default'));

const MARK = 'src="data:image/svg+xml;charset=utf-8,';

describe('Labib\'s logo in the app', () => {
  it('is the new mark in the original look and in the Labib theme (the owner, wave 4): no owl anywhere', () => {
    for (const look of ['default', 'labib'] as const) {
      labibTheme.set(look);
      const html = renderToStaticMarkup(h(Logo, { size: 48 }));
      expect(html).toContain(MARK);
      expect(html).not.toMatch(/app-icon\.png|labib-owl\.png/);
    }
  });

  it('in Settings › About is that mark', () => {
    const about = readFileSync(join(__dirname, '../../features/settings/sections/About.tsx'), 'utf8');
    expect(about).toMatch(/<Logo size=\{48\}/);
  });

  it('a team\'s tile wears it on the team\'s colour in every look, never the owl nor AppuBot\'s visor and eyes', () => {
    for (const look of ['default', 'labib'] as const) {
      labibTheme.set(look);
      const tile = renderToStaticMarkup(h(TeamTile, { name: 'Acme', size: 40 }));
      expect(tile).toContain(MARK);
      for (const html of [tile, renderToStaticMarkup(h(LogoMark, { size: 40 }))]) {
        expect(html).not.toMatch(/labib-owl\.png|app-icon\.png/);
        // the visor was an SVG rect with a rotated group and stroked eye arcs
        expect(html).not.toContain('<svg');
        expect(html).not.toContain('stroke-linecap');
      }
    }
  });
});
