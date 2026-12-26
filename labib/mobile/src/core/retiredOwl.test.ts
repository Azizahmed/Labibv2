/**
 * The owl is no longer a face (the owner, wave 2 item 9), nor are the shapes since the twenty characters. A computer from
 * before still sends a bot that wears one: the phone reads it as one of the characters, on the background nearest the bot's
 * own colour, the same way the desktop does, and never draws the owl.
 */
import { describe, expect, it } from 'vitest';
import { avatarForBot, body, isPortrait, styleSvg } from '@labib/avatar';
import { BotSchema } from '@appubot/protocol';

const now = Date.now();
const fromOldComputer = {
  id: 'bot_owl', slug: 'owl', name: 'Huda', workspace: '/w', providerId: 'claude-code', createdAt: now, updatedAt: now,
  avatarStyle: { character: null, shape: 'owl', colour: 7, expression: 'happy', eye_size: 1 },
};

describe('a bot that wore the owl, on the phone', () => {
  it('reads as one of the characters, on its own colour', () => {
    const bot = BotSchema.parse(fromOldComputer);
    expect(bot.avatarStyle).toMatchObject({ shape: null, colour: 14 });
    expect(isPortrait(bot.avatarStyle!.character)).toBe(true);
    const face = avatarForBot({ id: bot.id, color: bot.color, avatarStyle: fromOldComputer.avatarStyle });
    expect(face).toEqual(bot.avatarStyle);
    const svg = styleSvg(face, { id: 'o' });
    expect(svg).toContain('<image ');
    expect(svg).not.toContain(body('owl').d);
  });
});
