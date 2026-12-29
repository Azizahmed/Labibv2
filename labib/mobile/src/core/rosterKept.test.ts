/**
 * Home shows a computer's agents as last seen, dimmed, until it answers (the owner asked for it, 2026-12-22): kept in the
 * secure store with only what the lists draw, per computer, and gone when the phone unpairs or was removed there.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { BotSchema, GroupSchema, ThreadSchema, type Bot, type Group, type Snapshot, type Thread } from '@appubot/protocol';
import type { Computer, ComputersFile } from './computers';
import type { LinkHandlers } from '../platform/link';
import { buildHomeRoster } from './rosterHome';
import { PREVIEW_KEPT, hasRoster, packRoster, rosterKeeper, rosterToKeep, shownManager, shownRoster, type KeptRoster } from './rosterKept';
import { TASKS_KEPT_PIECE, TASKS_KEPT_PIECES_MAX, type KeptStore } from './tasksKept';
import { emptyData, type Data } from './store';

interface FakeLink { computer: Computer; on: LinkHandlers; stopped: boolean }
const h = vi.hoisted(() => ({ links: [] as unknown[], file: null as unknown, map: new Map<string, string>(), noToken: false }));
const links = h.links as FakeLink[];

const fakeStore = (map: Map<string, string>): KeptStore => ({
  get: async (k) => map.get(k) ?? null,
  set: async (k, v) => {
    if (!/^[A-Za-z0-9._-]+$/.test(k)) throw new Error(`bad key ${k}`);
    if (Buffer.byteLength(v, 'utf8') > 2048) throw new Error('value too big');
    map.set(k, v);
  },
  delete: async (k) => { map.delete(k); },
});

vi.mock('../platform/push', () => ({ ensurePush: async () => ({ state: 'unknown' }), forgetPushToken: async () => undefined }));
vi.mock('../platform/storage', async () => {
  const kept = await import('./rosterKept');
  // a new keeper each time: nothing remembered from the last launch but what the store holds
  const now = () => kept.rosterKeeper(fakeStore(h.map));
  return {
    loadComputers: async () => h.file, saveComputers: async (f: unknown) => { h.file = f; }, loadSettings: async () => (await import('./settings')).DEFAULT_SETTINGS, saveSettings: async () => undefined,
    loadWorkspaceLists: async () => ({}), saveWorkspaceLists: async () => undefined, getToken: async (id: string) => (h.noToken ? null : `t-${id}`), setToken: async () => undefined, deleteToken: async () => undefined,
    deviceIdentity: async () => ({ id: 'phone', name: 'Phone', platform: 'android' }), keptTasks: { load: async () => null, save: async () => undefined, clear: async () => undefined },
    keptRoster: { load: (id: string) => now().load(id), save: (id: string, v: KeptRoster) => now().save(id, v), clear: (id: string) => now().clear(id) },
    sealedCache: { load: async () => null, save: async () => undefined, clear: async () => undefined },
  };
});
vi.mock('../platform/link', () => ({
  ComputerLink: class {
    stopped = false;
    bootId = null;
    constructor(public computer: Computer, _t: string, _d: unknown, public on: LinkHandlers) { h.links.push(this); }
    async start() { /* the test says what happens */ }
    stop() { this.stopped = true; }
    setForeground() { /* not here */ }
    async call() { throw Object.assign(new Error('no'), { code: 'unavailable' }); }
  },
}));

const bot = (id: string, o: Partial<Bot> = {}): Bot => BotSchema.parse({ id, slug: id, name: id, providerId: 'claude-code', workspace: 'C:/secret/place', createdAt: 1, updatedAt: 1, ...o });
const thread = (id: string, botId: string, o: Partial<Thread> = {}): Thread => ThreadSchema.parse({ id, botId, title: 'A title', providerId: 'claude-code', cwd: 'C:/secret/place', createdAt: 1, updatedAt: 1, ...o });
const group = (id: string, o: Partial<Group> = {}): Group => GroupSchema.parse({ id, name: id, createdAt: 1, updatedAt: 1, ...o });

