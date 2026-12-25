import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes, timingSafeEqual } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { open, rename, rm, writeFile, type FileHandle } from 'node:fs/promises';
import http, { type IncomingMessage } from 'node:http';
import https from 'node:https';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { HostdError } from './errors';

/**
 * A backup's copy off this server (README, "Copies off the server"), in any store that speaks S3. The archive is encrypted
 * here, piece by piece while it is read, so the store never sees anything of it, and nothing big is in memory or written to
 * the disk twice. This host holds no key of the store: the backend signs one address per part (and one to read the copy
 * back), each good for that alone and for some hours, and sends the computer's key along. All of it lives in memory for the
 * length of the work and is never written or logged; an error names what went wrong, never an address.
 *
 * The format, `LABIBOS1`:
 *
 *   8 bytes   the format's name
 *   32 bytes  a random salt
 *   chunks    1 MiB of the archive each (the last one what is left, an empty archive one empty chunk), under AES-256-GCM,
 *             each followed by its 16-byte tag
 *
 * The key of one copy is HKDF-SHA256(the computer's key, the salt, the format's name and the computer's id), so no two
 * copies share one and nonces can simply count: a chunk's nonce is its number (11 bytes) and a last byte that is 1 on the
 * last chunk only. This is the STREAM construction, as the `age` format uses it: a chunk that was changed, moved, left out,
 * repeated or taken from another copy doesn't open, nor does a copy whose end is missing or one of another computer.
 */

export const FORMAT = 'LABIBOS1';
export const CHUNK = 1 << 20;
const TAG = 16;
const SALT = 32;
const HEAD = FORMAT.length + SALT;
const SECRET_RE = /^[A-Za-z0-9_-]{43}$/;

/** what an archive of `n` bytes is long in the store (labib/server/src/services/offsite.ts counts the same) */
export const storedSize = (n: number): number => HEAD + n + TAG * Math.max(1, Math.ceil(n / CHUNK));

const failed = (m: string) => new HostdError(503, 'offsite_failed', m);
const damaged = (m: string) => new HostdError(503, 'offsite_damaged', m);

function copyKey(secret: string, salt: Buffer, about: string): Buffer {
  if (!SECRET_RE.test(secret)) throw new HostdError(400, 'invalid', 'secret must be 32 bytes in base64url.');
  return Buffer.from(hkdfSync('sha256', Buffer.from(secret, 'base64url'), salt, `${FORMAT} ${about}`, 32));
}
function nonce(i: number, last: boolean): Buffer {
  const b = Buffer.alloc(12);
  b.writeUIntBE(i, 5, 6);
  b[11] = last ? 1 : 0;
  return b;
}

/** an open archive, as the store will have it: any range of it, the same bytes each time it is asked (a part is sent again) */
export class Sealed {
  private key: Buffer;
  private salt = randomBytes(SALT);
  private hash = createHash('sha256');
  private hashed = 0;
  readonly storedBytes: number;
  /** `file` never changes while it is open: an archive gets its name when it is whole, and is only ever deleted after that */
  constructor(private file: FileHandle, readonly sizeBytes: number, secret: string, about: string) {
    this.key = copyKey(secret, this.salt, about);
    this.storedBytes = storedSize(sizeBytes);
  }
  private async chunk(i: number): Promise<Buffer> {
    const at = i * CHUNK;
    const plain = Buffer.allocUnsafe(Math.min(CHUNK, this.sizeBytes - at));
    for (let n = 0; n < plain.length;) {
      const { bytesRead } = await this.file.read(plain, n, plain.length - n, at + n);
      if (!bytesRead) throw failed('The archive is shorter than it was.');
      n += bytesRead;
    }
    if (i === this.hashed) { this.hash.update(plain); this.hashed++; }
    const c = createCipheriv('aes-256-gcm', this.key, nonce(i, at + plain.length === this.sizeBytes));
    return Buffer.concat([c.update(plain), c.final(), c.getAuthTag()]);
  }
  async *range(from: number, to: number): AsyncGenerator<Buffer> {
    if (from < HEAD) yield Buffer.concat([Buffer.from(FORMAT), this.salt]).subarray(from, to);
    for (let i = Math.max(0, Math.floor((from - HEAD) / (CHUNK + TAG))); ; i++) {
      const at = HEAD + i * (CHUNK + TAG);
      if (at >= to) return;
      yield (await this.chunk(i)).subarray(Math.max(0, from - at), to - at);
      if (at + CHUNK + TAG >= this.storedBytes) return;
    }
  }
  /** the archive's own SHA-256, once every part was read */
  sha256(): string { return this.hash.digest('hex'); }
}

