import { describe, expect, it } from 'vitest';
import { backendTokenFor } from '../src/context';
import { enqueue } from '../src/context';
import { KEEP_COPY_MS, MOVING_LINE } from '../src/services/moves';
import { DAY, MINUTE } from '../src/util';
import { World } from './moveWorld';

const own = (id: string) => id.split(':')[1]!;

describe('moving a computer', () => {
  it('goes to the other server whole, keeps the old copy a week, then deletes it', async () => {
    const w = await World.make();
    const was = await w.row();
    const steps: string[] = [];
    const m = await w.start();
    await w.until(async () => { const s = (await w.move()).step; if (steps.at(-1) !== s) steps.push(s); return (await w.move()).live === null; }, 'the move');
    expect(await w.move()).toMatchObject({ step: 'done', copy: 'kept', leftId: was.providerId, error: null, toHost: 'two' });
    expect(await w.wellOn('two')).toBeNull();
    const c = await w.row();
    expect(c).toMatchObject({ providerId: `two:${own(was.providerId!)}`, tokenGen: 1, movedFrom: [was.publicUrl], controlKey: was.controlKey });
    // the old one: stopped, marked, and told nothing but `on-hold` should its server ever start it
    expect(w.box(was.providerId!)!.status).toBe('stopped');
    expect(w.hosts.marks.get(was.providerId!)).toBe(c.publicUrl);
    const old = { token: backendTokenFor(w.h.ctx, w.id) };
    expect((await w.h.call('GET', '/v1/computer/standing', old)).json).toEqual({ state: 'on-hold' });
    expect((await w.h.call('POST', '/v1/connect/ticket', { ...old, body: { publicKey: Buffer.alloc(32, 1).toString('base64url') } })).status).toBe(401);
    // the apps learn the address it had, so a device paired there finds it
    const v = (await w.h.call('GET', '/v1/computer', { token: w.token })).json;
    expect(v.computer).toMatchObject({ publicUrl: c.publicUrl, movedFrom: [was.publicUrl] });
    // its old name is served by the new server too, once DNS points there
    expect((w.box(c.providerId!)!.spec as unknown as { aliases: string[] }).aliases).toEqual([new URL(was.publicUrl!).hostname]);
    // a week later
    w.h.advance(KEEP_COPY_MS - DAY); await w.beat(); await w.h.work();
    expect(w.box(was.providerId!)).toBeDefined();
    w.h.advance(DAY + MINUTE); await w.beat(); await w.h.work();
    expect(w.box(was.providerId!)).toBeUndefined();
    expect((await w.move(m.id)).copy).toBe('deleted');
    expect(await w.wellOn('two')).toBeNull();
  });

  it('shows the person one plain state while it is down, and refuses what would touch it', async () => {
    const w = await World.make();
    await w.start();
    await w.until(async () => !!(await w.row()).moving, 'closing');
    const you = { token: w.token };
    const v = (await w.h.call('GET', '/v1/computer', you)).json;
    expect(v).toMatchObject({ state: 'waking', progress: MOVING_LINE });
    for (const [path, body] of [['start', {}], ['repair', { kind: 'recover' }], ['export-start', {}], ['pair', { device: { name: 'Phone', platform: 'ios' } }]] as const) {
      const r = await w.h.call('POST', `/v1/computer/${path}`, { ...you, body });
      expect(r.json, path).toEqual({ error: { code: 'not_ready', message: MOVING_LINE } });
    }
    expect(await w.wellOn('two')).toBeNull();
  });

  it('holds every other job on the computer until it is over, then does them', async () => {
    const w = await World.make();
    await w.start();
    await w.until(async () => !!(await w.row()).moving, 'closing');
    const calls = w.h.compute.calls.length;
    for (const kind of ['pause', 'wake', 'backup', 'stop', 'resize', 'close', 'delete', 'repair', 'revoke', 'open']) {
      await enqueue(w.h.ctx, `computer.${kind}`, { computerId: w.id, ...(kind === 'resize' ? { shape: { cpu: 4, memory: 8, disk: 40 } } : {}), ...(kind === 'revoke' ? { deviceId: 'dev_x' } : {}), ...(kind === 'stop' ? { to: 'export-only' } : {}) }, { key: `test:${kind}` });
    }
    await w.until(async () => !(await w.row()).moving, 'the move');
    // nothing but the move touched the machines meanwhile
    expect(w.h.compute.calls.slice(calls).filter((c) => ['resize', 'pause', 'createBackup', 'rebuild'].includes(c))).toEqual([]);
    await w.until(async () => (await w.jobs()).filter((j) => j.key?.startsWith('test:')).every((j) => j.status !== 'queued'), 'the jobs');
    expect(w.box((await w.row()).providerId!)!.shape).toMatchObject({ cpu: 4, memory: 8 });
    expect(w.h.control.calls.filter((c) => c.call === 'revokeDevice')).toHaveLength(1);
    expect(await w.wellOn('two')).toBeNull();
  });

  it('waits for an agent at work, half an hour at most', async () => {
    const w = await World.make();
    await w.h.ctx.repo.computers.update(w.id, { agentBusy: true });
    w.beat = async () => undefined; // it goes on saying so
    await w.start();
    for (let i = 0; i < 20; i++) { await w.h.work(); w.h.advance(MINUTE); }
    expect((await w.move()).step).toBe('waiting');
    expect((await w.row()).moving ?? null).toBeNull();
    for (let i = 0; i < 15; i++) { await w.h.work(); w.h.advance(MINUTE); }
    expect((await w.row()).moving).toBe((await w.move()).id);
  });

  it('moves one that sleeps, and one whose plan ended, which stays stopped', async () => {
    const w = await World.make();
    const old = (await w.row()).providerId!;
    await w.h.compute.pause(old); await w.h.ctx.repo.computers.update(w.id, { state: 'asleep' });
    await w.start(); await w.until(w.over(), 'the move');
    expect(await w.wellOn('two')).toBeNull();
    // it sleeps again on its own, sooner than a whole idle window
    const back = (await w.move()).backAt!;
    await w.until(async () => { await w.h.services.computers.sweep(); return (await w.row()).state === 'asleep'; }, 'sleeping again');
    expect(w.h.now() - back).toBeLessThan(8 * MINUTE);

    const e = await World.make();
    await e.h.compute.stop((await e.row()).providerId!); await e.h.ctx.repo.computers.update(e.id, { state: 'export-only', exportUntil: e.h.now() + 40 * DAY });
    await e.start(); await e.until(e.over(), 'the move');
    const c = await e.row();
    expect(c).toMatchObject({ state: 'export-only', moving: null, exportUntil: expect.any(Number) });
    expect(c.providerId).toMatch(/^two:/);
    expect(e.box(c.providerId!)).toMatchObject({ status: 'stopped', data: 'my agents and files' });
    expect(e.twice).toEqual([]);
    // and it opens for a copy there
    expect((await e.h.call('POST', '/v1/computer/export-start', { token: e.token, body: {} })).json.copy).toMatchObject({ state: 'starting' });
    await e.h.work();
    expect(e.box(c.providerId!)!.status).toBe('running');
  });

  it('refuses a server that can’t take it before touching anything', async () => {
    const cases: [string, Partial<import('../src/adapters/compute/types').HostRoom>][] = [
      ['draining', { state: 'draining' }], ['oldServer', { transfers: false }], ['noImage', { imagePresent: false }], ['full', { maxComputers: 0 }], ['tooBig', { maxCpus: 0.5 }], ['tooBig', { maxMemoryMb: 512 }], ['tooBig', { maxDiskGb: 1 }],
      ['noMemory', { memAvailableMb: 1500 }], ['noDisk', { diskFreeMb: 500 }],
    ];
    const w = await World.make();
    const room = { ...w.hosts.rooms.get('two')! };
    for (const [code, over] of cases) {
      w.hosts.rooms.set('two', { ...room, ...over });
      await expect(w.start(), code).rejects.toMatchObject({ code });
      // and when it turned so after it was asked
      w.hosts.rooms.set('two', room);
      const m = await w.start();
      w.hosts.rooms.set('two', { ...room, ...over });
      await w.until(w.over(), code);
      expect(await w.move(m.id), code).toMatchObject({ step: 'failed', error: { code }, closedAt: null });
      w.hosts.rooms.set('two', room);
    }
    w.hosts.rooms.set('one', { ...room, name: 'one', transfers: false });
    const m = await w.start(); await w.until(w.over(), 'an old source');
    expect((await w.move(m.id)).error!.code).toBe('oldServer');
    await expect(w.start('one')).rejects.toMatchObject({ code: 'sameServer' });
    await expect(w.start('nine')).rejects.toMatchObject({ code: 'noServer' });
    expect(w.names.filter((n) => ['stop', 'reserve', 'prepare', 'export'].includes(n))).toEqual([]);
    expect(await w.wellOn('one')).toBeNull();
  });

  it('goes back to the old server when a copy, a transfer, a restore or the new computer fails', async () => {
    const bad = { code: 'mismatch', message: 'not the same bytes' };
    const cases: [string, (w: World) => void][] = [
      ['saveFailed', (w) => { w.hosts.failing.export = [bad, bad, bad, bad]; }],
      ['copyFailed', (w) => { w.hosts.failing.import = [bad, bad, bad, bad]; }],
      ['noDisk', (w) => { w.hosts.failing.import = [{ code: 'no_room', message: 'no room' }]; }],
      ['fillFailed', (w) => { w.hosts.failing.fill = [bad, bad, bad, bad]; }],
      ['notSame', (w) => { const f = w.h.control.bootstrap; w.h.control.bootstrap = async (c, r) => ({ ...(await f.call(w.h.control, c, r)), ...(c.publicUrl.includes('.two.') ? { key: 'another' } : {}) }); }],
      ['oldImage', (w) => { const f = w.h.control.bootstrap; w.h.control.bootstrap = async (c, r) => ({ ...(await f.call(w.h.control, c, r)), ...(c.publicUrl.includes('.two.') ? { revision: 1 } : {}) }); }],
      ['notSame', (w) => { const f = w.h.control.saveDevices; w.h.control.saveDevices = async (c) => ({ ...(await f.call(w.h.control, c)), ...(c.publicUrl.includes('.two.') ? { devices: [] } : {}) }); }],
      ['unhealthy', (w) => { const f = w.h.compute.start; w.h.compute.start = async (id: string) => { if (id.startsWith('two:')) throw new Error('did not answer in 180 s'); return f.call(w.h.compute, id); }; }],
      ['noMemory', (w) => { const f = w.h.compute.start; w.h.compute.start = async (id: string) => { if (id.startsWith('two:')) throw new Error('503 low_memory: The host has 10 MB free'); return f.call(w.h.compute, id); }; }],
      ['unhealthy', (w) => { const f = w.beat; w.beat = async () => { if ((await w.move())?.step === 'checking') return; return f.call(w); }; }],
      ['noAnswer', (w) => { for (const id of w.h.compute.boxes.keys()) w.hosts.silent.add(`${own(id)}.two.fake.test`); }],
      ['sourceRan', (w) => { const f = w.hosts.mover.fill; w.hosts.mover.fill = async (id, key, b, a) => { await f(id, key, b, a); w.box(id.replace('two:', 'one:'))!.status = 'running'; }; }],
    ];
    await Promise.all(cases.map(async ([code, set]) => {
      const w = await World.make();
      set(w);
      await w.start();
      await w.until(w.over(), code);
      expect(await w.move(), code).toMatchObject({ step: 'failed', error: { code } });
      if (code !== 'sourceRan') expect(await w.wellOn('one'), code).toBeNull();
      expect([...w.h.compute.boxes.keys()].filter((id) => id.startsWith('two:')), code).toEqual([]);
      expect((await w.row()).tokenGen ?? 0).toBe(0);
    }));
  });

  it('tries a failed piece of work again before it gives up', async () => {
    const w = await World.make();
    const bad = { code: 'stalled', message: 'the line went quiet' };
    w.hosts.failing.export = [bad]; w.hosts.failing.import = [bad, bad, bad]; w.hosts.failing.fill = [bad];
    await w.start(); await w.until(w.over(), 'the move');
    expect((await w.move()).step).toBe('done');
    expect(await w.wellOn('two')).toBeNull();
  });

  it('can be cancelled until the switch', async () => {
    for (const at of ['reserving', 'saving', 'checking'] as const) {
      const w = await World.make();
      const m = await w.start();
      if (at === 'reserving') w.hosts.silent.add(`${own((await w.row()).providerId!)}.two.fake.test`);
      if (at === 'saving') { const f = w.hosts.mover.work; w.hosts.mover.work = async (id, what, key) => (what === 'export' ? { state: 'running' } : f(id, what, key)); }
      if (at === 'checking') { const f = w.beat; w.beat = async () => { if ((await w.move())?.step === 'checking') return; return f.call(w); }; }
      await w.until(async () => (await w.move()).step === at, at);
      await w.h.services.moves.cancel(m.id);
      await w.until(w.over(), 'cancelled');
      expect((await w.move()).step).toBe('cancelled');
      expect(await w.wellOn('one'), at).toBeNull();
      await expect(w.h.services.moves.cancel(m.id)).rejects.toMatchObject({ code: 'tooLate' });
    }
  });

  it('moves back home, over the copy it left there, and away again', async () => {
    const w = await World.make();
    const first = (await w.row()).providerId!;
    await w.start(); await w.until(w.over(), 'there');
    w.box((await w.row()).providerId!)!.data = 'my agents and files';
    await w.start('one'); await w.until(w.over(), 'back');
    expect((await w.move()).step).toBe('done');
    expect(await w.wellOn('one')).toBeNull();
    const c = await w.row();
    expect(c).toMatchObject({ providerId: first, tokenGen: 2 });
    expect(c.movedFrom).toHaveLength(1);
    await w.start('two'); await w.until(w.over(), 'again');
    expect(await w.wellOn('two')).toBeNull();
    // the copies of the first moves were replaced on the way: only the last one is still kept, and goes on its day
    w.h.advance(KEEP_COPY_MS + MINUTE); await w.beat(); await w.h.work();
    expect([...w.h.compute.boxes.keys()]).toEqual([(await w.row()).providerId]);
    expect(await w.wellOn('two')).toBeNull();
  });

  it('goes back to the old copy when asked, also when the new server is gone', async () => {
    const w = await World.make();
    const m = await w.start(); await w.until(w.over(), 'there');
    await w.h.services.moves.goBack(m.id, false);
    await w.until(w.over(), 'back');
    expect((await w.move()).step).toBe('undone');
    expect(await w.wellOn('one')).toBeNull();
    expect((await w.row()).tokenGen).toBe(0);
    w.h.advance(KEEP_COPY_MS + MINUTE); await w.beat(); await w.h.work();
    expect([...w.h.compute.boxes.keys()]).toEqual([(await w.row()).providerId]);

    const d = await World.make();
    const k = await d.start(); await d.until(d.over(), 'there');
    d.hosts.down.add('two');
    await d.h.services.moves.goBack(k.id, false);
    await d.until(d.over(), 'refused');
    expect(await d.move()).toMatchObject({ step: 'done', error: { code: 'newDown' }, copy: 'kept' });
    await d.h.services.moves.goBack(k.id, true);
    await d.until(d.over(), 'forced');
    expect((await d.move()).step).toBe('undone');
    // the lost server comes back with its computer still running: it is told to rest, and only the old one works
    await d.beat(); await d.h.work(); await d.until(async () => (await d.row()).state === 'running', 'the old one');
    await d.beat();
    expect([...d.working]).toEqual([(await d.row()).providerId]);
    expect((await d.row()).providerId).toMatch(/^one:/);
    expect(d.twice).toEqual([]);
  });

  it('keeps the old copy while the new computer has not been heard from, and never deletes the one in use', async () => {
    const w = await World.make();
    const old = (await w.row()).providerId!;
    const m = await w.start(); await w.until(w.over(), 'there');
    await w.h.ctx.repo.computers.update(w.id, { lastHeartbeatAt: 1 });
    w.h.advance(KEEP_COPY_MS + MINUTE); await w.h.work();
    expect(w.box(old)).toBeDefined();
    expect(w.h.logs.some((l) => /ALERT.*hasn't been heard from/.test(l))).toBe(true);
    // a row put back by hand: what the job was to delete is the computer itself
    await w.h.ctx.repo.computers.update(w.id, { providerId: old });
    w.h.advance(2 * DAY); await w.h.work();
    expect(w.box(old)).toBeDefined();
    expect((await w.move(m.id)).copy).toBeNull();
  });

  it('a computer deleted later takes its old copy with it', async () => {
    const w = await World.make();
    await w.start(); await w.until(w.over(), 'there');
    const sub = (await w.h.ctx.repo.subscriptions.find({}))[0]!;
    await w.h.ctx.repo.subscriptions.update(sub.id, { status: 'ended' } as never);
    await w.h.ctx.repo.computers.update(w.id, { state: 'export-only', exportUntil: w.h.now() });
    expect((await w.h.call('POST', '/v1/computer/delete', { token: w.token, body: { confirm: 'delete' } })).status).toBe(200);
    w.h.advance(MINUTE); await w.h.work();
    expect((await w.row()).state).toBe('deleted');
    expect(w.h.compute.boxes.size).toBe(0);
  });

  it('the same move asked twice is one, and two runs of its job at once do no harm', async () => {
    const w = await World.make();
    const m = await w.start();
    await expect(w.start()).rejects.toMatchObject({ code: 'already' });
    for (let i = 0; i < 200 && !(await w.over(m.id)()); i++) {
      await w.beat();
      await Promise.all([w.h.services.moves.run(m.id), w.h.services.moves.run(m.id)]);
      w.h.advance(15_000);
    }
    expect((await w.move()).step).toBe('done');
    expect(await w.wellOn('two')).toBeNull();
  });
});

describe('emptying a server', () => {
  const three = async (): Promise<World> => {
    const w = await World.make({ servers: ['one', 'two', 'three'] });
    const { subscribe } = await import('./helpers');
    for (const n of [1, 2]) await subscribe(w.h, `other${n}@example.com`);
    for (const b of w.h.compute.boxes.values()) b.data = 'my agents and files';
    return w;
  };
  it('moves its computers one after another', async () => {
    const w = await three();
    const r = await w.h.services.moves.drain({ fromHost: 'one', toHost: null, by: 'boss@labib.bot' });
    expect(r.moves).toHaveLength(3); expect(r.refused).toEqual([]);
    let most = 0;
    await w.until(async () => {
      const down = (await w.h.ctx.repo.computers.find({})).filter((c) => c.moving).length;
      most = Math.max(most, down);
      return (await w.h.ctx.repo.moves.find({ live: { ne: null } })).length === 0;
    }, 'the drain', 900);
    expect(most).toBe(1);
    expect((await w.h.ctx.repo.moves.find({})).map((m) => m.step)).toEqual(['done', 'done', 'done']);
    expect(await w.h.services.moves.on('one')).toEqual([]);
    expect(w.twice).toEqual([]);
  });
  it('stops after one that failed once it was closed: the rest are not taken down for nothing', async () => {
    const w = await three();
    const bad = { code: 'x', message: 'no' };
    w.hosts.failing.export = [bad, bad, bad, bad];
    await w.h.services.moves.drain({ fromHost: 'one', toHost: 'two', by: 'boss@labib.bot' });
    await w.until(async () => (await w.h.ctx.repo.moves.find({ live: { ne: null } })).length === 0, 'the drain', 900);
    expect((await w.h.ctx.repo.moves.find({}, { orderBy: ['createdAt', 'asc'] })).map((m) => m.error?.code)).toEqual(['saveFailed', 'batchStopped', 'batchStopped']);
    expect(await w.h.services.moves.on('one')).toHaveLength(3);
  });
});
