import { afterEach, describe, expect, it, vi } from 'vitest';
import { offsiteCommand } from '../src/admin/offsite';
import { RESTORING_LINE } from '../src/services/moves';
import { DAY, MINUTE } from '../src/util';
import { admin } from './helpers';
import { MIB, OffsiteWorld } from './offsiteWorld';

vi.setConfig({ testTimeout: 90_000 }); // days go by, over real servers' work

/** the computers' copies off their servers (services/offsite.ts) when a computer is deleted or moves, or its server is lost; with the real labib-hostd and a store that checks every signature */
const HOUR = 60 * MINUTE;
let w: OffsiteWorld;
const world = async (o: Parameters<typeof OffsiteWorld.make>[0] = {}) => (w = await OffsiteWorld.make(o));
afterEach(async () => {
  if (!w) return;
  await w.close();
  expect(await w.leaks()).toEqual([]);
  expect(w.s3.bad).toEqual([]);
});
const said = async (...args: string[]) => { const lines: string[] = []; const end = await offsiteCommand(w.h.services, args, (l) => lines.push(l)).catch((e: Error) => `refused: ${e.message}`); return [...lines, end].join('\n'); };

describe('deleting', () => {
  it('60 days after a plan ended; until then its last copy stays, though no new one is made', async () => {
    await world();
    const p = await w.person('one@x.test');
    await w.night(p.id);
    const copy = (await w.row(p.id))!.copy!;
    const sub = (await w.repo.subscriptions.find({}))[0]!;
    await w.repo.subscriptions.update(sub.id, { status: 'expired', endedAt: w.h.now() });
    await w.repo.computers.update(p.id, { exportUntil: w.h.now() + 60 * DAY });
    await w.h.services.computers.runStop(p.id, 'export-only', w.h.now() - DAY);
    await w.pass(3 * DAY);
    expect((await w.row(p.id))!.copy).toEqual(copy);
    expect(await w.open('offsite:late')).toBe(false);
    expect(await w.h.services.computers.runDelete(p.id)).toBeGreaterThan(w.h.now());
    expect(w.s3.objects.size).toBe(1);
    w.h.advance(58 * DAY);
    expect(await w.h.services.computers.runDelete(p.id)).toBeNull();
    expect((await w.computer(p.id)).state).toBe('deleted');
    expect(w.s3.objects.size).toBe(0);
    expect(await w.row(p.id)).toBeUndefined();
  });

  it('with the store away: the key goes at once, the objects when it answers, and the operators hear if that takes days', async () => {
    await world();
    const p = await w.person('one@x.test');
    const q = await w.person('two@x.test');
    await w.night(p.id);
    await w.until(async () => !!(await w.row(q.id))?.copy, 'the other one’s');
    w.s3.down = true;
    await w.repo.computers.update(p.id, { state: 'export-only', exportUntil: null });
    await w.repo.subscriptions.update((await w.repo.subscriptions.one({ ownerId: (await w.computer(p.id)).ownerId }))!.id, { status: 'expired' });
    await w.h.services.computers.runDelete(p.id);
    expect((await w.computer(p.id)).state).toBe('deleted');
    expect(await w.row(p.id)).toMatchObject({ key: null, copy: null, next: null, trashed: 1 });
    await w.pass(2 * DAY + 4 * HOUR);
    expect(await w.open('offsite:delete')).toBe(true);
    w.s3.down = false;
    await w.pass(3 * HOUR);
    expect(await w.row(p.id)).toBeUndefined();
    expect([...w.s3.objects.keys()].every((k) => k.includes(q.id))).toBe(true);
    expect(await w.open('offsite:delete')).toBe(false);
  });

  it('while its copy is on the way: nothing of it stays', async () => {
    await world();
    const p = await w.person('one@x.test');
    w.s3.fault = (r) => (r.what === 'part' && r.n === 2 ? 'hang' : undefined);
    await w.until(() => w.s3.seen.some((r) => r.n === 2), 'sending', 600, 10 * MINUTE);
    await w.repo.subscriptions.update((await w.repo.subscriptions.find({}))[0]!.id, { status: 'expired' });
    await w.repo.computers.update(p.id, { state: 'export-only', exportUntil: null });
    await w.h.services.computers.runDelete(p.id);
    w.s3.fault = undefined;
    await w.pass(2 * HOUR);
    expect(w.s3.objects.size).toBe(0);
    expect(w.s3.uploads.size).toBe(0);
    expect(await w.row(p.id)).toBeUndefined();
  });

  it('one that was deleted by an older version of this server is found by the hourly check; one bought again gets a key of its own', async () => {
    await world();
    const p = await w.person('one@x.test');
    await w.night(p.id);
    const key = (await w.row(p.id))!.key;
    await w.repo.computers.update(p.id, { state: 'deleted', deletedAt: w.h.now(), providerId: null });
    await w.h.services.offsite.sweep();
    expect(w.s3.objects.size).toBe(0);
    expect(await w.row(p.id)).toBeUndefined();
    await w.repo.computers.update(p.id, { state: 'running', deletedAt: null, providerId: 'one:cnewmachine0' });
    await w.h.services.offsite.sweep();
    expect((await w.row(p.id))!.key).not.toBe(key);
  });
});