/** the archive back out of a copy; ends with an error on the first byte that isn't as it was sealed */
export async function* unseal(source: AsyncIterable<Buffer>, secret: string, about: string): AsyncGenerator<Buffer> {
  let key: Buffer | null = null;
  let have: Buffer[] = [];
  let n = 0;
  let i = 0;
  const take = (count: number): Buffer => {
    const all = have.length === 1 ? have[0]! : Buffer.concat(have);
    have = [all.subarray(count)];
    n -= count;
    return all.subarray(0, count);
  };
  const opened = (sealed: Buffer, last: boolean): Buffer => {
    if (sealed.length < TAG) throw damaged('The copy is cut off.');
    const d = createDecipheriv('aes-256-gcm', key!, nonce(i, last), { authTagLength: TAG });
    d.setAuthTag(sealed.subarray(-TAG));
    try { return Buffer.concat([d.update(sealed.subarray(0, -TAG)), d.final()]); } catch { throw damaged('The copy doesn’t open: it was changed or cut off, or the key is another computer’s.'); } finally { i++; }
  };
  for await (const b of source) {
    have.push(b);
    n += b.length;
    if (!key && n >= HEAD) {
      const head = take(HEAD);
      if (!timingSafeEqual(head.subarray(0, FORMAT.length), Buffer.from(FORMAT))) throw damaged('This isn’t a copy Labib made.');
      key = copyKey(secret, head.subarray(FORMAT.length), about);
    }
    // more than one chunk is here, so this one isn't the last
    while (key && n > CHUNK + TAG) yield opened(take(CHUNK + TAG), false);
  }
  if (!key) throw damaged('The copy is cut off.');
  yield opened(take(n), true);
}

/* ------------------------------------------------------------------ the store */

/** an address the backend signed: https (plain http only on this machine: the tests) */
export function storeUrl(s: string): URL {
  let u: URL;
  try { u = new URL(s); } catch { throw new HostdError(400, 'invalid', 'A store address is not an address.'); }
  const local = u.hostname === '127.0.0.1' || u.hostname === 'localhost';
  if ((u.protocol !== 'https:' && !(u.protocol === 'http:' && local)) || u.username || u.password || u.hash) throw new HostdError(400, 'invalid', 'A store address must be https.');
  return u;
}

export interface Pace { /** bytes a second (0: as fast as it goes) */ rate: number; stallMs?: number; /** the wait before the second try, 4 times longer at each one after */ retryMs?: number; signal: AbortSignal }

/** what a try that failed says about the next one */
class Refused extends Error { constructor(readonly status: number) { super(`The store answered ${status}.`); } }
const again = (e: unknown): boolean => !(e instanceof HostdError) && !(e instanceof Refused && e.status < 500 && e.status !== 408 && e.status !== 429);
const TRIES = 5;

/** why, in a word: an error's own text can hold the address */
function reason(e: unknown, signal: AbortSignal): HostdError {
  if (signal.aborted && signal.reason instanceof HostdError) return signal.reason;
  if (e instanceof HostdError) return e;
  if (e instanceof Refused) return new HostdError(503, 'offsite_refused', e.message);
  const x = e as NodeJS.ErrnoException;
  if (x.code === 'ENOSPC') return new HostdError(503, 'no_room', 'The disk filled up while the copy arrived.');
  return failed(`The store couldn’t be reached or stopped answering (${/^[A-Z][A-Z0-9_]{1,40}$/.test(x.code ?? '') ? x.code : 'no answer'}).`);
}

const pause = (ms: number, signal: AbortSignal) => new Promise<void>((ok) => {
  const done = () => { clearTimeout(t); signal.removeEventListener('abort', done); ok(); };
  const t = setTimeout(done, ms);
  signal.addEventListener('abort', done);
  if (signal.aborted) done();
});

/** no faster than `rate`: the computers here use the same disk and the same line */
async function* paced(source: AsyncIterable<Buffer>, p: Pace): AsyncGenerator<Buffer> {
  let free = Date.now();
  for await (const b of source) {
    if (p.rate > 0) {
      if (free - Date.now() > 5) await pause(free - Date.now(), p.signal);
      free = Math.max(free, Date.now() - 1000) + (b.length / p.rate) * 1000;
    }
    yield b;
  }
}

function ask(u: URL, method: 'PUT' | 'GET', headers: Record<string, string | number>, p: Pace) {
  // Node's own client, not fetch: it sends a stream with its length, which a store wants (no chunked encoding), and follows no redirect
  const req = (u.protocol === 'https:' ? https : http).request(u, { method, headers, signal: p.signal, agent: false, timeout: p.stallMs ?? 90_000 });
  req.on('timeout', () => req.destroy(Object.assign(new Error('stalled'), { code: 'ESTALLED' })));
  return req;
}

async function putPart(u: URL, length: number, body: AsyncIterable<Buffer>, p: Pace): Promise<string> {
  const req = ask(u, 'PUT', { 'content-length': length }, p);
  const answer = new Promise<IncomingMessage>((ok, no) => { req.once('response', ok); req.on('error', no); });
  let given = 0;
  const counted = async function* () { for await (const b of body) { given += b.length; yield b; } };
  // it may end with an error of its own once the store has answered: the answer is what counts
  const sent = pipeline(Readable.from(counted(), { objectMode: false }), req).catch(() => undefined);
  try {
    const res = await answer;
    res.on('error', () => undefined);
    res.resume();
    const status = res.statusCode ?? 0;
    if (status !== 200) throw new Refused(status);
    const tag = res.headers.etag;
    if (given !== length || !tag || tag.length > 200) throw new Error('no etag');
    return tag;
  } finally { req.destroy(); await sent; }
}

