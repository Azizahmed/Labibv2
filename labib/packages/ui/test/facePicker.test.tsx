import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, describe, expect, it } from 'vitest';
import { TRANSLATIONS, addTranslations, setLocale } from '@appubot/chat-core';
import { starterCards } from '@labib/catalogue';
import { bundledCatalogue } from '../src/catalogueData';
import { styleOfFace, teamCards } from '../src/teams';
import { BACKDROPS, COLOURS, DEFAULT_FACE, PORTRAITS, checkStyle, genderOfName, genderOfPortrait, isPortrait, portraitStyle, shapeStyle, studio, surpriseRandom } from '@labib/avatar';
import { AR, EN, installTranslations } from '../src/i18n';
import { FacePicker, wearsPortrait } from '../src/FacePicker';

beforeAll(() => { installTranslations(); addTranslations(TRANSLATIONS); });
const html = (value = DEFAULT_FACE) => renderToStaticMarkup(createElement(FacePicker, { value, onChange: () => undefined }));

describe('the face picker', () => {
  it('offers the twenty characters and the twelve backgrounds, and nothing that would alter a character', () => {
    const out = html();
    expect(out.match(/role="radio"/g)).toHaveLength(20 + 12);
    expect(out.match(/class="lb-tile"/g)).toHaveLength(PORTRAITS.length);
    expect(out.match(/class="lb-swatch"/g)).toHaveLength(BACKDROPS.length);
    expect(out).not.toContain('type="range"');
    expect(out).toContain('Surprise me');
  });

  it('offers the owner’s eleven colours and Labib’s green', () => {
    expect(BACKDROPS.map((n) => COLOURS[n])).toEqual(['#5a8f7b', '#527999', '#9e5a63', '#b07d5b', '#7a7296', '#649bb5', '#a3738b', '#b5a46d', '#4a8b8c', '#b3726b', '#e2e5e9', '#6e9072']);
    const out = html();
    for (const name of ['Green', 'Light grey', 'Labib green']) expect(out).toContain(`aria-label="${name}"`);
  });

  it('gives every ready agent and team member a face of its name’s gender, in both languages', () => {
    const wrong: string[] = [];
    for (const lang of ['ar', 'en'] as const) {
      const all = [...starterCards(bundledCatalogue(), lang), ...teamCards(bundledCatalogue(), lang).flatMap((team) => team.members)];
      expect(all.length).toBeGreaterThan(80);
      for (const { name, face } of all) {
        const who = styleOfFace(face).character;
        if (!isPortrait(who) || genderOfPortrait(who) !== genderOfName(name)) wrong.push(`${name}: ${who} (${genderOfName(name)})`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it('names every character and background in both languages', async () => {
    for (const table of [EN, AR]) {
      for (const p of PORTRAITS) expect(table[`labib.face.who.${p}`]).toBeTruthy();
      expect(new Set(PORTRAITS.map((p) => table[`labib.face.who.${p}`])).size).toBe(PORTRAITS.length);
      for (const n of BACKDROPS) expect(table[`labib.face.bg.${n}`]).toBeTruthy();
    }
    setLocale('ar');
    await new Promise((r) => setTimeout(r, 50));
    expect(html()).toContain('aria-label="أخضر لبيب"');
    setLocale('en');
  });

  it('marks the character worn and the background picked; a character on the background it comes on has that one marked', () => {
    expect(html(portraitStyle('man-1')).match(/aria-checked="true"/g)).toHaveLength(2);
    expect(html(portraitStyle('man-1'))).toContain('aria-checked="true" aria-label="Dusty pink"');
    const out = html(portraitStyle('woman-3', 23));
    expect(out.match(/aria-checked="true"/g)).toHaveLength(2);
    expect(out).toContain('aria-checked="true" aria-label="Light grey"');
  });

  it('shows a face saved before the characters as the character it is drawn as now', () => {
    expect(html(shapeStyle('cloud', 7)).match(/aria-checked="true"/g)).toHaveLength(2);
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
  it('a character comes as it was drawn, on its own background', () => {
    const picked = studio.pickCharacter(portraitStyle('man-1', 14), 'woman-5');
    expect(picked).toMatchObject({ character: 'woman-5', shape: null, colour: null });
    expect(wearsPortrait(picked, 'woman-5')).toBe(true);
  });

  it('a background keeps the person', () => {
    for (const n of BACKDROPS) {
      const next = studio.pickColour(portraitStyle('man-4'), n);
      expect(next).toMatchObject({ character: 'man-4', colour: n });
      expect(checkStyle(next)).toBeNull();
    }
  });

  it('Surprise me draws another character each time, within the rules', () => {
    let seed = 1;
    const rng = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    let now = DEFAULT_FACE;
    for (let i = 0; i < 40; i++) {
      const next = surpriseRandom(now, rng);
      expect(checkStyle(next)).toBeNull();
      expect(next.character).not.toBe(now.character);
      now = next;
    }
  });
});