describe('a computer that moves', () => {
  it('keeps its copy, and the next one is made from its new server; the move waits for nothing', async () => {
    await world();
    const p = await w.person('one@x.test');
    await w.night(p.id);
    const copy = (await w.row(p.id))!.copy!;
    // the next copy hangs on its way while the computer moves
    w.s3.fault = (r) => (r.what === 'part' ? 'hang' : undefined);
    const parts = w.s3.seen.length;
    await w.until(() => w.s3.seen.slice(parts).some((r) => r.what === 'part'), 'sending', 600, 10 * MINUTE);
    const m = await w.h.services.moves.ask({ computerId: p.id, toHost: 'two', by: 'boss@labib.bot' });
    await w.until(async () => (await w.repo.moves.get(m.id))!.live === null, 'moved', 300, 5000);
    expect((await w.repo.moves.get(m.id))!).toMatchObject({ step: 'done', error: null });
    expect((await w.computer(p.id)).providerId).toMatch(/^two:/);
    expect((await w.row(p.id))!.copy).toEqual(copy);
    expect(w.s3.objects.has(copy.object)).toBe(true);
    w.s3.fault = undefined;
    await w.night(p.id);
    await w.night(p.id);
    expect(w.s3.objects.size).toBe(1);
    expect(w.hostLogs.some((l) => l.startsWith('two: copied'))).toBe(true);
    // (the old server's hung part, tried again hours later by this test's clock)
    w.s3.bad = w.s3.bad.filter((b) => b !== 'part: expired');
  });
});

