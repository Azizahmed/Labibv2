import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { open } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config';
import { Docker } from '../src/docker';
import { Hostd, fillScript } from '../src/hostd';
import { createApp } from '../src/http';
import { CHUNK, Sealed, storedSize, storeUrl, unseal } from '../src/offsite';
import { FakeDocker } from './fakeDocker';
import { fakeS3, presigned, SECRET, type FakeS3 } from './fakeS3';

const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
const secret = () => randomBytes(32).toString('base64url');
const tmp = () => mkdtempSync(join(tmpdir(), 'offsite-'));

describe('the format', () => {
  const seal = async (plain: Buffer, key: string, about = 'cmp_1') => {
    const path = join(tmp(), 'a');
    writeFileSync(path, plain);
    const f = await open(path, 'r');
    try {
      const s = new Sealed(f, plain.length, key, about);
      const all = async (from: number, to: number) => { const out: Buffer[] = []; for await (const b of s.range(from, to)) out.push(b); return Buffer.concat(out); };
      const whole = await all(0, s.storedBytes);
      return { s, all, whole, sha256: s.sha256(), pieces: async (n: number) => { const out: Buffer[] = []; for (let i = 0; i < s.storedBytes; i += n) out.push(await all(i, Math.min(i + n, s.storedBytes))); return Buffer.concat(out); } , close: () => f.close() };
    } catch (e) { await f.close(); throw e; }
  };
  const unsealed = async (b: Buffer, key: string, about = 'cmp_1', step = 65_536) => {
    const out: Buffer[] = [];
    for await (const x of unseal((async function* () { for (let i = 0; i < b.length; i += step) yield b.subarray(i, i + step); })(), key, about)) out.push(x);
    return Buffer.concat(out);
  };
  const HEAD = 40, BOX = CHUNK + 16;

  it('gives back the same bytes, whatever the size and however it was cut into parts', async () => {
    for (const size of [0, 1, CHUNK - 1, CHUNK, CHUNK + 1, 3 * CHUNK, 3 * CHUNK + 12_345]) {
      const plain = randomBytes(size);
      const key = secret();
      const x = await seal(plain, key);
      expect(x.whole.length).toBe(storedSize(size));
      expect(x.sha256).toBe(sha(plain));
      // (a byte or two can be in there by chance)
      if (size >= 64) expect(x.whole.includes(plain.subarray(0, 64))).toBe(false);
      // any part again is the same part: a retry never shows the store two texts under one nonce
      expect((await x.pieces(700_001)).equals(x.whole)).toBe(true);
      expect((await x.pieces(HEAD + BOX)).equals(x.whole)).toBe(true);
      for (const step of [65_536, BOX, 10 * CHUNK]) expect((await unsealed(x.whole, key, 'cmp_1', step)).equals(plain)).toBe(true);
      await x.close();
    }
  });

  it('refuses a wrong key, another computer’s copy, and one that was changed, cut, reordered, repeated or put together from two', async () => {
    const key = secret();
    const plain = randomBytes(3 * CHUNK + 1000);
    const x = await seal(plain, key);
    const other = await seal(plain, key); // the same archive again: another salt
    const w = x.whole;
    const box = (i: number, from = w) => from.subarray(HEAD + i * BOX, HEAD + (i + 1) * BOX);
    const bad = async (b: Buffer, k = key, about = 'cmp_1') => expect(unsealed(b, k, about)).rejects.toMatchObject({ code: 'offsite_damaged' });
    await bad(w, secret());
    await bad(w, key, 'cmp_2');
    for (const at of [0, 20, HEAD, HEAD + CHUNK + 3, w.length - 1]) { const c = Buffer.from(w); c[at]! ^= 1; await bad(c); }
    for (const n of [0, 10, HEAD, HEAD + 5, HEAD + BOX, HEAD + 2 * BOX, HEAD + 3 * BOX, w.length - 1]) await bad(w.subarray(0, n));
    await bad(Buffer.concat([w, randomBytes(1)]));
    const head = w.subarray(0, HEAD);
    await bad(Buffer.concat([head, box(1), box(0), box(2), box(3)]));
    await bad(Buffer.concat([head, box(0), box(0), box(1), box(2), box(3)]));
    await bad(Buffer.concat([head, box(0), box(2), box(3)]));
    await bad(Buffer.concat([head, box(0), box(1, other.whole), box(2), box(3)]));
    await bad(Buffer.concat([head, box(3)]));
    expect((await unsealed(w, key)).equals(plain)).toBe(true);
    await x.close(); await other.close();
  });
});

