import { describe, expect, test } from 'vitest';
import type { Bot, Group, Thread } from '@appubot/protocol';
import { buildHomeRoster } from './rosterHome';

const bot = (id: string, name: string, o: Partial<Bot> = {}): Bot => ({
  id, slug: id, name, emoji: '', color: '#c88840', shape: 'circle', job: '', instructions: '', providerId: 'claude-code',
  effort: 'medium', fast: false, workspace: `/w/${id}`, computerUse: true, autoApprove: 'safe', appsOff: [], chief: false,
  pinned: false, createdAt: 100, updatedAt: 100, ...o,
} as Bot);

const thread = (id: string, botId: string, updatedAt: number, lastMessagePreview = ''): Thread => ({
  id, botId, title: id, providerId: 'claude-code', cwd: '/', status: 'idle', modes: [], models: [], efforts: [],
  fastAvailable: false, fast: false, commands: [], source: 'desktop', lastMessagePreview,
  createdAt: updatedAt - 10, updatedAt,
} as Thread);

const group = (id: string, name: string, lastActiveAt: number, o: Partial<Group> = {}): Group => ({
  id, name, botIds: ['b1'], lastMessagePreview: '', working: [], workingIn: {}, chats: [],
  createdAt: lastActiveAt - 10, updatedAt: lastActiveAt, lastActiveAt, ...o,
} as Group);

describe('home roster model', () => {
  test('puts pinned bots in the hero (office manager first) and merges unpinned bots + groups newest first', () => {
    const bots = [
      bot('b1', 'Koko', { createdAt: 100 }),
      bot('b2', 'Appu', { pinned: true, createdAt: 50 }),
      bot('b3', 'Labib', { pinned: true, createdAt: 90 }),
      bot('b4', 'Fig', { createdAt: 200 }),
    ];
    const threads = [
      thread('t1', 'b1', 500, '**Done** checking'),
      thread('t4', 'b4', 300, 'Waiting'),
    ];
    const groups = [group('g1', 'Marketing Room', 400, { role: 'Campaigns' })];

    const res = buildHomeRoster({ bots, threads, groups, unread: { t1: true }, waiting: new Set(), managerId: 'b3' });
    expect(res.pinned.map((r) => r.bot.id)).toEqual(['b3', 'b2']);
    expect(res.items.map((x) => (x.kind === 'bot' ? `${x.row.bot.id}:${x.preview}` : `${x.group.id}:${x.preview}`))).toEqual([
      'b1:Done checking',
      'g1:Campaigns',
      'b4:Waiting',
    ]);
  });

  test('search folds pinned matches into the flat list and matches Arabic/English names and previews', () => {
    const bots = [
      bot('b1', 'لبيب', { pinned: true, role: 'مدير المكتب' }),
      bot('b2', 'Koko', { job: 'Code helper' }),
    ];
    const threads = [thread('t2', 'b2', 500, 'Usage credits error')];
    const groups = [group('g1', 'Design Team', 600)];

    expect(buildHomeRoster({ bots, threads, groups, unread: {}, waiting: new Set(), managerId: 'b1', query: 'لبيب' })).toMatchObject({
      pinned: [],
      items: [{ kind: 'bot', row: { bot: { id: 'b1' } } }],
    });
    expect(buildHomeRoster({ bots, threads, groups, unread: {}, waiting: new Set(), managerId: 'b1', query: 'credits' })).toMatchObject({
      pinned: [],
      items: [{ kind: 'bot', row: { bot: { id: 'b2' } } }],
    });
    expect(buildHomeRoster({ bots, threads, groups, unread: {}, waiting: new Set(), managerId: 'b1', query: 'design' })).toMatchObject({
      pinned: [],
      items: [{ kind: 'group', group: { id: 'g1' } }],
    });
  });
});
