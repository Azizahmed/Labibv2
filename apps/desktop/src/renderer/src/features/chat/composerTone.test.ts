import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { MicSolid, VoiceWave } from '../../components/ui/icons';

const composer = readFileSync(join(__dirname, 'Composer.tsx'), 'utf8');

describe('the composer\'s round button', () => {
  it('takes the theme\'s accent on send, voice mode and stop, as the main buttons do', () => {
    expect(composer).toContain("const roundStyle = { backgroundColor: 'var(--ab-primary)', color: 'var(--ab-primary-fg)' };");
    expect(composer.match(/className=\{(?:ROUND|cn\(ROUND, 'chat-round'\))\}\s*style=\{roundStyle\}/g)).toHaveLength(5);
  });

  it('draws voice mode as five bars, the 2nd and 4th tallest, the middle half as tall, the outer two short', () => {
    const bars = [...renderToStaticMarkup(createElement(VoiceWave)).matchAll(/y1="([\d.]+)" y2="([\d.]+)"/g)].map((m) => Number(m[2]) - Number(m[1]));
    expect(bars).toHaveLength(5);
    const [a = 0, b = 0, c = 0, d = 0, e = 0] = bars;
    expect(b).toBe(d);
    expect(a).toBe(e);
    expect(b).toBeGreaterThan(c * 2 - 0.5);
    expect(c).toBeGreaterThan(a);
  });

  it('draws the mic as a filled capsule', () => {
    expect(renderToStaticMarkup(createElement(MicSolid))).toMatch(/<rect [^>]*rx="3.75" fill="currentColor"/);
  });
});
