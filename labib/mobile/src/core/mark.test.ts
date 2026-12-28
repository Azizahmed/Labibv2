import { describe, expect, test } from 'vitest';
import { LOGO_COLORS, LOGO_COLORS_DARK } from '@labib/brand';
import { markXml } from './mark';

describe('Labib’s face on the first screens', () => {
  test('every state is one face with its colours on the shapes: a phone reads no style sheet', () => {
    for (const kind of ['labib', 'computer', 'phone', 'cloud'] as const) {
      for (const eyes of ['open', 'closed', 'down', 'start', 'end', 'happy'] as const) {
        const { xml, ratio } = markXml(kind, eyes, 'light');
        expect(xml, `${kind} ${eyes}`).not.toContain('class=');
        expect(xml).toContain(LOGO_COLORS.eyes);
        expect(ratio).toBeGreaterThan(0.4);
      }
    }
    expect(markXml('labib', 'open', 'dark').xml.match(/<rect/g)).toHaveLength(3);
  });

  test('it is reversed on a dark page: a white tile with charcoal eyes', () => {
    const fills = (scheme: 'light' | 'dark') => [...markXml('labib', 'open', scheme).xml.matchAll(/fill="(#[0-9a-f]+)"/g)].map((m) => m[1]);
    expect(fills('light')).toEqual([LOGO_COLORS.tile, LOGO_COLORS.eyes, LOGO_COLORS.eyes]);
    expect(fills('dark')).toEqual([LOGO_COLORS_DARK.tile, LOGO_COLORS_DARK.eyes, LOGO_COLORS_DARK.eyes]);
  });

  test('it looks towards the other one whichever way the page reads, and sleeps in grey', () => {
    expect(markXml('phone', 'end', 'light').xml).toContain('translate(5 0)');
    expect(markXml('phone', 'end', 'light', true).xml).toContain('translate(-5 0)');
    expect(markXml('cloud', 'closed', 'light').xml).not.toContain(LOGO_COLORS.tile);
  });
});
