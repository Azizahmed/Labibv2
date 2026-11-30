import { describe, expect, it } from 'vitest';
import { callActivity, callFace, faceColour } from './callFace';

const bot = (id: string, color: string, avatarStyle?: unknown) => ({ id, color, shape: 'circle', characterId: undefined, avatarStyle }) as never;

describe('the agent’s face in its call', () => {
  it('tints the orb with the face’s own colour', () => {
    const c = faceColour(callFace(bot('bot_a', '#2563eb')));
    expect(c).toMatch(/^#[0-9a-f]{6}$/);
    // the same agent, the same colour; a saved face decides it
    expect(faceColour(callFace(bot('bot_a', '#2563eb')))).toBe(c);
    const saved = { character: null, shape: 'circle', colour: 0, expression: 'own', eyeSize: 1 };
    expect(faceColour(callFace(bot('bot_b', '#000000', saved)))).toBe(faceColour(callFace(bot('bot_c', '#ffffff', saved))));
  });
  it('thinks and talks with the call', () => {
    expect(callActivity('listening')).toEqual({});
    expect(callActivity('thinking')).toEqual({ turn: 'thinking' });
    expect(callActivity('speaking')).toEqual({ turn: 'writing' });
  });
});
