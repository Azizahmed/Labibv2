import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { offsiteCommand } from '../src/admin/offsite';
import { memoryRepo, pgRepo, type Repo } from '../src/db/repo';
import { DAY, MINUTE } from '../src/util';
import { admin, pgSchemaUrl } from './helpers';
import { OffsiteWorld } from './offsiteWorld';

vi.setConfig({ testTimeout: 90_000 }); // days go by, over real servers' work

/** the computers' copies off their servers (services/offsite.ts), with the real labib-hostd and a store that checks every signature */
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
const nightly = async (id: string) => { const c = await w.computer(id); return (await w.h.ctx.compute.listBackups(c.providerId!)).filter((b) => b.kind === 'nightly'); };

const pgUrl = await pgSchemaUrl();
const repos: Repo[] = [];
afterAll(async () => { for (const r of repos) await r.close(); });

describe.each([['memory', async () => memoryRepo()], ...(pgUrl ? [['postgres', async () => { const r = await pgRepo(pgUrl); repos.push(r); return r; }] as const] : [])] as [string, () => Promise<Repo>][])('every night (%s)', (_n, repo) => {
  it('the newest copy goes off the server, encrypted, is read back, and only then is the older one deleted; deleting the account takes it and its key', async () => {
    await world({ repo: await repo() });
    const p = await w.person('one@x.test');
    await w.night(p.id);
    const first = (await w.row(p.id))!;
    expect(first).toMatchObject({ next: null, live: null, trash: [], trashed: 0, error: null, fails: 0, copy: { store: `${new URL(w.s3.url).host}/labib-copies`, sizeBytes: 2_600_000, arch: process.arch } });
    expect([...w.s3.objects.keys()]).toEqual([first.copy!.object]);
    expect(w.s3.objects.get(first.copy!.object)!.length).toBe(first.copy!.storedBytes);
    expect(w.s3.objects.get(first.copy!.object)!.includes(p.data.subarray(5000, 5050))).toBe(false);
    expect(w.s3.seen.filter((r) => r.what === 'part').map((r) => r.n)).toEqual([1, 2, 3]);
    const next = await w.write(p.id);
    const before = w.s3.seen.length;
    await w.night(p.id);
    const second = (await w.row(p.id))!;
    expect(second.key).toBe(first.key);
    expect([...w.s3.objects.keys()]).toEqual([second.copy!.object]);
    expect(w.s3.objects.get(second.copy!.object)!.includes(next.subarray(5000, 5050))).toBe(false);
    // read back whole before the older one went
    const seen = w.s3.seen.slice(before);
    expect(seen.findIndex((r) => r.what === 'get' && r.key === second.copy!.object && r.bytes === second.copy!.storedBytes)).toBeGreaterThan(-1);
    expect(seen.findIndex((r) => r.what === 'delete')).toBeGreaterThan(seen.findIndex((r) => r.what === 'get'));
    expect(w.s3.uploads.size).toBe(0);
    // the server's own copies are as before
    expect(await nightly(p.id)).toHaveLength(2);
    expect(await said('status')).toMatch(/copy of .* UTC, \d+ hours old\n1 of 1 computers have a copy in 127\.0\.0\.1:\d+\/labib-copies, 0 late/);

    const a = (await w.repo.accounts.one({ email: 'one@x.test' }))!;
    await w.h.services.deletion.ask(a.id, 'one@x.test');
    await w.until(async () => (await w.repo.accountDeletions.get(a.id))?.status === 'done', 'the account is deleted', 900, HOUR);
    expect(w.s3.objects.size).toBe(0);
    expect(await w.row(p.id)).toBeUndefined();
    expect((await w.repo.jobs.find({})).filter((j) => JSON.stringify(j).includes(p.id) && j.status === 'queued')).toEqual([]);
  });
});

