/** The phone going where Labib works (platform/app.ts, core/home.ts), with the connections and what is stored stood in for. */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { SyncStatus } from '@appubot/protocol';
import type { Computer, ComputersFile } from './computers';
import type { LinkHandlers } from '../platform/link';

interface FakeLink { computer: Computer; on: LinkHandlers; stopped: boolean }
const h = vi.hoisted(() => ({
  links: [] as unknown[], file: null as unknown, reach: new Set<string>(), calls: [] as string[],
  /** what each computer says (`sync.status`), and what the person's computer answers of its account */
  status: {} as Record<string, unknown>, account: null as unknown, pairPhone: null as null | (() => unknown),
}));
const links = h.links as FakeLink[];
const fail = (code: string) => Object.assign(new Error(code), { code });

vi.mock('../platform/push', () => ({ ensurePush: async () => ({ state: 'unknown' }), forgetPushToken: async () => undefined }));
vi.mock('../platform/storage', () => ({
  loadComputers: async () => h.file, saveComputers: async (f: unknown) => { h.file = f; }, loadSettings: async () => (await import('./settings')).DEFAULT_SETTINGS, saveSettings: async () => undefined,
  loadWorkspaceLists: async () => ({}), saveWorkspaceLists: async () => undefined, getToken: async (id: string) => `t-${id}`, setToken: async () => undefined, deleteToken: async () => undefined,
  deviceIdentity: async () => ({ id: 'phone', name: 'Phone', platform: 'android' }), keptTasks: { load: async () => null, save: async () => undefined, clear: async () => undefined },
  keptRoster: { load: async () => null, save: async () => undefined, clear: async () => undefined },
  sealedCache: { load: async () => null, save: async () => undefined, clear: async () => undefined },
}));
vi.mock('@appubot/client', async (orig) => ({
  ...(await orig<typeof import('@appubot/client')>()),
  pairWithCode: async () => ({ token: 't', deviceId: 'ph_123456789', hostName: 'Labib', role: 'owner' }),
}));
vi.mock('../platform/link', () => ({
  ComputerLink: class {
    stopped = false;
    bootId = null;
    constructor(public computer: Computer, _t: string, _d: unknown, public on: LinkHandlers) { h.links.push(this); }
    async start() { /* the test says what happens */ }
    stop() { this.stopped = true; }
    setForeground() { /* not here */ }
    retryNow() { /* nothing to redial */ }
    async call(method: string) {
      h.calls.push(`${this.computer.id}:${method}`);
      if (method === 'sync.status') {
        const s = h.status[this.computer.id] ?? (this.computer.hosts[0] === 'sky.c.labib.bot' ? h.status.sky : undefined);
        if (s) return s;
      }
      if (method === 'cloudAccount.status' && h.account) return h.account;
      if (method === 'cloudAccount.pairPhone' && h.pairPhone) return h.pairPhone();
      throw fail('forbidden');
    }
  },
}));
vi.mock('./route', async (orig) => ({
  ...(await orig<typeof import('./route')>()),
  findRoute: async (c: Partial<Computer>) => {
    if (!c.id) return { kind: 'cloud', baseUrl: 'https://sky.c.labib.bot', fetch: () => undefined };
    if (!h.reach.has(c.id)) throw fail('unreachable');
    return {};
  },
}));

const { boot, model, retryHome } = await import('../platform/app');
const { homeNote, endedOf } = await import('./home');
const { pairLink } = await import('./pairing');