const data = (over: Partial<Data> = {}): Data => ({
  ...emptyData(), hydrated: true,
  bots: [bot('b1', { name: 'سند', pinned: true, instructions: 'SECRET instructions', role: 'محاسب' }), bot('b2', { name: 'Research' }), bot('b3')],
  threads: [
    thread('t1', 'b1', { lastMessagePreview: 'تم **إرسال** التقرير', updatedAt: 50, lastActiveAt: 50, status: 'running' }),
    thread('t2', 'b1', { lastMessagePreview: 'older', updatedAt: 10, lastActiveAt: 10 }),
    thread('t3', 'b2', { lastMessagePreview: 'mine', updatedAt: 20, lastActiveAt: 20 }),
    thread('t4', 'b2', { source: 'channel', lastMessagePreview: 'from Telegram '.repeat(40), updatedAt: 90 }),
  ],
  groups: [group('g1', { botIds: ['b1', 'b2'], working: ['b1'], role: 'Launch', lastActiveAt: 70 })],
  system: { officeManagerId: 'b1' } as Data['system'],
  ...over,
});
const home = (r: { bots: readonly Bot[]; threads: readonly Thread[]; groups: readonly Group[] }, managerId?: string) =>
  buildHomeRoster({ ...r, unread: {}, waiting: new Set(), managerId });

describe('what is kept', () => {
  test('draws the same lists: the same agents, order, last lines and the chat a tap opens', async () => {
    const map = new Map<string, string>();
    const d = data();
    await rosterKeeper(fakeStore(map)).save('pc_a', rosterToKeep(d));
    const back = (await rosterKeeper(fakeStore(map)).load('pc_a'))!;
    const was = home(d, 'b1');
    const is = home(back, back.managerId);
    expect(is.pinned.map((r) => [r.bot.id, r.bot.name, r.chat?.id, r.latest?.id])).toEqual(was.pinned.map((r) => [r.bot.id, r.bot.name, r.chat?.id, r.latest?.id]));
    const drawn = (x: ReturnType<typeof home>) => x.items.map((i) => (i.kind === 'bot' ? [i.row.bot.id, i.at, i.row.chat?.id, i.row.latest?.id, i.preview.slice(0, 40)] : [i.group.id, i.at, i.preview]));
    expect(drawn(is)).toEqual(drawn(was));
    expect(back.managerId).toBe('b1');
  });

  test('holds no instructions, folders or titles, a cut last line, and nothing as running or waiting', () => {
    const kept = rosterToKeep(data());
    const text = JSON.stringify(kept);
    expect(text).not.toMatch(/SECRET|secret|A title/);
    expect(kept.threads.every((t) => t.status === 'idle' && t.lastMessagePreview.length <= PREVIEW_KEPT)).toBe(true);
    expect(kept.groups[0]!.working).toEqual([]);
    // only the chats the lists use
    expect(kept.threads.map((t) => t.id).sort()).toEqual(['t1', 't3', 't4']);
  });

  test('fits the secure store however many agents there are: the last lines go first, then agents', () => {
    const many = (n: number) => rosterToKeep(data({
      bots: Array.from({ length: n }, (_, i) => bot(`b${i}`, { name: 'وكيل'.repeat(5), role: 'دور'.repeat(10) })),
      threads: Array.from({ length: n }, (_, i) => thread(`t${i}`, `b${i}`, { lastMessagePreview: 'ن'.repeat(300) })),
    }));
    for (const n of [30, 60, 400]) {
      const pieces = packRoster(many(n));
      expect(pieces.length).toBeLessThanOrEqual(TASKS_KEPT_PIECES_MAX);
      expect(pieces.every((p) => p.length <= TASKS_KEPT_PIECE)).toBe(true);
    }
    const back = JSON.parse(packRoster(many(400)).join('')) as KeptRoster;
    expect(back.bots.length).toBeGreaterThan(20);
    expect(back.bots[0]!.id).toBe('b0');
  });

  test('one that isn\'t whole, or holds no agent, is nothing kept', async () => {
    const map = new Map<string, string>();
    await rosterKeeper(fakeStore(map)).save('pc_a', rosterToKeep(data()));
    map.delete([...map.keys()].find((k) => k.endsWith('.0'))!);
    expect(await rosterKeeper(fakeStore(map)).load('pc_a')).toBeNull();
    await rosterKeeper(fakeStore(map)).save('pc_b', rosterToKeep(emptyData()));
    expect(await rosterKeeper(fakeStore(map)).load('pc_b')).toBeNull();
  });
});