describe('without a store', () => {
  it('nothing changes: no job, no row, nothing asked of a server or said in the panel', async () => {
    await world({ store: false });
    const p = await w.person('one@x.test');
    await w.pass(2 * DAY);
    expect((await nightly(p.id)).length).toBeGreaterThan(0);
    expect(await w.repo.offsiteCopies.find({})).toEqual([]);
    expect((await w.repo.jobs.find({})).filter((j) => j.kind.startsWith('offsite'))).toEqual([]);
    expect(await w.repo.pulses.get('watch:offsite')).toBeUndefined();
    expect(w.asked.filter((x) => x.includes('offsite'))).toEqual([]);
    expect(w.s3.seen).toEqual([]);
    const op = await admin(w.h, 'boss@labib.bot');
    expect('offsite' in (await op.call('GET', '/v1/admin/servers')).json.items[0]).toBe(false);
    expect(await said('status')).toMatch(/^refused: No store/);
    await w.h.services.computers.runDelete(p.id);
  });
});

describe('when it goes wrong', () => {
  it('an upload that fails halfway keeps the older copy, clears up, and works again later with the newest', async () => {
    await world();
    const p = await w.person('one@x.test');
    await w.night(p.id);
    const old = (await w.row(p.id))!.copy!;
    w.s3.fault = (r) => (r.what === 'part' && r.n === 2 ? 500 : undefined);
    await w.write(p.id);
    await w.until(async () => ((await w.row(p.id))?.fails ?? 0) >= 2, 'two tries given up', 600, 5 * MINUTE);
    expect((await w.row(p.id))!).toMatchObject({ copy: old, error: 'The store answered 500.' });
    await w.until(async () => !(await w.row(p.id))!.next, 'nothing under way', 200, 5 * MINUTE);
    expect([...w.s3.objects.keys()]).toEqual([old.object]);
    expect(w.s3.uploads.size).toBe(0);
    expect((await nightly(p.id)).length).toBeGreaterThanOrEqual(2);
    expect((await w.computer(p.id)).state).toMatch(/running|asleep/);
    // no job counts as failed: it is tried again by itself
    expect((await w.repo.jobs.find({ status: 'failed' }))).toEqual([]);
    w.s3.fault = undefined;
    await w.night(p.id);
    const now = (await w.row(p.id))!;
    expect(now).toMatchObject({ error: null, fails: 0 });
    expect([...w.s3.objects.keys()]).toEqual([now.copy!.object]);
  });

  it('one that comes back changed is never taken for the copy', async () => {
    await world();
    const p = await w.person('one@x.test');
    await w.night(p.id);
    const old = (await w.row(p.id))!.copy!;
    w.s3.fault = (r) => { if (r.what === 'get') { const b = w.s3.objects.get(r.key)!; b[b.length >> 1]! ^= 1; } return undefined; };
    await w.until(async () => ((await w.row(p.id))?.fails ?? 0) >= 1, 'found out', 600, 5 * MINUTE);
    expect(await w.row(p.id)).toMatchObject({ copy: old, error: expect.stringContaining('doesn’t open') });
    expect([...w.s3.objects.keys()].filter((k) => k !== old.object).length).toBeLessThanOrEqual(1);
  });

  it('the store away for days: the operators hear of it once it is late, and again when it is over', async () => {
    await world();
    const p = await w.person('one@x.test');
    await w.night(p.id);
    const old = (await w.row(p.id))!.copy!;
    w.s3.down = true;
    await w.pass(DAY);
    expect(await w.open('offsite:late')).toBe(false);
    await w.pass(2 * DAY);
    expect(await w.open('offsite:late')).toBe(true);
    const mail = w.mailer.sent.find((m) => m.subject.includes('Copies off the servers are not being made'))!;
    expect(mail.text).toContain(p.id);
    expect(mail.text).toContain("can't be reached");
    expect(mail.text).toContain('offsite status');
    expect((await w.row(p.id))!.copy).toEqual(old);
    expect((await nightly(p.id)).length).toBeGreaterThanOrEqual(3); // the server's own go on
    expect(await said('status')).toContain('(LATE)');
    w.s3.down = false;
    await w.night(p.id);
    await w.pass(3 * HOUR);
    expect(await w.open('offsite:late')).toBe(false);
    expect(w.mailer.sent.some((m) => m.subject.includes('Over: Copies off the servers'))).toBe(true);
    expect(w.s3.objects.size).toBe(1);
    expect(w.s3.uploads.size).toBe(0);
  });

  it('the server starts again in the middle: asked again, the same upload goes on', async () => {
    await world();
    const p = await w.person('one@x.test');
    let hung = 0;
    w.s3.fault = (r) => (r.what === 'part' && r.n === 2 && !hung++ ? 'hang' : undefined);
    await w.until(() => hung > 0, 'sending', 600, 10 * MINUTE);
    const upload = (await w.row(p.id))!.next!.uploadId;
    await w.servers.get('one')!.restart();
    await w.until(async () => !!(await w.row(p.id))?.copy, 'done all the same');
    expect(w.s3.seen.filter((r) => r.what === 'create')).toHaveLength(1);
    expect(upload).toBeTruthy();
    expect(w.s3.uploads.size).toBe(0);
  });

  it('SERVER_SECRET was changed: no new copy is made under a key nobody can open, it is told, and a new key puts it right', async () => {
    await world();
    const p = await w.person('one@x.test');
    await w.night(p.id);
    const old = (await w.row(p.id))!;
    await w.boot({ SERVER_SECRET: 'another-secret-another-secret-another-01' });
    await w.pass(DAY + 6 * HOUR);
    expect((await w.row(p.id))!.copy).toEqual(old.copy);
    expect(await w.open('offsite:late')).toBe(true);
    expect(w.mailer.sent.map((m) => m.text).join()).toContain('was SERVER_SECRET changed?');
    w.servers.get('one')!.down = true;
    expect(await said('restore', p.id, 'two', 'now')).toContain('key can’t be opened');
    w.servers.get('one')!.down = false;
    expect(await said('new-key', 'all')).toContain('1 computer(s) would lose');
    expect((await w.row(p.id))!.key).toBe(old.key);
    expect(await said('new-key', 'all', 'now')).toContain('1 computer(s) have a new key');
    await w.until(async () => !!(await w.row(p.id))?.copy, 'a copy under the new key');
    expect((await w.row(p.id))!.key).not.toBe(old.key);
    expect(w.s3.objects.size).toBe(1);
  });

  it('a server whose labib-hostd is older is left alone, and it is said why once it is late', async () => {
    await world();
    const p = await w.person('one@x.test');
    const mover = w.h.ctx.compute.mover!;
    const hosts = mover.hosts;
    mover.hosts = async () => (await hosts()).map((h) => ({ ...h, room: h.room && { ...h.room, offsite: false } }));
    await w.pass(3 * DAY);
    expect(w.asked.filter((x) => x.includes('offsite'))).toEqual([]);
    expect(w.s3.seen).toEqual([]);
    expect((await w.row(p.id))!.error).toContain("one's labib-hostd can't make copies off the server yet");
    expect(await w.open('offsite:late')).toBe(true);
    mover.hosts = hosts;
    await w.night(p.id);
  });

  it('another store: the next copy goes there, and the old bucket is said to need clearing by hand', async () => {
    await world();
    const p = await w.person('one@x.test');
    await w.night(p.id);
    await w.boot({ OFFSITE_S3_BUCKET: 'labib-new' });
    w.s3.bucket = 'labib-new';
    expect(await said('status')).toContain('no copy off the server yet');
    await w.until(async () => (await w.row(p.id))!.copy!.store.endsWith('/labib-new') && !(await w.row(p.id))!.next, 'a copy in the new one', 600, 5 * MINUTE);
    await w.h.ctx.alerts.settled();
    expect((await w.repo.alerts.find({})).map((a) => a.id)).toContain('offsite:old-store');
    expect((await w.row(p.id))!.trash).toEqual([]);
  });
});
