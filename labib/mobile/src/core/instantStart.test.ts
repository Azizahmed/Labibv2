/**
 * End-to-end tests for instant mobile startup, cached chats/notes/shares, offline/waking outbox queuing, background
 * prefetching, session warming, and cache wiping on unpair/revocation.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { BotSchema, ThreadSchema, type Bot, type Message, type Snapshot, type Task, type Thread } from '@appubot/protocol';
import type { Computer, ComputersFile } from './computers';
import type { LinkHandlers } from '../platform/link';
import { localThreadIdFor } from './outbox';
import { rosterKeeper, type KeptRoster } from './rosterKept';
import type { KeptStore } from './tasksKept';

interface CallRecord { method: string; params: unknown }
interface FakeLink {
  computer: Computer;
  on: LinkHandlers;
  stopped: boolean;
  retries: number;
  calls: CallRecord[];
}

const h = vi.hoisted(() => ({
  links: [] as unknown[],
  file: null as unknown,
  rosterMap: new Map<string, string>(),
  sealedMap: new Map<string, string>(),
  callHandler: null as null | ((method: string, params: unknown) => Promise<unknown>),
}));
const links = h.links as FakeLink[];

const fakeStore = (map: Map<string, string>): KeptStore => ({
  get: async (k) => map.get(k) ?? null,
  set: async (k, v) => { map.set(k, v); },
  delete: async (k) => { map.delete(k); },
});

vi.mock('../platform/push', () => ({ ensurePush: async () => ({ state: 'unknown' }), forgetPushToken: async () => undefined }));
vi.mock('../platform/storage', async () => {
  const kept = await import('./rosterKept');
  const now = () => kept.rosterKeeper(fakeStore(h.rosterMap));
  return {
    loadComputers: async () => h.file,
    saveComputers: async (f: unknown) => { h.file = f; },
    loadSettings: async () => (await import('./settings')).DEFAULT_SETTINGS,
    saveSettings: async () => undefined,
    loadWorkspaceLists: async () => ({}),
    saveWorkspaceLists: async () => undefined,
    getToken: async (id: string) => `t-${id}`,
    setToken: async () => undefined,
    deleteToken: async () => undefined,
    deviceIdentity: async () => ({ id: 'phone', name: 'Phone', platform: 'android' }),
    keptTasks: { load: async () => null, save: async () => undefined, clear: async () => undefined },
    keptRoster: { load: (id: string) => now().load(id), save: (id: string, v: KeptRoster) => now().save(id, v), clear: (id: string) => now().clear(id) },
    sealedCache: {
      load: async (id: string) => h.sealedMap.get(id) ?? null,
      save: async (id: string, json: string) => { h.sealedMap.set(id, json); },
      clear: async (id: string) => { h.sealedMap.delete(id); },
    },
  };
});
vi.mock('../platform/link', () => ({
  ComputerLink: class {
    stopped = false;
    bootId = null;
    retries = 0;
    calls: CallRecord[] = [];
    constructor(public computer: Computer, _t: string, _d: unknown, public on: LinkHandlers) { h.links.push(this); }
    async start() { /* driven by test */ }
    stop() { this.stopped = true; }
    setForeground() { /* no-op */ }
    retryNow() { this.retries++; }
    async call(method: string, params?: unknown) {
      this.calls.push({ method, params });
      if (h.callHandler) return h.callHandler(method, params);
      if (method === 'threads.history') return { messages: [msg('m_hist', (params as { id: string }).id, 'agent', 'Cached reply', 50)], hasMore: false };
      if (method === 'threads.create') return thread('t_created', (params as { botId: string }).botId);
      if (method === 'chat.send') {
        const p = params as { threadId: string; text: string; clientId: string };
        return { userMessage: msg('u_real', p.threadId, 'user', p.text, 100, { clientId: p.clientId }), agentMessageId: 'a_real' };
      }
      if (method === 'tasks.add') {
        const p = params as { title: string; status: Task['status'] };
        return { id: 'task_real', title: p.title, notes: '', status: p.status, priority: 'normal', assignee: { kind: 'person' }, shared: false, blockedBy: [], source: { kind: 'person' }, suggested: [], createdAt: 100, updatedAt: 100 };
      }
      if (method === 'tasks.list') return { items: [] };
      if (method === 'threads.warm') return { ok: true };
      throw Object.assign(new Error('no'), { code: 'unavailable' });
    }
  },
}));

