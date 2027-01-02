import { describe, expect, test } from 'vitest';
import type { Bot, Group, GroupMessage, Message, PermissionRequest, Snapshot, Thread } from '@appubot/protocol';
import { localMessages, localTime } from '@appubot/chat-core';
import {
  applyEvent, emptyData, finishesReply, hydrate, markRead, markUnread, mergeGroupHistory, mergeHistory, putCardPart, putLearned, putMessages, settleSend, type Data,
} from './store';

const bot = (id: string): Bot => ({ id, slug: id, name: id, emoji: '🤖', color: '#2E8EFF', shape: 'circle', job: '', instructions: '', providerId: 'p', effort: 'medium', fast: false, workspace: '/w', computerUse: true, autoApprove: 'safe', appsOff: [], pinned: false, chief: false, createdAt: 1, updatedAt: 1 });
const thread = (id: string, botId: string): Thread => ({ id, botId, title: 't', providerId: 'p', cwd: '/', status: 'idle', modes: [], models: [], efforts: [], fastAvailable: false, fast: false, commands: [], source: 'mobile', lastMessagePreview: '', createdAt: 1, updatedAt: 1 });
const msg = (id: string, threadId: string, role: Message['role'], text: string, at: number, over: Partial<Message> = {}): Message => ({ id, threadId, role, parts: text ? [{ type: 'text', text }] : [], status: 'complete', via: 'desktop', createdAt: at, updatedAt: at, ...over });
const request = (id: string, botId = 'b1', threadId = 't1'): PermissionRequest => ({ id, threadId, botId, title: 'Run', kind: 'execute', content: [], options: [{ optionId: 'o1', name: 'Allow', kind: 'allow_once' }], createdAt: 1 });
const group = (id: string): Group => ({ id, name: 'G', botIds: ['b1'], lastMessagePreview: '', working: [], workingIn: {}, chats: [], createdAt: 1, updatedAt: 1 });
const gmsg = (id: string, groupId: string, at: number, over: Partial<GroupMessage> = {}): GroupMessage => ({ id, groupId, from: { kind: 'user' }, text: id, mentions: [], hop: 0, createdAt: at, ...over });

const snapshot = (over: Partial<Snapshot> = {}): Snapshot => ({ bots: [bot('b1')], threads: [thread('t1', 'b1')], providers: [], pendingPermissions: [request('r1')], groups: [group('g1')], system: { gateway: { port: 7890, hosts: [] } } as unknown as Snapshot['system'], ...over } as Snapshot);

const hello = (d = emptyData(), s = snapshot()) => applyEvent(d, 'hello', s);
const textOf = (d: Data, threadId: string, id: string) => d.messages[threadId]!.find((m) => m.id === id)!.parts.map((p) => (p.type === 'text' ? p.text : '')).join('');

describe('hello', () => {
  test('the computer’s lists become the phone’s', () => {
    const d = hello();
    expect(d.hydrated).toBe(true);
    expect(d.bots.map((b) => b.id)).toEqual(['b1']);
    expect(d.pending.map((p) => p.id)).toEqual(['r1']);
    expect(d.groups.map((g) => g.id)).toEqual(['g1']);
  });
  test('a thread the computer no longer has takes its messages with it; a send on its way stays', () => {
    let d = hello();
    d = applyEvent(d, 'message.created', msg('m1', 't1', 'user', 'hi', 10));
    d = putMessages(d, 'gone', () => [msg('m9', 'gone', 'user', 'x', 1)]);
    d = putMessages(d, 'also-gone', () => localMessages({ localId: 'local:1', threadId: 'also-gone', text: 'wait', images: [], at: 5, withReply: false }));
    const again = hello(d);
    expect(again.messages['t1']).toHaveLength(1);
    expect(again.messages['gone']).toBeUndefined();
    expect(again.messages['also-gone']).toHaveLength(1);
  });
});

