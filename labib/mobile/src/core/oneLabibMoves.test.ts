/** The phone moving between the copies of one Labib (platform/app.ts), with the connections and what is stored stood in for. */
import { beforeEach, describe, expect, test, vi } from 'vitest';
import type { SyncStatus } from '@appubot/protocol';
import type { Computer, ComputersFile } from './computers';
import type { LinkHandlers } from '../platform/link';

interface FakeLink { computer: Computer; on: LinkHandlers; stopped: boolean; status: () => Promise<SyncStatus> }
const h = vi.hoisted(() => ({
  links: [] as unknown[], file: null as unknown, noToken: new Set<string>(), reach: new Set<string>(), looked: [] as string[],
  status: {} as Record<string, unknown>,
}));
const links = h.links as FakeLink[];

vi.mock('../platform/push', () => ({ ensurePush: async () => ({ state: 'unknown' }), forgetPushToken: async () => undefined }));
vi.mock('../platform/storage', () => ({
  loadComputers: async () => h.file, saveComputers: async (f: unknown) => { h.file = f; }, loadSettings: async () => (await import('./settings')).DEFAULT_SETTINGS, saveSettings: async () => undefined,
  loadWorkspaceLists: async () => ({}), saveWorkspaceLists: async () => undefined, getToken: async (id: string) => (h.noToken.has(id) ? null : `t-${id}`), setToken: async () => undefined, deleteToken: async () => undefined,
  deviceIdentity: async () => ({ id: 'phone', name: 'Phone', platform: 'android' }), keptTasks: { load: async () => null, save: async () => undefined, clear: async () => undefined },
  keptRoster: { load: async () => null, save: async () => undefined, clear: async () => undefined },
  sealedCache: { load: async () => null, save: async () => undefined, clear: async () => undefined },
}));
vi.mock('../platform/link', () => ({
  ComputerLink: class {
    stopped = false;
    bootId = null;
    constructor(public computer: Computer, _t: string, _d: unknown, public on: LinkHandlers) { h.links.push(this); }
    async start() { /* the test says what happens */ }
    stop() { this.stopped = true; }
    setForeground() { /* not here */ }
    async call(method: string) {
      if (method !== 'sync.status') throw Object.assign(new Error('no'), { code: 'unavailable' });
      const s = h.status[this.computer.id];
      if (!s) throw Object.assign(new Error('unknown method'), { code: 'unsupported' });
      return s;
    }
  },
}));
vi.mock('./route', async (orig) => ({
  ...(await orig<typeof import('./route')>()),
  findRoute: async (c: Computer) => { h.looked.push(c.id); if (!h.reach.has(c.id)) throw Object.assign(new Error('off'), { code: 'unreachable' }); return {}; },
}));

const { boot, holdComputer, model, switchComputer } = await import('../platform/app');

const pc = (id: string, over: Partial<Computer> = {}): Computer => ({ id, name: id, hosts: ['192.168.1.5'], port: 7890, deviceId: `d-${id}`, role: 'full', pairedAt: 1, ...over });
const sky = pc('sky', { hosts: ['sky.c.labib.bot'], port: 443 });
const settle = () => new Promise((r) => setTimeout(r, 10));
const now = () => links[links.length - 1]!;
const up = async () => { const l = now(); l.on.onConn({ phase: 'connected', route: 'wifi', protocolVersion: 1 }); l.on.onHello({ resumed: false, protocolVersion: 1, bootId: 'b' }); await settle(); };
const says = (runs: SyncStatus['runs'], labib = 'L1'): SyncStatus => ({ on: true, one: true, labib, ...(runs ? { runs } : {}) });
const onMac = { where: 'computer' as const, name: 'mac' };
const start = async (activeId: string, ...computers: Computer[]) => {
  h.file = { version: 1, computers, activeId } satisfies ComputersFile;
  links.length = 0; h.looked.length = 0; h.noToken.clear(); h.reach.clear();
  h.status = { mac: says({ ...onMac, here: true }), sky: says({ ...onMac, here: false }) };
  await boot(['en']);
};
let calling = false;
holdComputer(() => calling);
beforeEach(() => { calling = false; });
const both = [pc('mac', { labib: 'L1' }), { ...sky, labib: 'L1' }] as const;

describe('one Labib on the person’s computer and in the cloud', () => {
  test('is known by what each computer says, and a computer from before is by itself', async () => {
    await start('mac', pc('mac'), sky, pc('old'));
    await up();
    await switchComputer('sky');
    await up();
    await switchComputer('old');
    await up();
    expect(model.get().computers.computers.map((c) => c.labib)).toEqual(['L1', 'L1', undefined]);
    expect(model.get().runs).toBeNull();
  });

  test('goes to the cloud when the computer doesn’t answer, with what is on screen kept, and back once it runs again', async () => {
    await start('mac', ...both);
    await up();
    expect(model.get().runs).toMatchObject(onMac);
    model.set((m) => ({ ...m, openThreadId: 'thr_1', data: { ...m.data, bots: [{ id: 'bot_1' } as never] } }));
    h.status.sky = says({ where: 'cloud', here: true });
    now().on.onLost!();
    await settle();
    expect(now().computer.id).toBe('sky');
    expect(links[0]!.stopped).toBe(true);
    expect([model.get().openThreadId, model.get().data.bots.length]).toEqual(['thr_1', 1]);
    await up();
    expect([now().computer.id, h.looked]).toEqual(['sky', []]);

    h.reach.add('mac');
    now().on.onEvent('sync.updated', says({ ...onMac, here: false }));
    await settle();
    expect(now().computer.id).toBe('mac');
    expect(model.get().openThreadId).toBe('thr_1');
    expect((h.file as ComputersFile).activeId).toBe('mac');
  });

  test('stays in the cloud while the computer can’t be reached from here, or a call is on', async () => {
    await start('sky', ...both);
    await up();
    expect([now().computer.id, h.looked]).toEqual(['sky', ['mac']]);
    h.reach.add('mac');
    calling = true;
    now().on.onEvent('sync.updated', says({ ...onMac, here: false }));
    await settle();
    expect(now().computer.id).toBe('sky');
  });

  test('a cloud that doesn’t answer is left only for a computer that does', async () => {
    await start('sky', ...both);
    now().on.onLost!();
    await settle();
    expect(now().computer.id).toBe('sky');
    h.reach.add('mac');
    now().on.onLost!();
    await settle();
    expect(now().computer.id).toBe('mac');
  });

  test('never goes to a computer with another Labib, one it has no key for, or while it changes workspaces', async () => {
    await start('mac', pc('mac', { labib: 'L1' }), { ...sky, labib: 'L2' }, pc('other'));
    now().on.onLost!();
    await settle();
    expect(now().computer.id).toBe('mac');
    await start('mac', ...both);
    h.noToken.add('sky');
    now().on.onLost!();
    await settle();
    expect([now().computer.id, now().stopped, model.get().computers.activeId]).toEqual(['mac', false, 'mac']);
    h.noToken.clear();
    model.set((m) => ({ ...m, workspaces: { ...m.workspaces, switching: { id: 'w', name: 'Work', fromBoot: null, at: Date.now() } } }));
    now().on.onLost!();
    await settle();
    expect(now().computer.id).toBe('mac');
  });

  test('a copy that removed this phone is shown by itself, and the other is used', async () => {
    await start('mac', ...both);
    now().on.onConn({ phase: 'unauthorized' });
    await settle();
    expect(now().computer.id).toBe('sky');
    expect(model.get().computers.computers.map((c) => c.labib)).toEqual([undefined, 'L1']);
  });
});
