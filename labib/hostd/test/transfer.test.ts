import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config';
import { Docker } from '../src/docker';
import { Hostd, backupScript, fillScript } from '../src/hostd';
import { createApp } from '../src/http';
import { GRANT_MS, pull, sourceUrl } from '../src/transfer';
import { FakeDocker } from './fakeDocker';

/** A computer sent from one host to another (README, "Moving computers"): two hostds, each with its own Docker, disk and token. */
const ENV = { LABIB_CLOUD_CONTROL_TOKEN: 'ctl_0123456789abcdef' };
const sha = (b: Buffer | string) => createHash('sha256').update(b).digest('hex');

function host(name: string, over: Record<string, string> = {}) {
  const dir = mkdtempSync(join(tmpdir(), `hostd-${name}-`));
  mkdirSync(join(dir, 'nginx'));
  const token = name.repeat(20).padEnd(40, 'x');
  const config = loadConfig({
    HOSTD_TOKEN: token, KNOCK_TOKEN: 'k'.repeat(40), DOCKER_URL: 'http://docker-proxy:2375', MAP_FILE: join(dir, 'nginx', 'computers.map'), BACKUP_DIR: join(dir, 'backups'),
    COMPUTER_DOMAIN: `${name}.c.labib.bot`, MAX_COMPUTERS: '5', READY_TIMEOUT_SECONDS: '5', PUBLIC_TIMEOUT_SECONDS: '0', KNOCK_HOLD_SECONDS: '0', ...over,
  });
  const fd = new FakeDocker();
  const s = { dir, token, config, fd, archive: randomBytes(300_000), jobs: [] as string[], exit: 0, t: Date.UTC(2026, 11, 23, 10), fetch: null as unknown as typeof fetch };
  fd.onJob = async (c) => {
    const script = c.spec.Cmd![0]!;
    s.jobs.push(script);
    const bind = c.spec.HostConfig.Mounts!.find((m) => m.Type === 'bind')!.Source;
    const m = /-c?z?c?f \/backups\/(\S+)\.tar\.gz\.part/.exec(script);
    if (m && s.exit === 0) {
      writeFileSync(join(bind, `${m[1]}.tar.gz`), s.archive);
      if (script.includes('--totals')) writeFileSync(join(bind, `${m[1]}.totals.part`), 'Total bytes written: 1234560 (1.2MiB, 99MiB/s)\n');
    }
    return s.exit;
  };
  const make = () => new Hostd(config, {
    docker: new Docker(config.DOCKER_URL, fd.fetch), probe: async () => true, sleep: async () => { s.t += 1000; }, now: () => s.t, memAvailableMb: async () => 32_000, log: () => undefined,
    fetch: ((u: string, i?: RequestInit) => s.fetch(u, i)) as typeof fetch,
  });
  let hostd = make();
  let app = createApp(hostd, config, { now: () => s.t });
  const req = async (method: string, path: string, body?: unknown, tok = token) => {
    const r = await app.request(path, { method, headers: { authorization: `Bearer ${tok}`, 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
    const text = await r.text();
    return { status: r.status, body: (text ? JSON.parse(text) : null) as any };
  };
  return Object.assign(s, {
    req, app: () => app, hostd: () => hostd,
    /** hostd starts again: what it had in memory is gone */
    restart: async () => { hostd = make(); app = createApp(hostd, config, { now: () => s.t }); await hostd.cleanupAtStart(); },
    map: (f = 'computers.map') => readFileSync(join(dir, 'nginx', f), 'utf8'),
    files: (id: string) => (existsSync(join(dir, 'backups', id)) ? readdirSync(join(dir, 'backups', id)) : []),
  });
}
type H = ReturnType<typeof host>;

describe('a computer sent to another host', () => {
  let a: H, b: H, id: string;
  /** what the receiving host's fetch meets: the sender, or whatever a test puts there */
  const toA = async (u: string | URL | Request, i?: RequestInit) => a.app().request(String(u).replace('https://a.labib.bot', ''), i as RequestInit);
  beforeEach(async () => {
    a = host('a'); b = host('b');
    b.fetch = toA as typeof fetch;
    id = (await a.hostd().create({ idempotencyKey: 'create-cmp_1', cpu: 2, memoryMb: 4096, diskGb: 12, port: 7443, env: ENV })).id;
    await a.hostd().stop(id);
  });
  const settle = (h: H, what: string, key: string) => h.hostd().ops.settled(`${id}/${what}/${key}`);
  const exported = async (key = 'mov1') => {
    await a.req('POST', `/v1/computers/${id}/export`, { key });
    await settle(a, 'export', key);
    return (await a.req('GET', `/v1/computers/${id}/work/export/${key}`)).body.result as { backup: { id: string; kind: string }; sizeBytes: number; sha256: string; contentBytes: number };
  };
  const target = (o: object = {}) => b.req('POST', '/v1/computers', { idempotencyKey: 'move-1', cpu: 2, memoryMb: 4096, diskGb: 12, port: 7443, env: ENV, id, start: false, aliases: [`${id}.a.c.labib.bot`], ...o });
  const imported = async (x: Awaited<ReturnType<typeof exported>>, o: object = {}, key = 'mov1') => {
    const { grant } = (await a.req('POST', `/v1/computers/${id}/backups/${x.backup.id}/grant`)).body;
    const r = await b.req('POST', `/v1/computers/${id}/import`, { key, from: 'https://a.labib.bot', grant, backupId: x.backup.id, sizeBytes: x.sizeBytes, sha256: x.sha256, contentBytes: x.contentBytes, ...o });
    if (r.status !== 202) return r.body;
    return settle(b, 'import', key);
  };

  it('goes over whole: packed while stopped, fetched once with a grant, checked, unpacked and compared, and only then started', async () => {
    const x = await exported();
    expect(x).toMatchObject({ backup: { kind: 'manual' }, sizeBytes: 300_000, sha256: sha(a.archive), contentBytes: 1234560 });
    const made = await target();
    expect(made).toMatchObject({ status: 201, body: { id, status: 'creating', publicUrl: `https://${id}.b.c.labib.bot`, cpu: 2, memoryMb: 4096, diskGb: 12 } });
    expect(b.fd.containers.get(`lc-${id}`)!.status).toBe('created');
    expect(b.map()).toContain(`${id} 127.0.0.1:32100;\n# also ${id}.a.c.labib.bot\n`);
    expect(await imported(x)).toMatchObject({ state: 'done', result: { sha256: x.sha256 } });
    expect(readFileSync(join(b.dir, 'backups', id, `${x.backup.id}.tar.gz`)).equals(a.archive)).toBe(true);
    expect((await b.req('POST', `/v1/computers/${id}/fill`, { key: 'mov1', backupId: x.backup.id, arch: 'arm64' })).status).toBe(202);
    expect(await settle(b, 'fill', 'mov1')).toEqual({ state: 'done', result: null });
    expect(b.jobs).toEqual([fillScript(x.backup.id, 'arm64')]);
    expect(fillScript('manual-1', 'arm64')).toMatch(/tar -xzf (\S+) -C \/data && tar -dzf \1 -C \/data && .*hold-until-told && echo arm64 > \/data\/core\/.labib\/programs-from$/);
    expect((await b.req('POST', `/v1/computers/${id}/start`)).body.status).toBe('running');
    // it lives here now: a fill can't touch it any more
    expect((await b.req('POST', `/v1/computers/${id}/fill`, { key: 'again', backupId: x.backup.id, arch: 'arm64' })).body.error.code).toBe('not_new');
    await b.req('POST', `/v1/computers/${id}/stop`);
    expect((await b.req('POST', `/v1/computers/${id}/fill`, { key: 'again', backupId: x.backup.id, arch: 'arm64' })).body.error.code).toBe('not_new');
    // a rebuild keeps its old names
    await b.req('POST', `/v1/computers/${id}/rebuild`);
    expect(b.map()).toContain(`# also ${id}.a.c.labib.bot`);
  });

  it('packs only a stopped computer, quickly and with its own processors, once per key, also after hostd started again', async () => {
    await a.hostd().start(id);
    expect((await a.req('POST', `/v1/computers/${id}/export`, { key: 'mov1' })).body.error.code).toBe('running');
    await a.hostd().stop(id);
    const x = await exported();
    await a.req('POST', `/v1/computers/${id}/export`, { key: 'mov1' });
    expect(a.jobs).toEqual([backupScript(x.backup.id, { fast: true })]);
    expect(a.files(id).sort()).toEqual([`${x.backup.id}.json`, `${x.backup.id}.tar.gz`]);
    await a.restart();
    expect((await a.req('GET', `/v1/computers/${id}/work/export/mov1`)).body).toMatchObject({ state: 'done', result: x });
    expect((await a.req('GET', `/v1/computers/${id}/work/export/other`)).body.error.code).toBe('unknown_key');
    // packing that failed says so, leaves nothing, and is done again when asked again
    a.exit = 2;
    await a.req('POST', `/v1/computers/${id}/export`, { key: 'mov2' });
    expect(await settle(a, 'export', 'mov2')).toMatchObject({ state: 'failed', error: { code: 'job_failed' } });
    expect(a.files(id).some((f) => f.endsWith('.part'))).toBe(false);
    a.exit = 0; a.t += 1000;
    await a.req('POST', `/v1/computers/${id}/export`, { key: 'mov2' });
    expect(await settle(a, 'export', 'mov2')).toMatchObject({ state: 'done' });
  });

  it('a move’s archive isn’t held to the reserve a backup must leave: it is made as before, and only a backup is refused', async () => {
    const full = host('d', { BACKUP_RESERVE_MB: '1000000000000' });
    const made = (await full.req('POST', '/v1/computers', { idempotencyKey: 'm', cpu: 1, memoryMb: 1024, diskGb: 12, port: 7443, env: ENV })).body.id as string;
    await full.req('POST', `/v1/computers/${made}/stop`);
    expect((await full.req('POST', `/v1/computers/${made}/backups`, { kind: 'nightly' })).body).toMatchObject({ error: { code: 'backup_no_room' } });
    expect(full.jobs).toEqual([]);
    await full.req('POST', `/v1/computers/${made}/export`, { key: 'mv1' });
    expect(await full.hostd().ops.settled(`${made}/export/mv1`)).toMatchObject({ state: 'done', result: { sizeBytes: 300_000 } });
    expect(full.jobs).toHaveLength(1);
    expect(full.jobs[0]).not.toContain('du -sk');
  });

  it('a grant opens one archive once, for two minutes, and is no one’s token', async () => {
    const x = await exported();
    const give = async () => (await a.req('POST', `/v1/computers/${id}/backups/${x.backup.id}/grant`)).body.grant as string;
    const get = (grant: string) => a.app().request('/transfer', { headers: { 'x-labib-grant': grant } });
    const g = await give();
    const r = await get(g);
    expect(r.status).toBe(200);
    expect(Object.fromEntries(r.headers)).toMatchObject({ 'content-length': '300000', 'x-accel-buffering': 'no', 'cache-control': 'no-store' });
    expect(sha(Buffer.from(await r.arrayBuffer()))).toBe(x.sha256);
    expect((await get(g)).status).toBe(404);
    const older = await give();
    const newer = await give();
    expect((await get(older)).status).toBe(404); // a new grant ends the one before
    a.t += GRANT_MS;
    expect((await get(newer)).status).toBe(404);
    const lost = await give();
    await a.restart();
    expect((await get(lost)).status).toBe(404);
    for (const bad of ['', 'x', a.token]) expect((await get(bad)).status).toBe(404);
    // giving one takes the host's token, a real computer and a real archive
    expect((await a.req('POST', `/v1/computers/${id}/backups/${x.backup.id}/grant`, undefined, b.token)).status).toBe(401);
    expect((await a.req('POST', `/v1/computers/${id}/backups/manual-20261223T100000999/grant`)).status).toBe(404);
    expect((await a.req('POST', `/v1/computers/..%2f..%2fetc/backups/${x.backup.id}/grant`)).status).toBe(404);
  });

  it('keeps nothing of an archive that was cut off, changed, longer, refused or stalled, and takes a good one after', async () => {
    const x = await exported();
    await target();
    const answers = (body: () => BodyInit | null, status = 200) => { b.fetch = (async () => new Response(body(), { status })) as typeof fetch; };
    const chunks = (n: number, end: (c: ReadableStreamDefaultController) => void) => new ReadableStream({ start(c) { c.enqueue(new Uint8Array(a.archive.subarray(0, n))); end(c); } });
    answers(() => chunks(1000, (c) => c.close()));
    expect(await imported(x)).toMatchObject({ state: 'failed', error: { code: 'transfer_failed', message: expect.stringContaining('cut off (1000 of 300000') } });
    answers(() => chunks(1000, (c) => setTimeout(() => c.error(new Error('socket hang up')), 5)));
    expect(await imported(x)).toMatchObject({ state: 'failed', error: { code: 'transfer_failed' } });
    answers(() => new Uint8Array(randomBytes(300_000)));
    expect(await imported(x)).toMatchObject({ state: 'failed', error: { code: 'bad_checksum' } });
    answers(() => new Uint8Array(randomBytes(300_001)));
    expect(await imported(x)).toMatchObject({ state: 'failed', error: { code: 'transfer_failed', message: expect.stringContaining('longer') } });
    answers(() => null, 404);
    expect(await imported(x)).toMatchObject({ state: 'failed', error: { code: 'transfer_failed', message: expect.stringContaining('404') } });
    b.fetch = (async () => { throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } }); }) as typeof fetch;
    expect(await imported(x)).toMatchObject({ state: 'failed', error: { code: 'transfer_failed', message: expect.stringContaining('ECONNREFUSED') } });
    expect(b.files(id)).toEqual([]);
    b.fetch = toA as typeof fetch;
    expect(await imported(x)).toMatchObject({ state: 'done' });
    // asked again (the answer was lost, or hostd started again): not fetched twice
    b.fetch = (async () => { throw new Error('fetched again'); }) as typeof fetch;
    expect(await imported(x)).toMatchObject({ state: 'done' });
    await b.restart();
    expect(await imported(x)).toMatchObject({ state: 'done' });
  });

  it('gives up a download that stands still', async () => {
    const dest = join(b.dir, 'x.tar.gz');
    const still = (async (_u: unknown, i?: RequestInit) => new Response(new ReadableStream({ start(c) { c.enqueue(new Uint8Array(10)); i?.signal?.addEventListener('abort', () => c.error(new Error('aborted'))); } }))) as typeof fetch;
    await expect(pull({ from: 'https://a.labib.bot', grant: 'g', dest, sizeBytes: 100, sha256: 'a'.repeat(64), sidecar: { path: `${dest}.json`, body: '' }, fetch: still, stallMs: 30 })).rejects.toMatchObject({ code: 'transfer_failed', message: 'The download stopped.' });
    expect(existsSync(`${dest}.part`)).toBe(false);
  });

  it('refuses before a byte is sent: too large, no room, a bad address, a bad id or hash', async () => {
    const x = await exported();
    await target();
    b.fetch = (async () => { throw new Error('fetched'); }) as typeof fetch;
    expect(await imported(x, { sizeBytes: 200 * 1024 ** 3 })).toMatchObject({ error: { code: 'too_big' } });
    expect(await imported(x, { contentBytes: 200 * 1024 ** 3 })).toMatchObject({ error: { code: 'too_big' } });
    const roomy = host('c', { MAX_DISK_GB: '9000000' });
    await roomy.req('POST', '/v1/computers', { idempotencyKey: 'm', cpu: 1, memoryMb: 1024, diskGb: 12, port: 7443, env: ENV, id, start: false });
    expect((await roomy.req('POST', `/v1/computers/${id}/import`, { key: 'k', from: 'https://a.labib.bot', grant: 'g', backupId: x.backup.id, sizeBytes: 4e15, sha256: x.sha256 })).body).toMatchObject({ error: { code: 'no_room' } });
    for (const from of ['http://a.labib.bot', 'file:///etc/passwd', 'https://u:p@a.labib.bot', 'https://a.labib.bot/?x=1', 'nonsense']) expect(await imported(x, { from })).toMatchObject({ error: { code: 'invalid' } });
    expect(sourceUrl('https://a.labib.bot/other')).toBe('https://a.labib.bot/transfer');
    expect(sourceUrl('http://127.0.0.1:8787')).toBe('http://127.0.0.1:8787/transfer');
    for (const o of [{ backupId: '../../x' }, { sha256: 'Z'.repeat(64) }, { key: '../k' }]) expect(await imported(x, o)).toMatchObject({ error: { code: 'invalid' } });
    expect(b.files(id)).toEqual([]);
  });

  it('makes a computer for one moving here only under a free id, once per key, and only with its own old names', async () => {
    expect((await target()).status).toBe(201);
    expect((await target()).body.id).toBe(id);
    expect((await target({ idempotencyKey: 'move-2' })).body.error.code).toBe('exists');
    for (const o of [{ id: '../../etc' }, { id: 'C12345678901' }, { aliases: ['evil.example.com'] }, { aliases: [`${id}.a.c.labib.bot; evil`] }, { id: undefined }]) {
      expect((await target({ idempotencyKey: 'move-3', ...o })).body.error.code).toBe('invalid');
    }
    // nobody can wake it before the backend starts it
    expect(await b.hostd().knock(id, '/secure')).toBe('stopped');
  });

  it('a computer that moved away is never started here again, until the move is undone, and nginx is told where it went', async () => {
    await a.hostd().pause(id);
    const to = `https://${id}.b.c.labib.bot`;
    await a.hostd().start(id);
    expect((await a.req('POST', `/v1/computers/${id}/moved`, { to })).body.error.code).toBe('running');
    await a.hostd().pause(id);
    for (const bad of ['https://evil.example.com', `http://${id}.b.c.labib.bot`, `https://${id}.a.c.labib.bot`, `${to}; }`]) expect((await a.req('POST', `/v1/computers/${id}/moved`, { to: bad })).body.error.code).toBe('invalid');
    expect((await a.req('POST', `/v1/computers/${id}/moved`, { to })).status).toBe(204);
    expect(a.map('moved.map')).toContain(`${id} ${id}.b.c.labib.bot;\n`);
    await a.restart();
    for (const what of ['start', 'rebuild']) expect((await a.req('POST', `/v1/computers/${id}/${what}`)).body.error.code).toBe('moved');
    expect(await a.hostd().knock(id, '/secure')).toBe('not_ready');
    expect(a.fd.containers.get(`lc-${id}`)!.status).toBe('exited');
    // the kept copy goes; the address still leads on
    expect((await a.req('DELETE', `/v1/computers/${id}?kept=1`)).status).toBe(204);
    await a.hostd().writeMap();
    expect(a.map()).not.toContain(id);
    expect(a.map('moved.map')).toContain(id);
    expect((await a.req('POST', `/v1/computers/${id}/moved`, { to: null })).status).toBe(204);
    expect(a.map('moved.map')).not.toContain(id);
  });

  it('deletes a kept copy only where the computer has moved away', async () => {
    expect((await a.req('DELETE', `/v1/computers/${id}?kept=1`)).body.error.code).toBe('not_moved');
    expect(a.fd.containers.has(`lc-${id}`)).toBe(true);
    expect((await b.req('DELETE', `/v1/computers/${id}?kept=1`)).status).toBe(204); // nothing there: nothing to do
  });

  it('says it can move computers, and what room it has', async () => {
    expect((await a.req('GET', '/v1/info')).body).toMatchObject({ transfers: 1, arch: process.arch, diskFreeMb: expect.any(Number) });
  });
});
