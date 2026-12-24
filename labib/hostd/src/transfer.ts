import { createHash, randomBytes } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { rename, rm, statfs, writeFile } from 'node:fs/promises';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream as WebStream } from 'node:stream/web';
import { HostdError } from './errors';

/**
 * One backup archive from one host to another (a computer being moved; README, "Moving computers"). The receiving host
 * pulls it from the sending one, so the bytes cross the network once and never pass through the backend:
 *
 *  1. the backend asks the sending host for a grant (`POST …/backups/<bid>/grant`, with that host's token): 32 random
 *     bytes, good for one download of that one archive within two minutes, kept only as a hash in this process's memory;
 *  2. it hands the grant to the receiving host (`POST …/import`, with that host's own token), which opens
 *     `GET /transfer` on the sender with the grant in the `X-Labib-Grant` header.
 *
 * The grant is never in a URL (nginx writes paths to its log, not this header), and neither host ever holds the other's
 * token. The archive has people's files and sign-ins: there is no link to it that works twice or later.
 */

export const GRANT_HEADER = 'x-labib-grant';
export const GRANT_MS = 2 * 60_000;
/** a download that delivers nothing for this long is given up (the backend starts it again with a new grant) */
export const STALL_MS = 90_000;
/** a whole download, at most: 80 GB (the largest disk) at 15 MB/s is an hour and a half */
export const PULL_MS = 3 * 3_600_000;
/** what an archive is allowed to leave free on this host's disk */
export const ROOM_LEFT_BYTES = 2 * 1024 ** 3;

const GRANT_RE = /^[A-Za-z0-9_-]{43}$/;
export const SHA_RE = /^[0-9a-f]{64}$/;
const digest = (s: string): string => createHash('sha256').update(s).digest('hex');

export interface Granted { id: string; backupId: string }

/** the grants given out and not used yet (memory only: a restart of hostd ends them all) */
export class Grants {
  private live = new Map<string, Granted & { until: number }>();
  constructor(private now: () => number = Date.now) {}
  give(g: Granted): { grant: string; expiresAt: number } {
    const t = this.now();
    for (const [k, v] of this.live) if (v.until <= t || (v.id === g.id && v.backupId === g.backupId)) this.live.delete(k);
    const grant = randomBytes(32).toString('base64url');
    const until = t + GRANT_MS;
    this.live.set(digest(grant), { ...g, until });
    return { grant, expiresAt: until };
  }
  /** what a grant opens, once: it is gone whatever happens to the download */
  take(grant: string): Granted | null {
    if (!GRANT_RE.test(grant)) return null;
    const k = digest(grant);
    const g = this.live.get(k);
    if (!g) return null;
    this.live.delete(k);
    return g.until > this.now() ? { id: g.id, backupId: g.backupId } : null;
  }
}

/** a file's SHA-256 and size, read in pieces */
export async function hashFile(path: string): Promise<{ sha256: string; sizeBytes: number }> {
  const h = createHash('sha256');
  let n = 0;
  for await (const chunk of createReadStream(path, { highWaterMark: 1 << 20 })) { h.update(chunk as Buffer); n += (chunk as Buffer).length; }
  return { sha256: h.digest('hex'), sizeBytes: n };
}

/** bytes a new file may take on the disk `dir` is on */
export async function roomFor(dir: string): Promise<number> {
  const s = await statfs(dir);
  return Number(s.bavail) * Number(s.bsize);
}

/** the address the archive comes from: another host's hostd over https (plain http only on this machine: the rehearsal) */
export function sourceUrl(from: string): string {
  let u: URL;
  try { u = new URL(from); } catch { throw new HostdError(400, 'invalid', 'from must be the sending host’s address.'); }
  const local = u.hostname === '127.0.0.1' || u.hostname === 'localhost';
  if ((u.protocol !== 'https:' && !(u.protocol === 'http:' && local)) || u.username || u.password || u.search || u.hash) {
    throw new HostdError(400, 'invalid', 'from must be the sending host’s https address.');
  }
  return `${u.origin}/transfer`;
}

export interface Pull {
  from: string; grant: string; dest: string; sizeBytes: number; sha256: string;
  /** kept beside the archive once it is whole */
  sidecar: { path: string; body: string };
  fetch?: typeof fetch; stallMs?: number; totalMs?: number;
}

/**
 * Download the archive into `<dest>.part` while hashing it, and give it its name only when its length and SHA-256 are the
 * ones the sender told the backend. Anything else (cut off, stalled, longer or other than said) leaves no file behind.
 */