const pc = (id: string, over: Partial<Computer> = {}): Computer => ({ id, name: id, hosts: ['192.168.1.5'], port: 7890, deviceId: `d-${id}`, role: 'full', pairedAt: 1, labib: 'L1', ...over });
const sky = pc('sky', { hosts: ['sky.c.labib.bot'], port: 443 });
const settle = () => vi.advanceTimersByTimeAsync(10);
const now = () => links[links.length - 1]!;
const up = async () => { const l = now(); l.on.onConn({ phase: 'connected', route: 'wifi', protocolVersion: 1 }); l.on.onHello({ resumed: false, protocolVersion: 1, bootId: 'b' }); await settle(); };
const off = async () => { now().on.onConn({ phase: 'offline', code: 'unreachable' }); now().on.onLost!(); await settle(); };
const says = (over: Partial<SyncStatus> = {}): SyncStatus => ({ on: true, one: true, labib: 'L1', ...over });
const cloudHome = says({ home: { where: 'cloud', here: false }, lastAt: 7 });
const inCloud = says({ runs: { where: 'cloud', here: true } });
const file = () => h.file as ComputersFile;
const shown = () => file().activeId;
const note = () => { const m = model.get(); return homeNote({ file: m.computers, id: m.computers.activeId!, day: String, move: m.move, copyAt: m.copyAt, runs: m.runs, unreached: m.unreached, cloudAway: m.cloudAway, linking: m.linking })?.key; };
const asked = (method: string) => h.calls.filter((c) => c.endsWith(`:${method}`)).length;
const start = async (activeId: string, ...computers: Computer[]) => {
  h.file = { version: 1, computers, activeId } satisfies ComputersFile;
  links.length = 0; h.calls.length = 0; h.reach.clear(); h.account = null; h.pairPhone = null;
  h.status = {};
  await boot(['en']);
};

let clock = Date.UTC(2026, 11, 22);
beforeEach(() => {
  // every test starts long after the one before, so a cloud that didn't answer there is forgotten
  vi.useFakeTimers();
  vi.setSystemTime((clock += 3_600_000));
  model.set((m) => ({ ...m, cloudAway: false }));
});
afterEach(() => { vi.useRealTimers(); });

const link = () => pairLink({ hosts: ['sky.c.labib.bot'], port: 443, code: '123456', hostName: 'Labib', connectKey: 'A'.repeat(43), deviceId: 'ph_123456789' });

describe('home in the cloud', () => {
  test('the phone leaves the computer for the cloud it is paired with, keeping what is on screen', async () => {
    await start('mac', pc('mac'), sky);
    h.status = { mac: cloudHome, sky: inCloud };
    model.set((m) => ({ ...m, openThreadId: 'thr_1' }));
    await up();
    expect([now().computer.id, shown(), model.get().openThreadId]).toEqual(['sky', 'sky', 'thr_1']);
    await up();
    expect(note()).toBeUndefined();
  });

  test('not paired with the cloud yet: the computer is asked for its code, and the phone connects by itself', async () => {
    await start('mac', pc('mac'));
    h.status = { mac: cloudHome };
    h.pairPhone = () => ({ url: link(), code: '123456', expiresAt: 1, hostName: 'Labib', deviceId: 'ph_123456789' });
    await up();
    expect(asked('cloudAccount.pairPhone')).toBe(1);
    expect(now().computer.hosts).toEqual(['sky.c.labib.bot']);
    expect(file().computers.map((c) => [c.id === 'mac', c.labib])).toEqual([[true, 'L1'], [false, 'L1']]);
    expect(shown()).toBe(now().computer.id);
  });

  test('a computer that can’t hand out the code: the card to scan it, asked once a connection', async () => {
    await start('mac', pc('mac'));
    h.status = { mac: cloudHome };
    await up();
    now().on.onEvent('sync.updated', cloudHome);
    await settle();
    expect([asked('cloudAccount.pairPhone'), model.get().linking, note(), shown()]).toEqual([1, 'manual', 'home.cloud', 'mac']);
  });

  test('a computer that isn’t signed in: says to sign in, and tries again when asked', async () => {
    await start('mac', pc('mac'));
    h.status = { mac: cloudHome };
    h.pairPhone = () => { throw fail('not_signed_in'); };
    await up();
    expect(note()).toBe('home.cloud.signin');
    h.pairPhone = () => ({ url: link(), code: '123456', expiresAt: 1, hostName: 'Labib', deviceId: 'ph_123456789' });
    retryHome();
    await settle();
    expect(now().computer.hosts).toEqual(['sky.c.labib.bot']);
  });

  test('a cloud that doesn’t answer: the computer’s copy to read, and the cloud again in a minute', async () => {
    await start('sky', pc('mac', { home: 'cloud' }), sky);
    h.status = { mac: cloudHome, sky: inCloud };
    h.reach.add('mac');
    await off();
    expect(now().computer.id).toBe('mac');
    await up();
    expect([now().computer.id, note()]).toEqual(['mac', 'home.away.copy']);
    await vi.advanceTimersByTimeAsync(61_000);
    expect(now().computer.id).toBe('sky');
    await up();
    expect(model.get().cloudAway).toBe(false);
  });
});

