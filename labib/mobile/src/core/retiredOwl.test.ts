/**
 * The owl is no longer a face (the owner, wave 2 item 9). A computer from before still sends a bot that wears it:
 * the phone reads it as the circle in the bot's own colour, the same way the desktop does, and never draws the owl.
 */
import { describe, expect, it } from 'vitest';
import { avatarForBot, body, styleSvg } from '@labib/avatar';
import { BotSchema } from '@appubot/protocol';

const now = Date.now();
const fromOldComputer = {
  id: 'bot_owl', slug: 'owl', name: 'Huda', workspace: '/w', providerId: 'claude-code', createdAt: now, updatedAt: now,
  avatarStyle: { character: null, shape: 'owl', colour: 7, expression: 'happy', eye_size: 1 },
};

describe('a bot that wore the owl, on the phone', () => {
  it('reads as the circle in its own colour and face', () => {
    const bot = BotSchema.parse(fromOldComputer);
    expect(bot.avatarStyle).toMatchObject({ shape: 'circle', colour: 7, expression: 'happy' });
    const face = avatarForBot({ id: bot.id, color: bot.color, avatarStyle: fromOldComputer.avatarStyle });
    expect(face).toMatchObject({ shape: 'circle', colour: 7 });
    const svg = styleSvg(face, { id: 'o' });
    expect(svg).toContain(body('circle').d);
    expect(svg).not.toContain(body('owl').d);
  });
});