export async function pull(p: Pull): Promise<void> {
  const part = `${p.dest}.part`;
  const stop = new AbortController();
  const why = (m: string) => new HostdError(503, 'transfer_failed', m);
  const total = setTimeout(() => stop.abort(why('The download took too long.')), p.totalMs ?? PULL_MS);
  let stall: ReturnType<typeof setTimeout> | undefined;
  const alive = () => { clearTimeout(stall); stall = setTimeout(() => stop.abort(why('The download stopped.')), p.stallMs ?? STALL_MS); };
  try {
    alive();
    const res = await (p.fetch ?? fetch)(sourceUrl(p.from), {
      headers: { [GRANT_HEADER]: p.grant, 'accept-encoding': 'identity' }, redirect: 'error', signal: stop.signal,
    });
    if (!res.ok || !res.body) { await res.body?.cancel().catch(() => undefined); throw why(`The sending host answered ${res.status}.`); }
    if (Number(res.headers.get('content-length') ?? p.sizeBytes) !== p.sizeBytes) { await res.body.cancel().catch(() => undefined); throw why('The sending host has another archive than the one announced.'); }
    const h = createHash('sha256');
    let n = 0;
    await pipeline(
      Readable.fromWeb(res.body as unknown as WebStream),
      new Transform({
        transform(chunk: Buffer, _e, cb) {
          alive();
          n += chunk.length;
          if (n > p.sizeBytes) { cb(why('The archive is longer than announced.')); return; }
          h.update(chunk);
          cb(null, chunk);
        },
      }),
      createWriteStream(part, { mode: 0o600 }),
      { signal: stop.signal },
    );
    if (n !== p.sizeBytes) throw why(`The download was cut off (${n} of ${p.sizeBytes} bytes).`);
    if (h.digest('hex') !== p.sha256) throw new HostdError(503, 'bad_checksum', 'The archive arrived changed (its SHA-256 is another).');
    await writeFile(p.sidecar.path, p.sidecar.body, { mode: 0o600 });
    await rename(part, p.dest);
  } catch (e) {
    await rm(part, { force: true });
    const reason = stop.signal.aborted ? stop.signal.reason : e;
    if (reason instanceof HostdError) throw reason;
    // undici's "fetch failed" says nothing by itself; its cause does (refused, reset, a certificate)
    const cause = (reason as { cause?: { code?: string; message?: string } }).cause;
    throw (reason as NodeJS.ErrnoException).code === 'ENOSPC'
      ? new HostdError(503, 'no_room', 'The disk filled up while the archive arrived.')
      : why(`The download failed: ${cause?.code ?? cause?.message ?? (reason as Error).message}`);
  } finally { clearTimeout(total); clearTimeout(stall); }
}

/** a long piece of work asked for once and then asked about: gzip and copying several GB outlast every proxy's patience */
export interface Op<T = unknown> { state: 'running' | 'done' | 'failed'; result?: T; error?: { code: string; message: string } }
export class Ops {
  private all = new Map<string, Op & { at: number }>();
  private work = new Map<string, Promise<void>>();
  constructor(private now: () => number = Date.now) {}
  get(key: string): Op | null {
    const o = this.all.get(key);
    return o ? { state: o.state, ...(o.result !== undefined ? { result: o.result } : {}), ...(o.error ? { error: o.error } : {}) } : null;
  }
  /** start it, unless it is running or done already; a failed one starts again */
  run(key: string, fn: () => Promise<unknown>): Op {
    const had = this.all.get(key);
    if (had && had.state !== 'failed') return this.get(key)!;
    const t = this.now();
    for (const [k, o] of this.all) if (o.state !== 'running' && t - o.at > 24 * 3_600_000) this.all.delete(k);
    this.all.set(key, { state: 'running', at: t });
    this.work.set(key, fn().then(
      (result) => { this.all.set(key, { state: 'done', result, at: this.now() }); },
      (e: unknown) => {
        const x = e instanceof HostdError ? { code: e.code, message: e.message } : { code: 'internal', message: e instanceof Error ? e.message.slice(0, 300) : 'Internal error.' };
        this.all.set(key, { state: 'failed', error: x, at: this.now() });
      },
    ).finally(() => { this.work.delete(key); }));
    return this.get(key)!;
  }
  /** wait for it (tests) */
  async settled(key: string): Promise<Op | null> { await this.work.get(key); return this.get(key); }
}