describe('the snapshot itself', () => {
  // after a dropped line the computer sends only what changed in it (protocol snapshotPatch.ts): it must be as it came
  test('is never written into, whatever happens after', () => {
    const freeze = <T,>(v: T): T => { if (v && typeof v === 'object' && !Object.isFrozen(v)) { Object.freeze(v); Object.values(v).forEach(freeze); } return v; };
    const snap = freeze(snapshot());
    let d = hello(emptyData(), snap);
    const events: [Parameters<typeof applyEvent>[1], unknown][] = [
      ['message.created', msg('m1', 't1', 'user', 'hi', 10)],
      ['message.delta', { threadId: 't1', messageId: 'm2', partIndex: 0, partType: 'text', delta: 'Hello' }],
      ['message.completed', { threadId: 't1', messageId: 'm2', status: 'complete' }],
      ['thread.updated', { ...thread('t1', 'b1'), title: 'new' }], ['bot.updated', { ...bot('b1'), name: 'new' }], ['group.updated', { ...group('g1'), name: 'new' }],
      ['group.message', gmsg('x', 'g1', 5)], ['permission.resolved', { id: 'r1', optionId: 'o1' }],
      ['group.removed', { id: 'g1' }], ['thread.deleted', { id: 't1' }], ['bot.deleted', { id: 'b1' }],
    ];
    for (const [event, payload] of events) d = applyEvent(d, event, payload);
    expect(d.bots).toEqual([]);
    expect(snap).toEqual(snapshot());
  });
});

describe('a reply streaming in', () => {
  test('deltas build the text; the first needs no message.created before it', () => {
    let d = hello();
    d = applyEvent(d, 'message.delta', { threadId: 't1', messageId: 'a1', partIndex: 0, partType: 'text', delta: 'Hel', rev: 1 });
    d = applyEvent(d, 'message.delta', { threadId: 't1', messageId: 'a1', partIndex: 0, partType: 'text', delta: 'lo', rev: 2 });
    expect(textOf(d, 't1', 'a1')).toBe('Hello');
    expect(d.messages['t1']![0]!.status).toBe('streaming');
    d = applyEvent(d, 'message.completed', { threadId: 't1', messageId: 'a1', status: 'complete', rev: 3 });
    expect(d.messages['t1']![0]!.status).toBe('complete');
    // the thread's line in the list is the reply’s words
    expect(d.threads[0]!.lastMessagePreview).toBe('Hello');
  });

  test('never mutates what a screen already holds', () => {
    let d = hello();
    d = applyEvent(d, 'message.delta', { threadId: 't1', messageId: 'a1', partIndex: 0, partType: 'text', delta: 'Hel', rev: 1 });
    const before = d.messages['t1']![0]!;
    const next = applyEvent(d, 'message.delta', { threadId: 't1', messageId: 'a1', partIndex: 0, partType: 'text', delta: 'lo', rev: 2 });
    expect(before.parts[0]).toEqual({ type: 'text', text: 'Hel' });
    expect(next.messages['t1']![0]).not.toBe(before);
  });

  test('a change at or below the held revision is already in the message and is skipped', () => {
    let d = hello();
    d = applyEvent(d, 'message.created', msg('a1', 't1', 'agent', 'Hello', 10, { rev: 5, status: 'streaming' }));
    const same = applyEvent(d, 'message.delta', { threadId: 't1', messageId: 'a1', partIndex: 0, partType: 'text', delta: ' again', rev: 5 });
    expect(same).toBe(d);
    const next = applyEvent(d, 'message.delta', { threadId: 't1', messageId: 'a1', partIndex: 0, partType: 'text', delta: ' world', rev: 6 });
    expect(textOf(next, 't1', 'a1')).toBe('Hello world');
  });

  test('a tool call part is set whole, and updates replace it', () => {
    let d = hello();
    const part = (status: 'in_progress' | 'completed') => ({ type: 'tool_call' as const, toolCallId: 'tc1', title: 'Run ls', kind: 'execute' as const, status, content: [], locations: [] });
    d = applyEvent(d, 'message.part', { threadId: 't1', messageId: 'a1', partIndex: 0, part: part('in_progress'), rev: 1 });
    d = applyEvent(d, 'message.part', { threadId: 't1', messageId: 'a1', partIndex: 0, part: part('completed'), rev: 2 });
    expect(d.messages['t1']![0]!.parts).toHaveLength(1);
    expect((d.messages['t1']![0]!.parts[0] as { status: string }).status).toBe('completed');
  });

  test('a question asked is added once', () => {
    let d = hello();
    const q = { threadId: 't1', messageId: 'a1', questionId: 'q1', question: 'Which?', options: ['A', 'B'] };
    d = applyEvent(applyEvent(d, 'question.asked', q), 'question.asked', q);
    expect(d.messages['t1']![0]!.parts.filter((p) => p.type === 'question')).toHaveLength(1);
  });
});

