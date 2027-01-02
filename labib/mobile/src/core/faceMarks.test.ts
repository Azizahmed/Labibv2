import { portraitSvg, type AvatarState } from '@labib/avatar';
import { describe, expect, it } from 'vitest';
import { faceLayers } from './faceMarks';
import { starSide } from './leaderStar';

const drawn = (state: AvatarState) => portraitSvg('man-1', 0xa3738b, { id: 'f', state });
const inside = (svg: string) => svg.replace(/^<svg[^>]*>|<\/svg>$/g, '');

describe('a face’s mark, taken apart to move it', () => {
  const states: [AvatarState, string[]][] = [
    ['thinking', ['dot', 'dot', 'dot']],
    ['writing', ['ink']],
    ['working', ['cog']],
    ['notification', ['ping']],
  ];
  it.each(states)('%s', (state, moves) => {
    const xml = drawn(state);
    const { face, still, moving } = faceLayers(xml);
    expect(moving.map((m) => m.move)).toEqual(moves);
    // the face keeps the character and loses the mark
    expect(face).toContain('<image');
    expect(face).not.toMatch(/ff-(badge|thinking|ink|cog|ping)/);
    expect(face.endsWith('</svg>')).toBe(true);
    // every shape of the drawing is in one layer or another: at rest it is the same picture
    const shapes = (s: string) => (s.match(/<(rect|circle|path|image)\b/g) ?? []).length;
    expect(shapes(face) + shapes(still ?? '') + moving.reduce((n, m) => n + shapes(inside(m.xml)), 0)).toBe(shapes(xml));
  });
  it('leaves a face with no mark as it is', () => {
    expect(faceLayers(drawn('idle'))).toEqual({ face: drawn('idle'), still: null, moving: [] });
  });
  it('moves a leader’s star off the corner the mark is in', () => {
    expect(starSide(false, false, true)).toBe('left');
    expect(starSide(true, false, true)).toBe('left');
    expect(starSide(false, false, false)).toBe('right');
  });
});