describe('the app', () => {
  const pc = (id: string): Computer => ({ id, name: id, hosts: ['192.168.1.5'], port: 7890, deviceId: `d-${id}`, role: 'full', pairedAt: 1 });
  const file = (activeId: string, ...computers: Computer[]): ComputersFile => ({ version: 1, computers, activeId }) as unknown as ComputersFile;
  const settle = async () => { for (let i = 0; i < 40; i++) await Promise.resolve(); };
  const hello = (d: Data) => ({ bots: d.bots, threads: d.threads, groups: d.groups, pendingPermissions: [], system: { ...d.system, gateway: { candidates: [] } } }) as unknown as Snapshot;
  /** the app started again: its modules anew, the phone's storage as it was */
  const launch = async () => {
    vi.resetModules();
    links.length = 0;
    const app = await import('../platform/app');
    await app.boot(['en']);
    await settle();
    return { app, get: () => app.model.get(), link: () => links.at(-1)! };
  };
  const connected = async (l: FakeLink, d = data()) => {
    l.on.onConn({ phase: 'connected', route: 'cloud', protocolVersion: 1 });
    l.on.onEvent('hello', hello(d));
    await settle();
  };

  beforeEach(() => { vi.useFakeTimers(); h.map.clear(); h.noToken = false; h.file = file('A', pc('A'), pc('B')); return () => { vi.useRealTimers(); }; });

  test('the first launch has none; the next shows them before the computer answers, and then its own', async () => {
    let r = await launch();
    expect(hasRoster(r.get())).toBe(false);
    await connected(r.link());
    await vi.advanceTimersByTimeAsync(5000);
    r = await launch();
    expect(r.get().data.hydrated).toBe(false);
    expect(hasRoster(r.get())).toBe(true);
    expect(shownRoster(r.get()).bots.map((b) => b.name)).toEqual(['سند', 'Research', 'b3']);
    expect(shownManager(r.get())).toBe('b1');
    await connected(r.link(), data({ bots: [bot('b9', { name: 'New' })], threads: [], groups: [] }));
    expect(shownRoster(r.get()).bots.map((b) => b.name)).toEqual(['New']);
  });

  test('an agent deleted since is gone from the next launch', async () => {
    let r = await launch();
    await connected(r.link());
    await vi.advanceTimersByTimeAsync(5000);
    r.link().on.onEvent('bot.deleted', { id: 'b2' });
    await vi.advanceTimersByTimeAsync(5000);
    r = await launch();
    expect(shownRoster(r.get()).bots.map((b) => b.id)).toEqual(['b1', 'b3']);
  });

  test('leaving the app keeps a change at once', async () => {
    let r = await launch();
    await connected(r.link());
    expect(h.map.size).toBe(0);
    r.app.setForeground(false);
    await settle();
    r = await launch();
    expect(hasRoster(r.get())).toBe(true);
  });

  test('another computer shows its own, never the last one\'s; a switch back shows them at once', async () => {
    const r = await launch();
    await connected(r.link());
    await r.app.switchComputer('B');
    await settle();
    expect(hasRoster(r.get())).toBe(false);
    await r.app.switchComputer('A');
    await settle();
    expect(shownRoster(r.get()).bots).toHaveLength(3);
    expect(r.get().data.hydrated).toBe(false);
  });

  test('unpaired, or removed on the computer: nothing stays, on screen or in the store, also with a change waiting', async () => {
    let r = await launch();
    await connected(r.link());
    await vi.advanceTimersByTimeAsync(5000);
    expect(h.map.size).toBeGreaterThan(0);
    r.link().on.onEvent('bot.updated', bot('b2', { name: 'Renamed' }));
    await r.app.unpair('A');
    await vi.advanceTimersByTimeAsync(9000);
    expect([...h.map.keys()].filter((k) => k.includes('.A.'))).toEqual([]);

    h.file = file('A', pc('A'));
    r = await launch();
    await connected(r.link());
    await vi.advanceTimersByTimeAsync(5000);
    r = await launch();
    expect(hasRoster(r.get())).toBe(true);
    r.link().on.onConn({ phase: 'unauthorized' });
    await vi.advanceTimersByTimeAsync(9000);
    expect(hasRoster(r.get())).toBe(false);
    expect(h.map.size).toBe(0);
  });
});
