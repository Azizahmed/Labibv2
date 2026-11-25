import { describe, expect, it } from 'vitest';
import { VmdClient, type SpawnOptions } from './client';
import { FakeVmd } from './fakeVmd';
import { VmService, type VmServiceOptions } from './service';

const settings = { on: true, cpus: 2, memory_mib: 4096, disk_gib: 32, sleep_after_min: 20 };

function rig(opts: Partial<VmServiceOptions> = {}) {
  const spawned: FakeVmd[] = [];
  const service = new VmService({
    dataDir: '/data',
    spawn: async () => {
      const vmd = new FakeVmd({
        status: () => ({ status: 'off', set_up: true, hypervisor: 'fake', settings, screens: [] }),
        'door.decide': () => ({ ok: true }),
        shutdown: () => ({ ok: true }),
      });
      spawned.push(vmd);
      return new VmdClient(vmd);
    },
    ...opts,
  });
  return { service, spawned };
}

const door = (id: number, host = 'deb.debian.org') => ({ id, host, port: 443, local: false, setup: false });
const settle = () => new Promise((r) => setTimeout(r, 5));

describe('VmService', () => {
  it('starts labib-vmd on first use and keeps it', async () => {
    const { service, spawned } = rig();
    const [a, b] = await Promise.all([service.client(), service.client()]);
    expect(a).toBe(b);
    expect(spawned).toHaveLength(1);
    expect((await service.status()).status).toBe('off');
  });

  it('starts it again after it ended', async () => {
    const { service, spawned } = rig();
    await service.client();
    spawned[0]!.exit(1, 'crashed');
    await settle();
    await service.client();
    expect(spawned).toHaveLength(2);
  });

  it('asks the app about each door request and passes its answer on', async () => {
    const asked: string[] = [];
    const { service, spawned } = rig({ onDoorRequest: (r) => { asked.push(r.host); return r.host === 'deb.debian.org' ? { allow: true } : { allow: false, reason: 'no thanks' }; } });
    await service.client();
    const vmd = spawned[0]!;
    vmd.push('door.request', door(1));
    vmd.push('door.request', door(2, 'evil.example'));
    await settle();
    expect(asked).toEqual(['deb.debian.org', 'evil.example']);
    expect(vmd.calls('door.decide')).toEqual([{ id: 1, allow: true }, { id: 2, allow: false, reason: 'no thanks' }]);
  });

  it('refuses a door request when there is no handler or the handler fails', async () => {
    const none = rig();
    await none.service.client();
    none.spawned[0]!.push('door.request', door(1));
    await settle();
    expect(none.spawned[0]!.calls('door.decide')[0]).toMatchObject({ id: 1, allow: false });
    const broken = rig({ onDoorRequest: () => { throw new Error('card could not open'); } });
    await broken.service.client();
    broken.spawned[0]!.push('door.request', door(7));
    await settle();
    expect(broken.spawned[0]!.calls('door.decide')[0]).toMatchObject({ id: 7, allow: false, reason: 'Labib could not ask' });
    const yes = rig({ onDoorRequest: () => true });
    await yes.service.client();
    yes.spawned[0]!.push('door.request', door(9));
    await settle();
    expect(yes.spawned[0]!.calls('door.decide')[0]).toEqual({ id: 9, allow: true });
  });

  it('forwards events to listeners that outlive a restart', async () => {
    const { service, spawned } = rig();
    const seen: string[] = [];
    service.on('status', (s) => seen.push(s.status));
    await service.client();
    spawned[0]!.push('status.changed', { status: 'starting' });
    spawned[0]!.exit(1);
    await settle();
    await service.client();
    spawned[1]!.push('status.changed', { status: 'running' });
    expect(seen).toEqual(['starting', 'running']);
  });

  it('reads a missing labib-vmd as "not available", not as a crash', async () => {
    const service = new VmService({ dataDir: '/data', locate: { env: {}, execPath: '/nowhere/app', resourcesPath: '/nowhere/res', exists: () => false } });
    const st = await service.status();
    expect(st).toMatchObject({ status: 'not_available', unavailable: 'missing_tool', set_up: false });
    expect(st.reason).toMatch(/labib-vmd is not with this copy/);
    await expect(service.client()).rejects.toMatchObject({ kind: 'missing_binary' });
  });

  it('hands out the backend and the screen source on the same sidecar, and stops it on dispose', async () => {
    const { service, spawned } = rig();
    const backend = service.backend();
    await backend.init();
    const src = service.screenSource();
    expect(src).toBeDefined();
    expect(spawned).toHaveLength(1);
    await service.dispose();
    expect(spawned[0]!.calls('shutdown')).toHaveLength(1);
    await expect(service.client()).rejects.toMatchObject({ kind: 'closed' });
  });

  describe('labib-vz on a Mac', () => {
    const seen: SpawnOptions[] = [];
    const make = (platform: string, env?: Record<string, string | undefined>) => new VmService({
      dataDir: '/data',
      ...(env ? { env } : {}),
      locate: { env: {}, execPath: '/app/Labib', resourcesPath: '/res', platform, exists: (p) => p === '/res/lib/labib/labib-vmd' || p === '/res/lib/labib/labib-vz' || p === '/res/lib/labib/labib-vmd.exe' },
      spawn: async (o) => {
        seen.push(o);
        return new VmdClient(new FakeVmd({ status: () => ({ status: 'off', set_up: true, hypervisor: 'fake', settings, screens: [] }), shutdown: () => ({ ok: true }) }));
      },
    });

    it('tells labib-vmd where it is', async () => {
      seen.length = 0;
      await make('darwin').client();
      expect(seen[0]!.env).toEqual({ LABIB_VZ: '/res/lib/labib/labib-vz' });
    });

    it('leaves an explicit LABIB_VZ alone and keeps the rest of the environment', async () => {
      seen.length = 0;
      await make('darwin', { LABIB_VZ: '/mine/labib-vz', OTHER: '1' }).client();
      expect(seen[0]!.env).toEqual({ LABIB_VZ: '/mine/labib-vz', OTHER: '1' });
      seen.length = 0;
      await make('darwin', { OTHER: '1' }).client();
      expect(seen[0]!.env).toEqual({ OTHER: '1', LABIB_VZ: '/res/lib/labib/labib-vz' });
    });

    it('says nothing about it off a Mac', async () => {
      seen.length = 0;
      await make('linux').client();
      await make('win32').client();
      expect(seen.map((o) => o.env)).toEqual([undefined, undefined]);
    });
  });
});