describe('a server is lost', () => {
  it('its computers come back on another one from their copies, whole; the lost one can never speak for them again', async () => {
    await world();
    w.servers.get('two')!.down = true; // (both computers are made on the first)
    const p = await w.person('one@x.test');
    const q = await w.person('two@x.test', 3 * MIB);
    w.servers.get('two')!.down = false;
    await w.night(p.id);
    await w.until(async () => !!(await w.row(q.id))?.copy, 'the other one’s', 300, 5 * MINUTE);
    const one = w.servers.get('one')!, two = w.servers.get('two')!;
    // while it lives, nothing is brought back
    expect(await said('restore', p.id, 'two', 'now')).toContain('Move it instead');
    one.docker.containers.forEach((c) => { c.status = 'running'; }); // (it slept)
    await w.beat();
    expect(await said('restore', p.id, 'two', 'now')).toContain('called this server within the last 10 minutes');
    one.docker.containers.forEach((c) => { c.status = 'exited'; });
    await w.repo.computers.update(p.id, { lastHeartbeatAt: w.h.now() - DAY });
    expect(await said('restore', p.id, 'two', 'now')).toContain('one answers and still has this computer. Move it instead');
    one.docker.containers.forEach((c) => { c.status = 'running'; });
    await w.beat();
    await w.write(p.id); // work since the copy, which is lost with the server
    one.down = true;
    w.h.advance(20 * MINUTE);
    expect(await said('restore', p.id, 'one')).toContain('Give the new one another name');
    expect(await said('restore', p.id, 'three')).toContain('no server called three');
    expect(await said('restore', 'cmp_nobody', 'two')).toContain('no such computer');
    expect(await said('restore', p.id)).toContain('usage');
    // first only what it would do
    const plan = await said('restore', 'server:one', 'two');
    expect(plan).toMatch(/would come back on two from its copy of .* UTC: the last \d+ hours of its work are lost/);
    expect(plan).toContain('2 computer(s) can be brought back. Nothing was done yet');
    expect(await w.repo.moves.find({})).toEqual([]);
    expect(await said('restore', 'server:one', 'two', 'now')).toContain('2 computer(s) asked for');
    expect(await said('restore', p.id, 'two', 'now')).toContain('being moved or brought back already');
    await w.until(async () => (await w.computer(p.id)).moving, 'closed');
    const c = await w.h.call('GET', '/v1/computer', { token: p.token });
    expect(JSON.stringify(c.json)).toContain(RESTORING_LINE);
    await w.until(async () => (await w.repo.moves.find({ live: { ne: null } })).length === 0, 'both back', 400, 5000);
    for (const m of await w.repo.moves.find({})) expect(m).toMatchObject({ step: 'done', error: null, copy: 'kept' });
    expect((await w.files(p.id)).equals(p.data)).toBe(true);
    expect((await w.files(q.id)).equals(q.data)).toBe(true);
    expect(await w.computer(p.id)).toMatchObject({ state: 'running', moving: null, progress: null, tokenGen: 1, providerId: expect.stringMatching(/^two:/), publicUrl: expect.stringContaining('.two.c.labib.test') });
    expect((await w.h.call('GET', '/v1/computer', { token: p.token })).status).toBe(200);
    // its next copy is made from the new server
    await w.night(p.id);
    expect(w.s3.objects.size).toBe(2);

    // the lost server comes back with its old copies running: they may do nothing, and are deleted after their week
    one.down = false;
    const told = await w.beat();
    const own = (await w.computer(p.id)).providerId!.split(':')[1];
    expect(told.get(`one:${own}`)).toBe('on-hold');
    expect(['ok', undefined]).toContain(told.get(`two:${own}`)); // (undefined: it sleeps)
    await w.pass(8 * DAY);
    expect(one.docker.containers.size).toBe(0);
    expect(two.docker.containers.size).toBe(2);
    expect((await w.repo.moves.find({ copy: 'kept' }))).toEqual([]);
  });

  it('a copy that can’t be opened or is gone brings nothing back, and leaves the computer to be tried again', async () => {
    await world();
    const p = await w.person('one@x.test');
    await w.night(p.id);
    const object = (await w.row(p.id))!.copy!.object;
    const good = Buffer.from(w.s3.objects.get(object)!);
    w.servers.get('one')!.down = true;
    w.h.advance(20 * MINUTE);
    w.s3.objects.delete(object);
    expect(await said('restore', p.id, 'two', 'now')).toContain('The store no longer has its copy');
    const bad = Buffer.from(good); bad[1000]! ^= 1;
    w.s3.objects.set(object, bad);
    const m = await w.h.services.moves.restore({ computerId: p.id, toHost: 'two', by: 'command' });
    await w.until(async () => (await w.repo.moves.get(m.id))!.live === null, 'given up', 400, 5000);
    expect((await w.repo.moves.get(m.id))!).toMatchObject({ step: 'failed', error: { code: 'copyFailed' } });
    expect(await w.computer(p.id)).toMatchObject({ state: 'asleep', moving: null, providerId: expect.stringMatching(/^one:/) });
    expect(w.servers.get('two')!.docker.containers.size).toBe(0);
    w.s3.objects.set(object, good);
    const again = await w.h.services.moves.restore({ computerId: p.id, toHost: 'two', by: 'command' });
    await w.until(async () => (await w.repo.moves.get(again.id))!.live === null, 'back', 400, 5000);
    expect((await w.files(p.id)).equals(p.data)).toBe(true);
  });
});

describe('the servers page', () => {
  it('says how many of a server’s computers have a copy off it, and how old the oldest is', async () => {
    await world();
    const p = await w.person('one@x.test');
    const op = await admin(w.h, 'boss@labib.bot');
    const line = async (name: string) => (await op.call('GET', '/v1/admin/servers')).json.items.find((s: { name: string }) => s.name === name).offsite;
    expect(await line('one')).toEqual({ of: 1, good: 0, oldest: null });
    await w.night(p.id);
    await op.signIn();
    expect(await line('one')).toEqual({ of: 1, good: 1, oldest: (await w.row(p.id))!.copy!.backupAt });
    expect(await line('two')).toEqual({ of: 0, good: 0, oldest: null });
    expect((await op.call('POST', '/v1/admin/servers/one/test')).json.offsite).toMatchObject({ of: 1, good: 1 });
  });
});
