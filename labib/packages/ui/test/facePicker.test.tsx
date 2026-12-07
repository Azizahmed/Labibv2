import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, describe, expect, it } from 'vitest';
import { CHARACTERS, DEFAULT_FACE, EXPRESSIONS, PAGE_SWATCHES, PICKER_SHAPES, characterStyle, checkStyle, shapeStyle, studio, surpriseRandom } from '@labib/avatar';
import { installTranslations } from '../src/i18n';
import { FacePicker, pickShapeFor, wearsCharacter, wearsShape } from '../src/FacePicker';

beforeAll(() => installTranslations());
const html = (value = DEFAULT_FACE) => renderToStaticMarkup(createElement(FacePicker, { value, onChange: () => undefined }));

describe('the face picker', () => {
  it('offers every character, shape, colour and expression, and the eye size', () => {
    const out = html();
    expect(out.match(/role="radio"/g)?.length).toBe(CHARACTERS.length + PICKER_SHAPES.length + PAGE_SWATCHES.length + EXPRESSIONS.length);
    expect(out).toContain('type="range"');
    expect(out).toContain('min="0.7"');
    expect(out).toContain('max="1.6"');
  });

  it('offers no owl among the shapes (wave 2 item 9), in either language', () => {
    expect(PICKER_SHAPES).not.toContain('owl');
    expect(html()).not.toMatch(/aria-label="(Owl|بومة)"/);
    expect(html()).toContain('aria-label="Circle"');
  });

  it('has the Surprise me button', () => {
    expect(html()).toContain('Surprise me');
  });

  it('marks what the face wears: its body, colour and expression', () => {
    const out = html(shapeStyle('cloud', 7));
    expect(out.match(/aria-checked="true"/g)?.length).toBe(3); // the shape, its swatch and the expression (`own`)
  });

  it('uses logical properties only (the page reads right to left in Arabic)', async () => {
    const { readFileSync } = await import('node:fs');
    // (two lines clear the window's own controls, which sit on a physical edge: marked `/* physical */`)
    const css = readFileSync(new URL('../src/ui.css', import.meta.url), 'utf8').split('\n').filter((l) => !l.includes('/* physical */')).join('\n');
    expect(css).not.toMatch(/(^|[\s;{])(margin|padding)-(left|right)\s*:/m);
    expect(css).not.toMatch(/(^|[\s;{])(left|right)\s*:/m);
    expect(css).not.toMatch(/text-align\s*:\s*(left|right)/);
    expect(css).not.toMatch(/border-(left|right)/);
  });
});

describe('what a pick does (the studio\'s operations)', () => {
  it('a shape takes the colour the face shows', () => {
    const cloud = pickShapeFor(shapeStyle('circle', 4), 'cloud');
    expect(cloud).toMatchObject({ shape: 'cloud', colour: 4, character: null });
    expect(pickShapeFor(characterStyle('fred'), 'cloud').shape).toBe('cloud');
    expect(wearsShape(cloud, 'cloud')).toBe(true);
    expect(wearsShape(characterStyle('fred'), 'cloud')).toBe(false);
  });

  it('a character is picked whole, and a colour over a character makes it its own body shape in that colour', () => {
    const fred = studio.pickCharacter(shapeStyle('cloud', 4), 'fred');
    expect(fred).toMatchObject({ character: 'fred', shape: null, colour: null });
    expect(wearsCharacter(fred, 'fred')).toBe(true);
    const tinted = studio.pickColour(fred, 3);
    expect(tinted.character).toBeNull();
    expect(tinted.shape).not.toBeNull();
    expect(tinted.colour).toBe(3);
    expect(checkStyle(tinted)).toBeNull();
  });

  it('the eye size moves in steps and stays in range', () => {
    expect(studio.setEyeSize(DEFAULT_FACE, 9).eyeSize).toBe(1.6);
    expect(studio.setEyeSize(DEFAULT_FACE, 0).eyeSize).toBe(0.7);
    expect(studio.setEyeSize(DEFAULT_FACE, 1.23).eyeSize).toBe(1.25);
  });

  it('Surprise me draws a face that keeps the rules and is not the body it had', () => {
    let seed = 1;
    const rng = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    let now = DEFAULT_FACE;
    for (let i = 0; i < 40; i++) {
      const next = surpriseRandom(now, rng);
      expect(checkStyle(next)).toBeNull();
      expect(next.character === now.character && next.shape === now.shape && next.colour === now.colour).toBe(false);
      now = next;
    }
  });
});