const bot = (id: string, name = id): Bot => BotSchema.parse({ id, slug: id, name, providerId: 'claude-code', workspace: '/', createdAt: 1, updatedAt: 1 });
const thread = (id: string, botId: string): Thread => ThreadSchema.parse({ id, botId, title: id, providerId: 'claude-code', cwd: '/', lastMessagePreview: 'Last reply', createdAt: 1, updatedAt: 1, lastActiveAt: 10 });
const msg = (id: string, threadId: string, role: Message['role'], text: string, at: number, over: Partial<Message> = {}): Message => ({
  id, threadId, role, parts: [{ type: 'text', text }], status: 'complete', via: 'mobile', createdAt: at, updatedAt: at, ...over,
});
const pc = (id: string): Computer => ({ id, name: id, hosts: ['sky.c.labib.bot'], port: 443, deviceId: `d-${id}`, role: 'full', pairedAt: 1 });
const file = (activeId: string, ...computers: Computer[]): ComputersFile => ({ version: 1, computers, activeId }) as unknown as ComputersFile;
const settle = async () => { for (let i = 0; i < 40; i++) await Promise.resolve(); };

const launch = async () => {
  vi.resetModules();
  links.length = 0;
  const app = await import('../platform/app');
  await app.boot(['en']);
  await settle();
  return { app, get: () => app.model.get(), link: () => links.at(-1)! };
};

const sayHello = async (l: FakeLink, bots = [bot('b1', 'سند')], threads = [thread('t1', 'b1')]) => {
  const snap = { bots, threads, groups: [], pendingPermissions: [], system: { gateway: { candidates: [] } } } as unknown as Snapshot;
  l.on.onConn({ phase: 'connected', route: 'cloud', protocolVersion: 3 });
  l.on.onEvent('hello', snap);
  l.on.onHello({ resumed: false, protocolVersion: 3, bootId: 'boot1' });
  await settle();
};

beforeEach(() => {
  vi.useFakeTimers();
  h.rosterMap.clear();
  h.sealedMap.clear();
  h.callHandler = null;
  h.file = file('cloud1', pc('cloud1'));
  return () => { vi.useRealTimers(); };
});

