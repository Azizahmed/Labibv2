import { describe, expect, it } from 'vitest';
import { Methods } from '@appubot/protocol';
import { genderOfPortrait, isPortrait } from '@labib/avatar/core';
import { suitIncomingFace } from './incomingFace';

const COLOURS = [0, 1, 2, 3, 4, 5, 6, 7];
const old = (colour: number) => ({ character: null, shape: 'cloud', colour, expression: 'happy', eye_size: 1.2 });
const none = () => undefined;
const gender = (face: unknown) => { const c = (face as { character: never }).character; return isPortrait(c) ? genderOfPortrait(c) : c; };

describe('a face from an older app (incomingFace.ts)', () => {
  it('becomes one that suits the name, for a new agent', () => {
    for (const [name, want] of [['Ada', 'female'], ['نوره', 'female'], ['Fahad', 'male'], ['محمد', 'male']] as const) for (const c of COLOURS) {
      const p = Methods['bots.create'].params.parse(suitIncomingFace('bots.create', { name, providerId: 'claude-code', avatarStyle: old(c) }, none));
      expect(gender(p.avatarStyle), `${name} ${c}`).toBe(want);
    }
  });

  it('and for a change to one there already, by its new name or the one it has', () => {
    const face = (patch: object) => Methods['bots.update'].params.parse(suitIncomingFace('bots.update', { id: 'b', patch }, () => 'Fahad')).patch.avatarStyle;
    for (const c of COLOURS) {
      expect(gender(face({ avatarStyle: old(c) }))).toBe('male');
      expect(gender(face({ name: 'Sarah', avatarStyle: old(c) }))).toBe('female');
    }
  });

  it('leaves a picked character, no face, and every other request as they are', () => {
    const picked = { character: 'man-8', shape: null, colour: 3, expression: 'own', eyeSize: 1 };
    expect(suitIncomingFace('bots.create', { name: 'Ada', avatarStyle: picked }, none)).toEqual({ name: 'Ada', avatarStyle: picked });
    for (const [m, p] of [['bots.create', { name: 'Ada' }], ['bots.update', { id: 'b', patch: { avatarStyle: null } }], ['chat.send', { avatarStyle: old(1) }], ['bots.create', 'nonsense'], ['bots.update', undefined]] as const) {
      expect(suitIncomingFace(m, p, none)).toBe(p);
    }
  });
});
