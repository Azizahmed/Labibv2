/** What Labib added to AppuBot's protocol: a bot's `avatarStyle` and a group's `hopsMax`. */
import { BotSchema, GROUP_HOPS_LIMIT, GROUP_HOPS_MAX, GroupSchema, Methods, groupHopsDefault, groupHopsMax } from '@appubot/protocol';
import { describe, expect, it } from 'vitest';

const bot = { id: 'bot_1', slug: 'b', name: 'B', providerId: 'claude-code', workspace: '/w', createdAt: 1, updatedAt: 1 };
const style = { character: 'woman-3', shape: null, colour: 14, expression: 'own', eyeSize: 1 };

describe('Bot.avatarStyle', () => {
  it('is optional, so a bot saved before it still parses', () => {
    const parsed = BotSchema.parse(bot);
    expect(parsed.avatarStyle).toBeUndefined();
  });

  it('keeps a style that follows the avatar rules, and reads the Rust side\'s eye_size', () => {
    expect(BotSchema.parse({ ...bot, avatarStyle: style }).avatarStyle).toEqual(style);
    expect(BotSchema.parse({ ...bot, avatarStyle: { ...style, eyeSize: undefined, eye_size: 1 } }).avatarStyle).toEqual(style);
    // what it wrote reads back as itself
    const once = BotSchema.parse({ ...bot, avatarStyle: style }).avatarStyle;
    expect(BotSchema.parse({ ...bot, avatarStyle: once }).avatarStyle).toEqual(style);
  });

  it('reads a face saved before the characters as one of them, the same one each time', () => {
    const old = { character: null, shape: 'cloud', colour: 7, expression: 'happy', eyeSize: 1.1 };
    const read = BotSchema.parse({ ...bot, avatarStyle: old }).avatarStyle;
    expect(read?.character).toMatch(/^(man|woman)-\d+$/);
    expect(BotSchema.parse({ ...bot, avatarStyle: old }).avatarStyle).toEqual(read);
  });

  it('ignores a style that breaks them (never an error)', () => {
    for (const broken of [{ shape: 'blob' }, { character: 'man-1', colour: 3 }, { character: 'man-99' }, { character: 'fred', shape: 'cloud' }, { character: 'fred', colour: 3 }, { shape: 'owl', colour: 13 }, { shape: 'owl', eyeSize: 9 }, 'cloud', 4, [], {}, null]) {
      const r = BotSchema.safeParse({ ...bot, avatarStyle: broken });
      expect(r.success).toBe(true);
      expect(r.success && r.data.avatarStyle).toBeUndefined();
    }
  });

  it('is taken by bots.create and bots.update, and lets bots.update leave it out', () => {
    expect(Methods['bots.create'].params.parse({ name: 'x', providerId: 'claude-code', avatarStyle: style }).avatarStyle).toEqual(style);
    expect(Methods['bots.create'].params.parse({ name: 'x', providerId: 'claude-code' }).avatarStyle).toBeUndefined();
    expect(Methods['bots.update'].params.parse({ id: 'b', patch: { avatarStyle: style } }).patch.avatarStyle).toEqual(style);
    const none = Methods['bots.update'].params.parse({ id: 'b', patch: { name: 'y' } }).patch;
    expect('avatarStyle' in none).toBe(false);
  });
});

describe('Group.hopsMax', () => {
  const group = { id: 'grp_1', name: 'G', createdAt: 1, updatedAt: 1 };

  it('is optional, from 1 to the limit', () => {
    expect(GroupSchema.parse(group).hopsMax).toBeUndefined();
    expect(GroupSchema.parse({ ...group, hopsMax: 4 }).hopsMax).toBe(4);
    expect(GroupSchema.safeParse({ ...group, hopsMax: 0 }).success).toBe(false);
    expect(GroupSchema.safeParse({ ...group, hopsMax: GROUP_HOPS_LIMIT + 1 }).success).toBe(false);
    expect(GROUP_HOPS_LIMIT).toBeGreaterThanOrEqual(GROUP_HOPS_MAX);
  });

  it('defaults to 3 per member, within 1 to the limit, unless the room sets its own', () => {
    expect(groupHopsDefault(3)).toBe(9);
    expect(groupHopsDefault(4)).toBe(12);
    expect(groupHopsDefault(0)).toBe(1);
    expect(groupHopsDefault(30)).toBe(GROUP_HOPS_LIMIT);
    expect(groupHopsMax({ botIds: ['a', 'b', 'c'] })).toBe(9);
    expect(groupHopsMax({ botIds: ['a', 'b', 'c'], hopsMax: 20 })).toBe(20);
  });

  it('is taken by groups.create and groups.update (0 there goes back to the global limit)', () => {
    expect(Methods['groups.create'].params.parse({ name: 'x', botIds: ['a'], hopsMax: 5 }).hopsMax).toBe(5);
    expect(Methods['groups.update'].params.parse({ id: 'g', patch: { hopsMax: 0 } }).patch.hopsMax).toBe(0);
    expect(Methods['groups.update'].params.safeParse({ id: 'g', patch: { hopsMax: 99 } }).success).toBe(false);
  });
});