describe('what I send', () => {
  test('the computer’s message takes the place of my local copy (by clientId), and the reply takes the working row', () => {
    let d = hello();
    const local = localMessages({ localId: 'local:abc', threadId: 't1', text: 'hello', images: [], via: 'mobile', at: localTime(Date.now(), 0), withReply: true });
    d = putMessages(d, 't1', () => local);
    expect(d.messages['t1']).toHaveLength(2);
    d = applyEvent(d, 'message.created', msg('u1', 't1', 'user', 'hello', Date.now() + 50, { clientId: 'local:abc', via: 'mobile' }));
    expect(d.messages['t1']!.map((m) => m.id)).toEqual(['u1', 'local:abc:reply']);
    d = applyEvent(d, 'message.created', msg('a1', 't1', 'agent', '', Date.now() + 60, { status: 'streaming' }));
    expect(d.messages['t1']!.map((m) => m.id)).toEqual(['u1', 'a1']);
  });

  test('chat.send answered: the real messages replace the copies', () => {
    let d = hello();
    d = putMessages(d, 't1', () => localMessages({ localId: 'local:abc', threadId: 't1', text: 'hello', images: [], via: 'mobile', at: 100, withReply: true }));
    d = settleSend(d, 't1', 'local:abc', msg('u1', 't1', 'user', 'hello', 101, { clientId: 'local:abc' }), 'a1');
    expect(d.messages['t1']!.map((m) => m.id)).toEqual(['u1', 'a1']);
  });
});

describe('history', () => {
  test('pages join in conversation order, without repeats, keeping the newer revision', () => {
    let d = hello();
    d = applyEvent(d, 'message.created', msg('m3', 't1', 'agent', 'three', 30, { rev: 4 }));
    d = mergeHistory(d, 't1', [msg('m1', 't1', 'user', 'one', 10), msg('m2', 't1', 'agent', 'two', 20), msg('m3', 't1', 'agent', 'old three', 30, { rev: 2 })], true);
    expect(d.messages['t1']!.map((m) => m.id)).toEqual(['m1', 'm2', 'm3']);
    expect(textOf(d, 't1', 'm3')).toBe('three');
    expect(d.chats['t1']).toEqual({ hasMore: true, loading: false, loaded: true });
  });
});

describe('approvals, bots, threads', () => {
  test('requests come and go', () => {
    let d = hello();
    d = applyEvent(d, 'permission.requested', request('r2'));
    expect(d.pending.map((p) => p.id)).toEqual(['r1', 'r2']);
    d = applyEvent(d, 'permission.resolved', { id: 'r1', optionId: 'o1' });
    expect(d.pending.map((p) => p.id)).toEqual(['r2']);
  });
  test('a deleted bot takes its threads, messages and requests', () => {
    let d = hello();
    d = applyEvent(d, 'message.created', msg('m1', 't1', 'user', 'hi', 1));
    d = applyEvent(d, 'bot.deleted', { id: 'b1' });
    expect(d.bots).toEqual([]);
    expect(d.threads).toEqual([]);
    expect(d.messages['t1']).toBeUndefined();
    expect(d.pending).toEqual([]);
  });
  test('updated bots and threads replace their old selves', () => {
    let d = hello();
    d = applyEvent(d, 'bot.updated', { ...bot('b1'), name: 'Renamed' });
    d = applyEvent(d, 'bot.updated', bot('b2'));
    expect(d.bots.map((b) => b.name)).toEqual(['Renamed', 'b2']);
    d = applyEvent(d, 'thread.deleted', { id: 't1' });
    expect(d.threads).toEqual([]);
  });
});

describe('groups', () => {
  test('room messages by their chat; a local copy gives way to the real one', () => {
    let d = hello();
    d = applyEvent(d, 'group.message', gmsg('local:1', 'g1', 5, { clientId: 'local:1' }));
    d = applyEvent(d, 'group.message', gmsg('real1', 'g1', 6, { clientId: 'local:1' }));
    d = applyEvent(d, 'group.message', gmsg('b1', 'g1', 7, { from: { kind: 'bot', botId: 'b1', name: 'Bot' }, chatId: 'chat2' }));
    expect(d.groupMessages['g1']!.map((m) => m.id)).toEqual(['real1']);
    expect(d.groupMessages['chat2']!.map((m) => m.id)).toEqual(['b1']);
  });
  test('history joins; removing a group clears its rooms', () => {
    let d = hello();
    d = mergeGroupHistory(d, 'g1', [gmsg('a', 'g1', 1), gmsg('b', 'g1', 2)], false);
    d = applyEvent(d, 'group.message', gmsg('c', 'g1', 3));
    expect(d.groupMessages['g1']!.map((m) => m.id)).toEqual(['a', 'b', 'c']);
    d = applyEvent(d, 'group.removed', { id: 'g1' });
    expect(d.groups).toEqual([]);
    expect(d.groupMessages['g1']).toBeUndefined();
  });
});