describe('mobile instant startup and offline/waking outbox', () => {
  test('prefetches recent chats after hello and restores them instantly on the next launch before connecting', async () => {
    let r = await launch();
    await sayHello(r.link());
    // wait for roster debounce + prefetch delay + cache debounce
    await vi.advanceTimersByTimeAsync(6000);
    await settle();
    expect(r.link().calls.some((c) => c.method === 'threads.history')).toBe(true);
    expect(h.sealedMap.has('cloud1')).toBe(true);

    // next launch: before the cloud computer even answers, roster AND messages are immediately available
    r = await launch();
    expect(r.get().booted).toBe(true);
    expect(r.get().data.hydrated).toBe(false);
    expect(r.get().kept?.bots.map((b) => b.name)).toEqual(['سند']);
    expect(r.get().data.messages['t1']?.map((m) => m.id)).toEqual(['m_hist']);
  });

  test('sending a message while waking/offline shows immediately, wakes the link, and delivers on hello with clientId', async () => {
    // seed roster so user sees bot immediately on launch
    await rosterKeeper(fakeStore(h.rosterMap)).save('cloud1', {
      bots: [bot('b1', 'سند')],
      threads: [thread('t1', 'b1')],
      groups: [],
    });

    const r = await launch();
    r.link().on.onConn({ phase: 'offline', code: 'unreachable' });
    await settle();

    const sent = await r.app.sendToBot('b1', 'صباح الخير');
    expect(sent?.threadId).toBe('t1');
    // shown immediately in chat with optimistic reply row
    expect(r.get().data.messages['t1']?.length).toBe(2);
    expect(r.get().outbox.items).toHaveLength(1);
    // woke the offline link
    expect(r.link().retries).toBe(1);

    // cloud computer wakes and says hello -> outbox pumps automatically
    await sayHello(r.link());
    await settle();

    const sendCall = r.link().calls.find((c) => c.method === 'chat.send');
    expect(sendCall).toBeDefined();
    expect(sendCall!.params).toMatchObject({ threadId: 't1', text: 'صباح الخير' });
    expect(r.get().outbox.items).toHaveLength(0);
    expect(r.get().data.messages['t1']?.some((m) => m.id === 'u_real')).toBe(true);
    // a call reads the reply aloud: it is told which one it is
    await expect(sent!.arrived).resolves.toMatchObject({ threadId: 't1', replyId: expect.any(String) });
  });

  test('sending to a brand-new bot with no thread yet queues under a local thread and migrates on hello', async () => {
    await rosterKeeper(fakeStore(h.rosterMap)).save('cloud1', {
      bots: [bot('b_new', 'Fresh')],
      threads: [],
      groups: [],
    });

    const r = await launch();
    const sent = await r.app.sendToBot('b_new', 'First message');
    const tempId = localThreadIdFor('b_new');
    expect(sent?.threadId).toBe(tempId);
    expect(r.get().data.messages[tempId]?.length).toBe(2);

    await sayHello(r.link(), [bot('b_new', 'Fresh')], []);
    await settle();

    expect(r.link().calls.some((c) => c.method === 'threads.create')).toBe(true);
    expect(r.link().calls.some((c) => c.method === 'chat.send' && (c.params as { threadId: string }).threadId === 't_created')).toBe(true);
    expect(r.get().data.messages[tempId]).toBeUndefined();
    expect(r.get().data.messages['t_created']?.some((m) => m.id === 'u_real')).toBe(true);
  });

  test('adding a task while disconnected shows optimistically and syncs on hello', async () => {
    const r = await launch();
    const added = await r.app.addPhoneTask('Check invoice');
    expect(added).not.toBeNull();
    expect(r.get().tasks.items.some((t) => t.title === 'Check invoice')).toBe(true);

    await sayHello(r.link());
    await settle();

    expect(r.link().calls.some((c) => c.method === 'tasks.add')).toBe(true);
    expect(r.get().tasks.items.some((t) => t.id === 'task_real')).toBe(true);
  });

  test('warmBotChat calls threads.warm with session: true once connected', async () => {
    const r = await launch();
    // before connect: quiet no-op
    r.app.warmBotChat('b1', 't1');
    expect(r.link().calls.some((c) => c.method === 'threads.warm')).toBe(false);

    await sayHello(r.link());
    r.app.warmBotChat('b1', 't1');
    await settle();
    expect(r.link().calls.some((c) => c.method === 'threads.warm' && (c.params as { session?: boolean }).session === true)).toBe(true);
  });

  test('unpair wipes sealed cache and pending outbox completely', async () => {
    await rosterKeeper(fakeStore(h.rosterMap)).save('cloud1', { bots: [bot('b1')], threads: [thread('t1', 'b1')], groups: [] });
    const r = await launch();
    await r.app.sendToBot('b1', 'secret draft');
    await vi.advanceTimersByTimeAsync(3000);
    expect(h.sealedMap.has('cloud1')).toBe(true);

    await r.app.unpair('cloud1');
    await settle();
    expect(h.sealedMap.has('cloud1')).toBe(false);
    expect(r.get().outbox.items).toEqual([]);
  });
});
