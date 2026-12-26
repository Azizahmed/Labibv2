import { describe, expect, it } from 'vitest';
import {
  PORTRAITS, avatarForBot, followName, genderOfName, genderOfPortrait, isPortrait, portraitStyle, portraitsFor, savedFace, shapeStyle, suitName, surpriseRandom,
  type AvatarStyle,
} from '../src/core';

const of = (s: AvatarStyle) => (isPortrait(s.character) ? genderOfPortrait(s.character) : null);

describe('a man’s name wears a man’s face, a woman’s a woman’s (the owner, 2026-12-26)', () => {
  it('reads names in both languages', () => {
    for (const n of ['محمد', 'فهد', 'عبدالله', 'عبد الرحمن', 'أبو خالد', 'حمزة', 'حمزه', 'مصطفى', 'علاء', 'علي', 'لبيب', 'المهندس سعد', 'Mohammed', 'Fahad', 'Abdulaziz', 'abu-ali', 'John']) expect(genderOfName(n), n).toBe('male');
    for (const n of ['سارة', 'ساره', 'نورة', 'نوره', 'فاطمه', 'نور', 'جود', 'هند', 'ليلى', 'هيفاء', 'مها', 'أم خالد', 'العنود', 'الدكتورة ريم', 'Sarah', 'Nour', 'Jood']) expect(genderOfName(n), n).toBe('female');
    for (const n of ['', '  ', 'س', 'سا', 'Scout', 'Research bot', '42', '🙂']) expect(genderOfName(n), n).toBeUndefined();
  });

  it('has faces for both, every character in one of them', () => {
    expect([...portraitsFor('male'), ...portraitsFor('female')].sort()).toEqual([...PORTRAITS].sort());
    expect(portraitsFor(undefined)).toEqual(PORTRAITS);
  });

  it('draws and derives only faces that suit the name', () => {
    for (let n = 0; n < 60; n++) {
      expect(of(surpriseRandom(null, () => n / 60, 'female'))).toBe('female');
      expect(of(surpriseRandom(portraitStyle('man-1'), () => n / 60, 'male'))).toBe('male');
      expect(of(avatarForBot({ id: `bot-${n}`, name: 'سارة' }))).toBe('female');
      expect(of(avatarForBot({ id: `bot-${n}`, name: 'محمد' }))).toBe('male');
      expect(avatarForBot({ id: `bot-${n}`, name: 'Scout' })).toEqual(avatarForBot({ id: `bot-${n}` }));
    }
  });

  it('keeps the background, and gives the same face each time', () => {
    const s = suitName(portraitStyle('man-1', 14), 'سارة');
    expect(of(s)).toBe('female');
    expect(s.colour).toBe(14);
    expect(suitName(portraitStyle('man-1', 14), 'سارة')).toEqual(s);
    expect(suitName(s, 'سارة')).toBe(s);
  });

  it('leaves a face somebody picked, and moves an older look over to one that suits', () => {
    const picked = portraitStyle('man-3');
    expect(avatarForBot({ id: 'b', name: 'سارة', avatarStyle: picked })).toEqual(picked);
    for (const name of ['سارة', 'محمد']) for (let c = 0; c < 10; c++) expect(of(savedFace(shapeStyle('cloud', c), name)!)).toBe(genderOfName(name));
    expect(savedFace({ shape: 'nothing' }, 'سارة')).toBeNull();
  });

  it('follows a name as it changes gender, and only then', () => {
    const drawn = portraitStyle('woman-3', 15);
    const man = followName(drawn, drawn, '', 'محمد');
    expect(of(man)).toBe('male');
    // back to the face that was chosen, not to another woman
    expect(followName(man, drawn, 'محمد', 'سارة')).toEqual(drawn);
    // a woman picked by hand for محمد stays while he is still a man's name, or the name says nothing
    expect(followName(drawn, drawn, 'محمد', 'محمد علي')).toBe(drawn);
    expect(followName(drawn, drawn, 'محمد', 'Scout')).toBe(drawn);
  });
});
