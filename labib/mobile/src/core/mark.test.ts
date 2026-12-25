import { describe, expect, test } from 'vitest';
import { LOGO_COLORS } from '@labib/brand';
import { markXml } from './mark';

describe('Labib’s face on the first screens', () => {
  test('every state is one face with its colours on the shapes: a phone reads no style sheet', () => {
    for (const kind of ['labib', 'computer', 'phone', 'cloud'] as const) {
      for (const eyes of ['open', 'closed', 'down', 'start', 'end', 'happy'] as const) {
        const { xml, ratio } = markXml(kind, eyes, 'light');
        expect(xml, `${kind} ${eyes}`).not.toContain('class=');
        expect(xml).toContain(LOGO_COLORS.cream);
        expect(ratio).toBeGreaterThan(0.4);
      }
    }
    expect(markXml('labib', 'open', 'dark').xml.match(/<rect/g)).toHaveLength(3);
  });

  test('it looks towards the other one whichever way the page reads, and sleeps in grey', () => {
    expect(markXml('phone', 'end', 'light').xml).toContain('translate(5 0)');
    expect(markXml('phone', 'end', 'light', true).xml).toContain('translate(-5 0)');
    expect(markXml('cloud', 'closed', 'light').xml).not.toContain(LOGO_COLORS.sage);
  });
});