describe('unread', () => {
  test('a finished reply is worth a dot; a stopped one or a nothing-new run is not', () => {
    expect(finishesReply('message.completed', { threadId: 't1', messageId: 'a', status: 'complete' })).toBe('t1');
    expect(finishesReply('message.completed', { threadId: 't1', messageId: 'a', status: 'cancelled' })).toBeNull();
    expect(finishesReply('message.completed', { threadId: 't1', messageId: 'a', status: 'complete', nothingNew: true })).toBeNull();
    expect(finishesReply('message.delta', {})).toBeNull();
  });
  test('mark and clear', () => {
    let d = markUnread(hello(), 't1');
    expect(d.unread).toEqual({ t1: true });
    d = markRead(d, 't1');
    expect(d.unread).toEqual({});
    expect(markRead(d, 't1')).toBe(d);
  });
  test('unread marks survive a new hello', () => {
    const d = hydrate(markUnread(hello(), 't1'), snapshot());
    expect(d.unread).toEqual({ t1: true });
  });
});

describe('a bot’s cards and what it learned', () => {
  const card = (rev: number, done: boolean) => ({ type: 'component' as const, id: 'cmp_1', kind: 'tasks', status: 'ready' as const, props: { items: [{ id: 'a', text: 'A', done }] }, rev, text: '' });
  const withCard = () => applyEvent(hello(), 'message.created', msg('m1', 't1', 'agent', 'Here', 5, { parts: [{ type: 'text', text: 'Here' }, card(1, false)] }));
  test('a card is put in place of the one with its id (shown at once, or put back)', () => {
    const d = putCardPart(withCard(), 't1', 'm1', card(2, true));
    const part = d.messages.t1![0]!.parts[1]!;
    expect(part).toMatchObject({ rev: 2, props: { items: [{ done: true }] } });
    expect(d.messages.t1![0]!.parts[0]).toEqual({ type: 'text', text: 'Here' });
  });
  test('a card or a message that isn’t there changes nothing', () => {
    const d = withCard();
    expect(putCardPart(d, 't1', 'nope', card(2, true))).toBe(d);
    expect(putCardPart(d, 't1', 'm1', { ...card(2, true), id: 'cmp_other' })).toBe(d);
  });
  test('a lesson taken back is marked undone wherever it is', () => {
    const learned = { type: 'system' as const, text: 'Learned: answer in Arabic', level: 'info' as const, learned: { id: 'l1' } };
    const d = applyEvent(hello(), 'message.created', msg('s1', 't1', 'agent', '', 5, { via: 'system', parts: [learned] }));
    const item = { id: 'l1', kind: 'memory' as const, text: 'answer in Arabic', undoneAt: 9 };
    const after = putLearned(d, item);
    expect(after.messages.t1![0]!.parts[0]).toMatchObject({ text: 'Learned: answer in Arabic (undone)', learned: { id: 'l1', undone: true } });
    expect(putLearned(after, item)).toBe(after);
  });
  test('a suggestion kept in the person’s own words reads as learned, and one turned down as discarded', () => {
    const waits = { type: 'system' as const, text: 'Suggested lesson: check totals', level: 'info' as const, learned: { id: 'l2', status: 'waiting' as const, quote: 'you forgot the totals' } };
    const d = applyEvent(hello(), 'message.created', msg('s1', 't1', 'agent', '', 5, { via: 'system', parts: [waits] }));
    const part = (x: Data) => x.messages.t1![0]!.parts[0];
    expect(part(putLearned(d, { id: 'l2', kind: 'memory', text: 'check totals twice' }))).toEqual({ type: 'system', text: 'Learned: check totals twice', level: 'info', learned: { id: 'l2' } });
    expect(part(putLearned(d, { id: 'l2', kind: 'memory', text: 'check totals', status: 'discarded', undoneAt: 9 })))
      .toEqual({ type: 'system', text: 'Suggested lesson: check totals (discarded)', level: 'info', learned: { id: 'l2', undone: true, status: 'discarded' } });
  });
});
