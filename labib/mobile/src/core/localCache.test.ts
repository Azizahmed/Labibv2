import { describe, expect, test } from 'vitest';
import type { GroupMessage, Message, Note, NoteSummary, SharedPage, Thread } from '@appubot/protocol';
import { lightenMessage, parseMobileCache, serializeMobileCache } from './localCache';
import { emptyData } from './store';

const thread = (id: string, botId: string, at: number): Thread => ({
  id, botId, title: id, providerId: 'p', cwd: '/', status: 'idle',
  modes: [], models: [], efforts: [], fastAvailable: false, fast: false,
  commands: [], source: 'mobile', lastMessagePreview: '', createdAt: at, updatedAt: at, lastActiveAt: at,
});

const msg = (id: string, threadId: string, text: string, at: number, over: Partial<Message> = {}): Message => ({
  id, threadId, role: 'agent', parts: [{ type: 'text', text }], status: 'complete', via: 'desktop', createdAt: at, updatedAt: at, ...over,
});

const gmsg = (id: string, groupId: string, text: string, at: number): GroupMessage => ({
  id, groupId, from: { kind: 'user' }, text, mentions: [], hop: 0, createdAt: at,
});

const noteSummary = (id: string, updatedAt: number): NoteSummary => ({
  id, title: `Note ${id}`, preview: 'Preview', tags: [], pinned: false, shared: false, source: { kind: 'person' }, createdAt: updatedAt, updatedAt,
});

const fullNote = (id: string, updatedAt: number): Note => ({
  id, title: `Note ${id}`, body: '# Hello\n- [ ] Task', tags: [], pinned: false, shared: false, source: { kind: 'person' }, createdAt: updatedAt, updatedAt,
});

describe('mobile local cache', () => {
  test('round-trips chats, groups, notes, note bodies, shared pages and outbox', () => {
    const data = {
      ...emptyData(),
      threads: [thread('t1', 'b1', 100), thread('t2', 'b2', 200)],
      messages: {
        t1: [msg('m1', 't1', 'مرحبا', 10), msg('local:pending', 't1', 'queued', 20)],
        t2: [msg('m2', 't2', 'Hello', 30)],
      },
      chats: { t1: { hasMore: true, loading: false, loaded: true }, t2: { hasMore: false, loading: false, loaded: true } },
      groupMessages: { g1: [gmsg('gm1', 'g1', 'Team hi', 50)] },
      groupChats: { g1: { hasMore: false, loading: false, loaded: true } },
    };
    const shares: SharedPage[] = [{
      id: 'sh1', kind: 'dashboard', title: 'Sales', url: 'https://labib.bot/s/1', bytes: 1024, expiresAt: 99999, views: 2, createdAt: 1,
    }];
    const json = serializeMobileCache({
      data,
      notes: [noteSummary('n1', 50)],
      noteBodies: { n1: fullNote('n1', 50) },
      shares,
      outbox: [{ kind: 'bot', localId: 'local:pending', computerId: 'pc1', botId: 'b1', threadId: 't1', text: 'queued', sentAt: 1000, state: 'queued' }],
      openThreadId: 't1',
    }, 2000);

    const parsed = parseMobileCache(json, 'pc1', 2500)!;
    expect(parsed).not.toBeNull();
    // local copies are excluded from messages (they travel via outbox)
    expect(parsed.messages.t1?.messages.map((m) => m.id)).toEqual(['m1']);
    expect(parsed.messages.t1?.hasMore).toBe(true);
    expect(parsed.messages.t2?.messages.map((m) => m.id)).toEqual(['m2']);
    expect(parsed.groupMessages.g1?.messages.map((m) => m.id)).toEqual(['gm1']);
    expect(parsed.notes.map((n) => n.id)).toEqual(['n1']);
    expect(parsed.noteBodies.n1?.body).toContain('# Hello');
    expect(parsed.shares.map((s) => s.id)).toEqual(['sh1']);
    expect(parsed.outbox).toHaveLength(1);
    expect(parsed.outbox[0]!.localId).toBe('local:pending');
  });

  test('lightens streaming messages, strips big inline images and trims huge tool outputs', () => {
    const heavy = msg('m1', 't1', 'ok', 10, {
      status: 'streaming',
      parts: [
        { type: 'image', mimeType: 'image/png', data: 'A'.repeat(60_000), url: '/files/f1' },
        { type: 'thought', text: 'T'.repeat(10_000) },
        {
          type: 'tool_call',
          toolCallId: 'tc1',
          title: 'Run',
          kind: 'execute',
          status: 'completed',
          content: [{ type: 'text', text: 'X'.repeat(5000) }],
          locations: [],
          rawOutput: { big: 'Z'.repeat(10_000) },
        },
      ],
    });
    const light = lightenMessage(heavy);
    expect(light.status).toBe('complete');
    expect(light.parts[0]).toEqual({ type: 'image', mimeType: 'image/png', url: '/files/f1' });
    expect((light.parts[1] as { text: string }).text.length).toBeLessThan(8100);
    const tc = light.parts[2] as { rawOutput?: unknown; content: { text: string }[] };
    expect(tc.rawOutput).toBeUndefined();
    expect(tc.content[0]!.text.length).toBeLessThan(2100);
  });

  test('returns null on corrupt JSON or wrong version', () => {
    expect(parseMobileCache('not json', 'pc1')).toBeNull();
    expect(parseMobileCache('{"v":99}', 'pc1')).toBeNull();
  });
});
