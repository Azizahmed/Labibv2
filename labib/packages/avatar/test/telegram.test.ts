import { describe, expect, it } from 'vitest';
import { APPUBOT_DEFAULT_COLOUR, avatarForBot, portraitFor, portraitStyle, telegramPhoto, writeLine } from '../src/core';

describe('telegramPhoto', () => {
  it('draws the bot\'s saved face on a full square of its background, as large as asked', () => {
    const photo = telegramPhoto({ id: 'b1', avatarStyle: portraitStyle('man-7', 14) }, 640);
    expect(photo.svg).toMatch(/^<svg class="ff" viewBox="0 0 100 100" width="640" height="640"/);
    expect(photo.svg).toContain('height="100" rx="0"');
    expect(photo.svg).not.toContain('100%');
    expect(photo.key).toBe(`lb2:${writeLine(portraitStyle('man-7', 14))}`);
  });

  it('has the key change exactly when the face does', () => {
    const a = telegramPhoto({ id: 'b1', avatarStyle: portraitStyle('man-7', 14) }, 640).key;
    expect(telegramPhoto({ id: 'b1', avatarStyle: portraitStyle('man-7', 14) }, 320).key).toBe(a);
    expect(telegramPhoto({ id: 'b1', avatarStyle: portraitStyle('man-7', 15) }, 640).key).not.toBe(a);
    expect(telegramPhoto({ id: 'b1', avatarStyle: portraitStyle('man-8', 14) }, 640).key).not.toBe(a);
  });

  it('wears the derived face when the bot has none, the same one each time', () => {
    const a = telegramPhoto({ id: 'bot-9' }, 640);
    expect(a.key).toBe(`lb2:${writeLine(portraitFor('bot-9'))}`);
    expect(telegramPhoto({ id: 'bot-9' }, 640)).toEqual(a);
  });

  it('draws no robot: no visor and no AppuBot body, only the kit\'s markup', () => {
    for (const id of ['a', 'b', 'c', 'd', 'e']) {
      const svg = telegramPhoto({ id }, 640).svg;
      expect(svg).not.toMatch(/visor|ab-bot/);
      expect(svg).toContain('class="ff-body"');
    }
  });
});

describe('AppuBot\'s default colour', () => {
  it('is not a choice: it never puts a bot on orange', () => {
    expect(APPUBOT_DEFAULT_COLOUR).toBe('#ee7944');
    for (const c of ['#ee7944', '#EE7944', ' #ee7944 ']) expect(avatarForBot({ id: 'b3', color: c })).toEqual(portraitFor('b3'));
  });

  it('still honours a colour somebody chose', () => {
    expect(avatarForBot({ id: 'b3', color: '#FF4A5A' }).colour).toBe(15);
    expect(avatarForBot({ id: 'b3', color: '#FF7A1F' })).not.toEqual(portraitFor('b3'));
  });
});