const ENV = { LABIB_CLOUD_CONTROL_TOKEN: 'ctl_0123456789abcdef' };
function host(name: string, over: Record<string, string> = {}, size = 2_600_000) {
  const dir = tmp();
  mkdirSync(join(dir, 'nginx'));
  const config = loadConfig({
    HOSTD_TOKEN: name.repeat(40).slice(0, 40), KNOCK_TOKEN: 'k'.repeat(40), MAP_FILE: join(dir, 'nginx', 'computers.map'), BACKUP_DIR: join(dir, 'backups'), COMPUTER_DOMAIN: `${name}.c.labib.bot`,
    MAX_COMPUTERS: '5', READY_TIMEOUT_SECONDS: '5', PUBLIC_TIMEOUT_SECONDS: '0', KNOCK_HOLD_SECONDS: '0', OFFSITE_MB_PER_S: '0', ...over,
  });
  const fd = new FakeDocker();
  const s = { dir, config, fd, archive: randomBytes(size), jobs: [] as string[], logs: [] as string[], t: Date.UTC(2026, 11, 25, 3), room: 500 * 1024 ** 3, stallMs: 2000 };
  fd.onJob = async (c) => {
    s.jobs.push(c.spec.Cmd![0]!);
    const m = /-c?z?c?f \/backups\/(\S+)\.part/.exec(c.spec.Cmd![0]!);
    if (m) writeFileSync(join(c.spec.HostConfig.Mounts!.find((x) => x.Type === 'bind')!.Source, m[1]!), s.archive);
    return 0;
  };
  const make = () => new Hostd(config, { docker: new Docker(config.DOCKER_URL, fd.fetch), probe: async () => true, sleep: async () => undefined, now: () => s.t, memAvailableMb: async () => 32_000, room: async () => s.room, log: (l) => s.logs.push(l), store: { get stallMs() { return s.stallMs; }, retryMs: 5 } });
  let hostd = make();
  let app = createApp(hostd, config);
  return Object.assign(s, {
    hostd: () => hostd,
    restart: async () => { hostd = make(); app = createApp(hostd, config); await hostd.cleanupAtStart(); },
    req: async (method: string, path: string, body?: unknown) => {
      const r = await app.request(path, { method, headers: { authorization: `Bearer ${config.HOSTD_TOKEN}`, 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
      const text = await r.text();
      return { status: r.status, body: (text ? JSON.parse(text) : null) as any };
    },
    files: (id: string) => (existsSync(join(dir, 'backups', id)) ? readdirSync(join(dir, 'backups', id)).sort() : []),
  });
}
type H = ReturnType<typeof host>;

describe('a backup’s copy in a store', () => {
  const PART = 1_000_000;
  let s3: FakeS3, a: H, id: string, bid: string, key: string;
  let n = 0;
  const make = async (h: H, o: object = {}) => (await h.req('POST', '/v1/computers', { idempotencyKey: `create-${++n}`, cpu: 1, memoryMb: 1024, diskGb: 12, port: 7443, env: ENV, ...o })).body.id as string;
  beforeEach(async () => {
    s3 = await fakeS3();
    a = host('a');
    key = secret();
    id = await make(a);
    bid = (await a.req('POST', `/v1/computers/${id}/backups`, { kind: 'nightly' })).body.id;
  });
  afterEach(async () => {
    // nothing anybody could use is ever said
    const said = JSON.stringify(a.logs);
    for (const x of [key, SECRET, 'X-Amz', '127.0.0.1']) expect(said).not.toContain(x);
    await s3.close();
  });
  const job = (o: object = {}) => ({ key: 'k1', about: 'cmp_1', secret: key, limitMs: 60_000, ...o });
  const upload = (name = 'copy-1') => { const up = `up${++n}/+=`; s3.uploads.set(up, { key: name, parts: new Map() }); return up; };
  const partUrls = (up: string, size = a.archive.length, name = 'copy-1') => Array.from({ length: Math.ceil(storedSize(size) / PART) }, (_, i) => presigned(s3, 'PUT', name, { partNumber: String(i + 1), uploadId: up }));
  const send = async (urls: string[], o: object = {}, h = a) => {
    const r = await h.req('POST', `/v1/computers/${id}/offsite/send`, job({ backupId: bid, partBytes: PART, urls, ...o }));
    if (r.status !== 202) return r.body;
    return h.hostd().ops.settled(`${id}/send/${(o as { key?: string }).key ?? 'k1'}`) as Promise<any>;
  };
  /** what the backend does once the parts are there */
  const whole = (up: string, name = 'copy-1') => { const u = s3.uploads.get(up)!; s3.objects.set(name, Buffer.concat([...u.parts].sort((x, y) => x[0] - y[0]).map(([, p]) => p.body))); s3.uploads.delete(up); };
  const sent = async () => { const up = upload(); const r = await send(partUrls(up)); whole(up); return r.result as { etags: string[]; storedBytes: number; sizeBytes: number; sha256: string }; };
  const back = (x: { storedBytes: number; sizeBytes: number; sha256: string }, o: object = {}) => job({ url: presigned(s3, 'GET', 'copy-1'), storedBytes: x.storedBytes, sizeBytes: x.sizeBytes, sha256: x.sha256, ...o });
  const check = async (x: Awaited<ReturnType<typeof sent>>, o: object = {}) => {
    const k = `c${++n}`;
    const r = await a.req('POST', `/v1/computers/${id}/offsite/check`, { ...back(x, o), key: k });
    return r.status === 202 ? (a.hostd().ops.settled(`${id}/check/${k}`) as Promise<any>) : r.body;
  };

  it('goes over encrypted in parts, reads back as sent, and comes back byte for byte on another host, ready to be filled in', async () => {
    const x = await sent();
    expect(x).toMatchObject({ sizeBytes: 2_600_000, storedBytes: storedSize(2_600_000), sha256: sha(a.archive), etags: [expect.any(String), expect.any(String), expect.any(String)] });
    expect(s3.seen.map((r) => r.n)).toEqual([1, 2, 3]);
    const stored = s3.objects.get('copy-1')!;
    expect(stored.length).toBe(x.storedBytes);
    expect(stored.includes(a.archive.subarray(1000, 1040))).toBe(false);
    expect(await check(x)).toEqual({ state: 'done', result: null });
    // the archive here is as it was, and nothing else was written
    expect(a.files(id)).toEqual([`${bid}.tar.gz`]);
    expect((await a.req('GET', '/v1/info')).body).toMatchObject({ offsite: 1 });

    const b = host('b');
    await make(b, { id, start: false });
    const ask = () => b.req('POST', `/v1/computers/${id}/offsite/fetch`, { ...back(x), key: 'mv1', backupId: bid });
    expect((await ask()).status).toBe(202);
    expect(await b.hostd().ops.settled(`${id}/import/mv1`)).toMatchObject({ state: 'done', result: { sizeBytes: 2_600_000, sha256: x.sha256, backup: { id: bid } } });
    expect(readFileSync(join(b.dir, 'backups', id, `${bid}.tar.gz`)).equals(a.archive)).toBe(true);
    expect(b.files(id)).toEqual([`${bid}.json`, `${bid}.tar.gz`]);
    // asked again after a restart: not fetched twice
    const before = s3.seen.length;
    await b.restart();
    expect((await ask()).body.state).toBe('done');
    expect((await b.req('GET', `/v1/computers/${id}/work/import/mv1`)).body.state).toBe('done');
    expect(s3.seen.length).toBe(before);
    expect((await b.req('POST', `/v1/computers/${id}/fill`, { key: 'mv1', backupId: bid, arch: 'arm64' })).status).toBe(202);
    await b.hostd().ops.settled(`${id}/fill/mv1`);
    expect(b.jobs.at(-1)).toBe(fillScript(bid, 'arm64'));
    expect(JSON.stringify(b.logs)).not.toContain(key);
  });

  it('a part that fails on the way is sent again, the same; one that keeps failing ends the work and leaves the backup alone', async () => {
    let cuts = 0;
    s3.fault = (r) => (r.what === 'part' && r.n === 2 && cuts++ < 2 ? (cuts === 1 ? 'cut' : 503) : undefined);
    const x = await sent();
    expect(s3.seen.map((r) => r.n)).toEqual([1, 2, 2, 2, 3]);
    expect(x.sha256).toBe(sha(a.archive));
    expect(await check(x)).toMatchObject({ state: 'done' });

    s3.fault = (r) => (r.what === 'part' && r.n === 2 ? 500 : undefined);
    expect(await send(partUrls(upload()), { key: 'k2' })).toMatchObject({ state: 'failed', error: { code: 'offsite_refused', message: 'The store answered 500.' } });
    s3.fault = (r) => (r.what === 'part' ? 403 : undefined);
    const tried = s3.seen.length;
    expect(await send(partUrls(upload()), { key: 'k3' })).toMatchObject({ state: 'failed', error: { code: 'offsite_refused', message: 'The store answered 403.' } });
    expect(s3.seen.length - tried).toBe(1); // a refusal isn't argued with
    s3.fault = undefined; s3.down = true;
    expect(await send(partUrls(upload()), { key: 'k4' })).toMatchObject({ state: 'failed', error: { code: 'offsite_failed' } });
    s3.down = false;
    a.stallMs = 60;
    s3.fault = () => 'hang';
    expect(await send(partUrls(upload()), { key: 'k5' })).toMatchObject({ state: 'failed', error: { code: 'offsite_failed', message: expect.stringContaining('ESTALLED') } });
    a.stallMs = 60_000;
    expect(await send(partUrls(upload()), { key: 'k6', limitMs: 80 })).toMatchObject({ state: 'failed', error: { code: 'offsite_failed', message: 'It took too long.' } });
    expect(readFileSync(join(a.dir, 'backups', id, `${bid}.tar.gz`)).equals(a.archive)).toBe(true);
  });

  it('reading back finds a copy that was changed, cut or swapped, one of another computer and a wrong key', async () => {
    const x = await sent();
    const good = s3.objects.get('copy-1')!;
    const damaged = { state: 'failed', error: { code: 'offsite_damaged' } };
    const flipped = Buffer.from(good); flipped[1_500_000]! ^= 1;
    for (const b of [flipped, good.subarray(0, 2_000_000), Buffer.concat([good, Buffer.alloc(5)])]) { s3.objects.set('copy-1', b); expect(await check(x)).toMatchObject(damaged); }
    s3.objects.set('copy-1', good);
    expect(await check(x, { secret: secret() })).toMatchObject(damaged);
    expect(await check(x, { about: 'cmp_2' })).toMatchObject(damaged);
    expect(await check(x, { sha256: 'a'.repeat(64) })).toMatchObject(damaged);
    s3.objects.delete('copy-1');
    expect(await check(x)).toMatchObject({ error: { code: 'offsite_refused', message: 'The store answered 404.' } });
    // and none of these ever becomes a backup
    s3.objects.set('copy-1', flipped);
    const b = host('b');
    await make(b, { id, start: false });
    await b.req('POST', `/v1/computers/${id}/offsite/fetch`, { ...back(x), key: 'mv1', backupId: bid });
    expect(await b.hostd().ops.settled(`${id}/import/mv1`)).toMatchObject(damaged);
    expect(b.files(id)).toEqual([]);
    // the good one is taken when it is asked for again
    s3.objects.set('copy-1', good);
    await b.req('POST', `/v1/computers/${id}/offsite/fetch`, { ...back(x), key: 'mv1', backupId: bid });
    expect(await b.hostd().ops.settled(`${id}/import/mv1`)).toMatchObject({ state: 'done' });
  });

  it('a connection that breaks while reading is taken up where it stopped', async () => {
    const x = await sent();
    let cuts = 0;
    s3.fault = (r) => (r.what === 'get' && cuts++ < 2 ? 'cut' : undefined);
    expect(await check(x)).toMatchObject({ state: 'done' });
    const gets = s3.seen.filter((r) => r.what === 'get').map((r) => Number(/=(\d+)/.exec(r.range!)![1]));
    expect(gets).toHaveLength(3);
    expect(gets[1]).toBeGreaterThan(gets[0]!);
    expect(gets[2]).toBeGreaterThan(gets[1]!);
  });

  it('hostd starts again in the middle: it knows nothing of the work, and the same parts are sent again when asked', async () => {
    const up = upload();
    let reached!: () => void;
    const half = new Promise<void>((r) => { reached = r; });
    s3.fault = (r) => { if (r.n === 2) { reached(); return 'hang'; } return undefined; };
    const first = send(partUrls(up));
    await half;
    await a.restart();
    expect((await a.req('GET', `/v1/computers/${id}/work/send/k1`)).body.error.code).toBe('unknown_key');
    s3.fault = undefined;
    const r = await send(partUrls(up));
    expect(r).toMatchObject({ state: 'done' });
    whole(up);
    expect(await check(r.result)).toMatchObject({ state: 'done' });
    void first;
  });

  it('holds nothing up: the computer starts, stops, is backed up and deleted while its copy is on the way', async () => {
    let reached!: () => void;
    const half = new Promise<void>((r) => { reached = r; });
    a.stallMs = 60_000;
    s3.fault = () => { reached(); return 'hang'; };
    const work = send(partUrls(upload()));
    await half;
    expect((await a.req('POST', `/v1/computers/${id}/stop`)).body.status).toBe('stopped');
    expect((await a.req('POST', `/v1/computers/${id}/start`)).body.status).toBe('running');
    a.t += 86_400_000;
    expect((await a.req('POST', `/v1/computers/${id}/backups`, { kind: 'nightly' })).status).toBe(201);
    await a.req('POST', `/v1/computers/${id}/stop`);
    a.t += 1000;
    await a.req('POST', `/v1/computers/${id}/export`, { key: 'mv' });
    expect(await a.hostd().ops.settled(`${id}/export/mv`)).toMatchObject({ state: 'done' });
    // another computer's copy waits for its turn: one at a time
    const id2 = await make(a);
    const bid2 = (await a.req('POST', `/v1/computers/${id2}/backups`, { kind: 'nightly' })).body.id;
    await a.req('POST', `/v1/computers/${id2}/offsite/send`, job({ key: 'k9', backupId: bid2, partBytes: PART, urls: partUrls(upload('copy-2'), a.archive.length, 'copy-2') }));
    await new Promise((r) => setTimeout(r, 50));
    expect(s3.seen.filter((r) => r.key === 'copy-2')).toEqual([]);
    s3.fault = (r) => (r.key === 'copy-1' ? 'hang' : undefined);
    expect((await a.req('DELETE', `/v1/computers/${id}`)).status).toBe(204);
    expect(await work).toMatchObject({ state: 'failed', error: { code: 'deleted' } });
    expect(await a.hostd().ops.settled(`${id2}/send/k9`)).toMatchObject({ state: 'done' });
  });

  it('goes no faster than OFFSITE_MB_PER_S', async () => {
    const slow = host('s', { OFFSITE_MB_PER_S: '4' }, 6_000_000);
    const other = await make(slow);
    const b = (await slow.req('POST', `/v1/computers/${other}/backups`, { kind: 'nightly' })).body.id;
    const began = Date.now();
    await slow.req('POST', `/v1/computers/${other}/offsite/send`, job({ backupId: b, partBytes: 10_000_000, urls: [presigned(s3, 'PUT', 'slow', { partNumber: '1', uploadId: upload('slow') })] }));
    const r = await slow.hostd().ops.settled(`${other}/send/k1`);
    expect(r, JSON.stringify([r, s3.bad, s3.seen])).toMatchObject({ state: 'done' });
    expect(Date.now() - began).toBeGreaterThan(900);
    expect(loadConfig({ HOSTD_TOKEN: 'x'.repeat(40), KNOCK_TOKEN: 'x'.repeat(40) }).OFFSITE_MB_PER_S).toBe(20);
  });

  it('refuses before a byte is sent: a bad address, no such backup or computer, parts that don’t fit, no room, too large', async () => {
    const urls = partUrls(upload());
    for (const bad of ['http://store.example/x', 'file:///etc/passwd', 'https://u:p@store.example/x', 'nonsense']) expect(await send([bad])).toMatchObject({ error: { code: 'invalid' } });
    expect(storeUrl('https://store.example/x?y=1').host).toBe('store.example');
    expect(await send(urls, { backupId: 'nightly-20200101T000000000' })).toMatchObject({ error: { code: 'no_backup' } });
    expect(await send(urls, { backupId: '../../x' })).toMatchObject({ error: { code: 'no_backup' } });
    expect(await send(urls.slice(1))).toMatchObject({ error: { code: 'invalid' } });
    expect(await send(urls, { secret: 'short' })).toMatchObject({ error: { code: 'invalid' } });
    expect((await a.req('POST', '/v1/computers/caaaaaaaaaaa/offsite/send', job({ backupId: bid, partBytes: PART, urls }))).status).toBe(404);
    const x = { storedBytes: 10, sizeBytes: 200 * 1024 ** 3, sha256: 'a'.repeat(64) };
    const fetchIt = (o: object = {}) => a.req('POST', `/v1/computers/${id}/offsite/fetch`, { ...back({ ...x, ...o }), backupId: bid });
    expect((await fetchIt()).body.error.code).toBe('too_big');
    a.room = 1024 ** 3;
    expect((await fetchIt({ sizeBytes: 1000 })).body.error.code).toBe('no_room');
    expect(s3.seen).toEqual([]);
  });
});