describe('home on the computer', () => {
  test('a computer that is off stays the one shown, and says agents work while it is on', async () => {
    await start('mac', pc('mac', { home: 'here' }), sky);
    h.status = { sky: says({ runs: { where: 'computer', here: false, name: 'mac' } }) };
    await off();
    expect([shown(), note()]).toEqual(['mac', 'home.free']);
    // the cloud is asked quietly, in case the home moved there since
    expect(now().computer.id).toBe('sky');
    await up();
    expect([shown(), now().stopped, note()]).toEqual(['mac', true, 'home.free']);
  });

  test('a home that moved to the cloud since it was last heard is found there', async () => {
    await start('mac', pc('mac', { home: 'here' }), sky);
    h.status = { sky: inCloud };
    await off();
    await up();
    expect([shown(), file().computers[0]!.home]).toEqual(['sky', 'cloud']);
  });

  test('on a cloud computer that says it isn’t home, the phone goes back to the computer', async () => {
    await start('sky', pc('mac', { home: 'here' }), sky);
    h.status = { sky: says({ runs: { where: 'computer', here: false, name: 'mac' } }) };
    await up();
    expect([shown(), note()]).toEqual(['sky', 'home.free']);
    h.reach.add('mac');
    await vi.advanceTimersByTimeAsync(61_000);
    expect(shown()).toBe('mac');
  });
});

describe('a plan that ended', () => {
  test('the cloud says so: it is kept, the phone goes to the computer and doesn’t go back', async () => {
    await start('sky', pc('mac', { home: 'cloud' }), sky);
    h.status = { mac: cloudHome, sky: inCloud };
    await up();
    now().on.onEvent('system.updated', { cloud: { state: 'export-only' } });
    await settle();
    expect([endedOf(file(), 'sky'), note()]).toEqual([{}, 'home.ended.own.days']);
    h.reach.add('mac');
    await vi.advanceTimersByTimeAsync(61_000);
    await up();
    await vi.advanceTimersByTimeAsync(61_000);
    expect([shown(), note()]).toEqual(['mac', 'home.ended.own.days']);
  });

  test('paid again before the move back: the computer’s phone hears it from the cloud and goes there', async () => {
    await start('mac', pc('mac', { home: 'cloud', ended: true }), { ...sky, ended: true });
    h.status = { mac: cloudHome, sky: inCloud };
    await up();
    expect([shown(), note(), now().computer.id]).toEqual(['mac', 'home.ended.own.days', 'sky']);
    now().on.onEvent('hello', { system: { cloud: { state: 'ok' } } });
    now().on.onHello({ resumed: false, protocolVersion: 1, bootId: 'b' });
    await settle();
    expect([shown(), endedOf(file(), 'mac')]).toEqual(['sky', undefined]);
  });

  test('a cloud still stopped is not gone to', async () => {
    await start('mac', pc('mac', { home: 'cloud', ended: true }), { ...sky, ended: true });
    h.status = { mac: cloudHome, sky: inCloud };
    await up();
    now().on.onEvent('hello', { system: { cloud: { state: 'export-only' } } });
    now().on.onHello({ resumed: false, protocolVersion: 1, bootId: 'b' });
    await settle();
    expect([shown(), now().stopped, note()]).toEqual(['mac', true, 'home.ended.own.days']);
  });

  test('with the computer’s account view, the date is told', async () => {
    await start('mac', pc('mac'));
    h.status = { mac: cloudHome };
    h.account = { signedIn: true, paired: true, account: { status: 'ended', exportUntil: 123 } };
    await up();
    expect(endedOf(file(), 'mac')).toEqual({ until: 123 });
    expect(note()).toBe('home.ended.own');
  });

  test('an account without a home is left as it was', async () => {
    await start('sky', sky);
    h.status = { sky: says({ one: false, labib: undefined }) };
    await up();
    now().on.onEvent('system.updated', { cloud: { state: 'on-hold' } });
    await settle();
    expect([endedOf(file(), 'sky'), note()]).toEqual([undefined, undefined]);
  });
});
