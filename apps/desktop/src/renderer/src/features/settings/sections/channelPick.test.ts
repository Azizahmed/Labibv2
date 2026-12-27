/** LABIB: Settings › Connectivity's dropdowns: what each agent is on, and the one the page opens on. */
import { describe, expect, it } from 'vitest';
import type { Bot, Channel, Messenger } from '@appubot/protocol';
import { channelsOf, firstAgent, telegramOf } from './ChannelPick';

const bots = ['a', 'b', 'c'].map((id) => ({ id, name: id.toUpperCase() })) as Bot[];
const tg = (botId: string | undefined, botUsername?: string) => ({ id: `t_${botId}`, enabled: true, status: 'running', allowedUsers: [], ...(botId ? { botId } : {}), ...(botUsername ? { botUsername } : {}) }) as Channel;
const on = (botId: string, kind: string) => ({ id: `${kind}_${botId}`, kind, botId }) as Messenger;

describe('the channel dropdowns', () => {
  it('say what each agent is connected to', () => {
    const channels = [tg('b', 'b_bot'), tg('c')];
    const messengers = [on('b', 'whatsapp'), on('b', 'slack'), on('a', 'discord')];
    expect(channelsOf(bots, channels, messengers, 'b')).toEqual(['Telegram', 'WhatsApp', 'Slack']);
    expect(channelsOf(bots, channels, messengers, 'a')).toEqual(['Discord']);
    // a Telegram channel without its token yet isn't connected
    expect(channelsOf(bots, channels, messengers, 'c')).toEqual([]);
  });
  it('a Telegram bot whose agent is gone, or was never picked, answers as the first agent', () => {
    expect(telegramOf(bots, [tg(undefined, 'x')], 'a')?.botUsername).toBe('x');
    expect(telegramOf(bots, [tg('gone', 'x')], 'a')?.botUsername).toBe('x');
    expect(telegramOf(bots, [tg('gone', 'x')], 'b')).toBeUndefined();
  });
  it('the page opens on the first agent that is on a channel, else the first', () => {
    expect(firstAgent(bots, [], [on('c', 'slack')])).toBe('c');
    expect(firstAgent(bots, [], [])).toBe('a');
    expect(firstAgent([], [], [])).toBeUndefined();
  });
});