export interface Send extends Pace { path: string; about: string; secret: string; partBytes: number; urls: string[] }
export interface Sent { etags: string[]; storedBytes: number; sizeBytes: number; sha256: string }

/** encrypt an archive and send it part by part; each part is tried a few times (the backend puts the parts together) */
export async function send(s: Send): Promise<Sent> {
  const urls = s.urls.map(storeUrl);
  const file = await open(s.path, 'r');
  try {
    const sealed = new Sealed(file, (await file.stat()).size, s.secret, s.about);
    if (urls.length !== Math.ceil(sealed.storedBytes / s.partBytes)) throw new HostdError(400, 'invalid', 'The number of parts doesn’t fit the archive.');
    const etags: string[] = [];
    for (const [i, u] of urls.entries()) {
      const from = i * s.partBytes;
      const to = Math.min(sealed.storedBytes, from + s.partBytes);
      etags.push(await tries(s, () => putPart(u, to - from, paced(sealed.range(from, to), s), s)));
    }
    return { etags, storedBytes: sealed.storedBytes, sizeBytes: sealed.sizeBytes, sha256: sealed.sha256() };
  } finally { await file.close(); }
}

async function tries<T>(p: Pace, f: () => Promise<T>): Promise<T> {
  for (let n = 1, wait = p.retryMs ?? 2000; ; n++, wait *= 4) {
    try {
      if (p.signal.aborted) throw p.signal.reason;
      return await f();
    } catch (e) {
      if (p.signal.aborted || n >= TRIES || !again(e)) throw reason(e, p.signal);
      await pause(wait, p.signal);
    }
  }
}

/** the copy's bytes as the store has them; a connection that broke is taken up again where it stopped */
async function* stored(u: URL, size: number, p: Pace): AsyncGenerator<Buffer> {
  let at = 0;
  let bad = 0;
  let wait = p.retryMs ?? 2000;
  while (at < size) {
    const began = at;
    const req = ask(u, 'GET', { range: `bytes=${at}-${size - 1}`, 'accept-encoding': 'identity' }, p);
    try {
      const res = await new Promise<IncomingMessage>((ok, no) => { req.once('response', ok); req.on('error', no); req.end(); });
      const status = res.statusCode ?? 0;
      if (status === 206) {
        const [, from, total] = /^bytes (\d+)-\d+\/(\d+|\*)$/.exec(res.headers['content-range'] ?? '') ?? [];
        if (Number(from) !== at) throw damaged('The store sent another part of the copy than the one asked for.');
        if (total !== '*' && Number(total) !== size) throw damaged('The copy in the store has another size than the one sent.');
      }
      else if (status !== 200) throw new Refused(status);
      else if (at > 0) throw failed('The store can’t send a copy from the middle.');
      if (res.headers['content-length'] !== undefined && Number(res.headers['content-length']) !== size - at) throw damaged('The copy in the store has another size than the one sent.');
      for await (const b of res as AsyncIterable<Buffer>) {
        at += b.length;
        if (at > size) throw damaged('The copy in the store is longer than the one sent.');
        yield b;
      }
      if (at < size) throw new Error('cut off');
    } catch (e) {
      if (at - began > 64 * CHUNK) { bad = 0; wait = p.retryMs ?? 2000; }
      if (p.signal.aborted || ++bad >= TRIES || !again(e)) throw reason(e, p.signal);
      await pause(wait, p.signal);
      wait *= 4;
    } finally { req.destroy(); }
  }
}

export interface Read extends Pace { url: string; about: string; secret: string; storedBytes: number; sizeBytes: number; sha256: string }

async function* checked(r: Read): AsyncGenerator<Buffer> {
  const h = createHash('sha256');
  let n = 0;
  for await (const b of unseal(paced(stored(storeUrl(r.url), r.storedBytes, r), r), r.secret, r.about)) {
    h.update(b);
    n += b.length;
    yield b;
  }
  if (n !== r.sizeBytes || h.digest('hex') !== r.sha256) throw damaged('The copy isn’t the archive that was sent (its size or SHA-256 is another).');
}

/** read a copy back from the store and compare it with what was sent; nothing is kept */
export async function check(r: Read): Promise<void> {
  try { for await (const b of checked(r)) void b; } catch (e) { throw reason(e, r.signal); }
}

/** bring a copy back as the archive it was made from; only a whole and right one gets its name */
export async function fetchCopy(r: Read & { dest: string; sidecar: { path: string; body: string } }): Promise<void> {
  const part = `${r.dest}.part`;
  try {
    await pipeline(checked(r), createWriteStream(part, { mode: 0o600 }));
    await writeFile(r.sidecar.path, r.sidecar.body, { mode: 0o600 });
    await rename(part, r.dest);
  } catch (e) { await rm(part, { force: true }); throw reason(e, r.signal); }
}
