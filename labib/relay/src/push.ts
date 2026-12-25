/**
 * `/push`: a computer asks for its phones to be notified while their app is closed (the contract is @appubot/protocol
 * push.ts; the computer's side is apps/desktop/src/main/core/services/push.ts; Firebase's is fcm.ts).
 *
 *   GET  /push   { nonce }
 *   POST /push   { messages: [...] } with x-push-key, x-push-nonce, x-push-sig and x-connect-ticket
 *                200 { results: [{ status, retryAfter? }, ...], nonce }   one per message, in order
 *                else { error, nonce?, retryAfter? }
 *
 * Who may send, all of it needed:
 *  - the computer's own key: its signature over the nonce and the body (each nonce opens one request, for 5 minutes);
 *  - the relay pass the backend signed for that key's room (the one /host wants), whatever RELAY_TICKETS says: only a
 *    signed-in Labib account has one;
 *  - the phone's Firebase token: only a computer the phone paired with was ever told it, over the encrypted channel.
 * Then the limits, per address, computer, account and phone. A nonce is checked by its own seal (nothing is kept for
 * one that was only handed out), so asking for a million of them costs the relay no memory.
 *
 * What the relay holds of a message it holds until Firebase has answered. The log gets a room's first six letters and
 * status words: never a token, a title or a text.
 */
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import {
  CONNECT_TICKET_HEADER, PUSH_HEADER, PUSH_KINDS, PUSH_LIMITS, fromBase64Url, pushSignedBytes, readConnectTicket, roomIdForPublicKey, toBase64Url, verifyConnectTicket,
  type PushData, type PushKind, type PushMessage, type PushRefusal, type PushResult,
} from '@appubot/protocol';
import type { RelayLimits } from './config';
import type { SendResult } from './fcm';
import { WindowCounter } from './limits';

/** what sends (fcm.ts `FcmSender`) */
export interface PushSender {
  /** Google takes the relay's key */
  readonly ready: boolean;
  /** seconds until Google is asked again after refusing it; 0: a message may go */
  readonly offFor: number;
  send(m: PushMessage): Promise<SendResult>;
}

export interface PushAnswer { status: number; body: Record<string, unknown>; headers?: Record<string, string> }

export interface PushGateOptions {
  /** null: the relay has no Firebase key */
  sender: PushSender | null;
  /** checks relay passes; null: nobody can show one, so nobody may push */
  ticketPublicKey: Uint8Array | null;
  limits: RelayLimits;
  verify: (publicKey: Uint8Array, message: Uint8Array, signature: Uint8Array) => boolean;
  now?: () => number;
  log?: (line: string) => void;
}

export interface PushStats { requests: number; sent: number; drop: number; retry: number; limited: number; failed: number }

const NONCE_MS = 5 * 60_000;
/** when it was made (6), random (16), the relay's seal over both (16) */
const NONCE_BYTES = 38;
const BODY_TIMEOUT_MS = 10_000;
/** a computer without a pass (signed out, its pass run out) asks again after this */
const BLOCKED_SECONDS = 10 * 60;
/** without a Firebase key a computer asks again after this, and up to a tenth more so they don't come at once */
const UNAVAILABLE_SECONDS = 60 * 60;

/** the caller went away, or took too long over its request */
class Gone extends Error {}

export class PushGate {
  /** what seals the nonces: made at start, so a restart ends the ones handed out before (the computer is given a new one) */
  private seal = randomBytes(32);
  /** the nonces that opened a request, until they would have run out anyway; oldest first */
  private used = new Map<string, number>();
  private perIp: WindowCounter;
  private wrong: WindowCounter;
  private perComputer: WindowCounter;
  private perAccount: WindowCounter;
  private perPhone: WindowCounter;
  private perPhoneHour: WindowCounter;
  private now: () => number;
  /** requests being answered (a drain waits for them) */
  busy = 0;
  readonly stats: PushStats = { requests: 0, sent: 0, drop: 0, retry: 0, limited: 0, failed: 0 };

  constructor(private o: PushGateOptions) {
    this.now = o.now ?? Date.now;
    const L = o.limits;
    this.perIp = new WindowCounter(L.pushCallsPerIpPerMin, 60_000, this.now);
    this.wrong = new WindowCounter(L.authFailsPerMin, 60_000, this.now);
    this.perComputer = new WindowCounter(L.pushCallsPerComputerPerMin, 60_000, this.now);
    this.perAccount = new WindowCounter(L.pushesPerAccountPerMin, 60_000, this.now);
    this.perPhone = new WindowCounter(L.pushesPerPhonePerMin, 60_000, this.now);
    this.perPhoneHour = new WindowCounter(L.pushesPerPhonePerHour, 3600_000, this.now);
  }

  /** Whether notifications can go out: there is a key, Google takes it, and passes can be checked. */
  get on(): boolean { return !!this.o.sender?.ready && !!this.o.ticketPublicKey; }

  async handle(req: IncomingMessage, ip: string): Promise<PushAnswer> {
    this.busy += 1;
    try {
      return req.method === 'POST' ? await this.post(req, ip) : this.get(ip);
    } catch (e) {
      // a fault of ours is said without its text, which could quote the request
      if (!(e instanceof Gone)) this.o.log?.(`push: a request failed inside the relay (${e instanceof Error ? e.name : 'error'})`);
      return this.refuse(400, 'bad_request');
    } finally {
      this.busy -= 1;
    }
  }

  private refuse(status: number, error: PushRefusal['error'], retryAfter?: number, nonce = false): PushAnswer {
    return {
      status,
      body: { error, ...(nonce ? { nonce: this.mint() } : {}), ...(retryAfter ? { retryAfter } : {}) },
      ...(retryAfter ? { headers: { 'retry-after': String(retryAfter) } } : {}),
    };
  }

  /** what stops everybody: too many calls from this address, or no way to send */
  private closed(ip: string): PushAnswer | null {
    const gate = this.perIp.hit(ip);
    if (!gate.ok) return this.refuse(429, 'rate_limited', gate.retryAfter);
    if (!this.o.sender || !this.o.ticketPublicKey) return this.refuse(503, 'push_unavailable', UNAVAILABLE_SECONDS + Math.floor(Math.random() * UNAVAILABLE_SECONDS / 10));
    if (this.o.sender.offFor > 0) return this.refuse(503, 'push_unavailable', this.o.sender.offFor + Math.floor(Math.random() * 60));
    return null;
  }

  private get(ip: string): PushAnswer {
    return this.closed(ip) ?? { status: 200, body: { nonce: this.mint() } };
  }

  private async post(req: IncomingMessage, ip: string): Promise<PushAnswer> {
    const no = this.closed(ip);
    if (no) return no;
    const body = await readBody(req, PUSH_LIMITS.bodyBytes);
    if (!body) return { ...this.refuse(413, 'too_big'), headers: { connection: 'close' } };

    // the proof: a nonce of ours, not used yet, signed with the body by the room's key
    const key = field(req, PUSH_HEADER.key, 32);
    const nonce = field(req, PUSH_HEADER.nonce, NONCE_BYTES);
    const sig = field(req, PUSH_HEADER.sig, 64);
    if (!key || !nonce || !sig || !this.fresh(nonce)) return this.refuse(401, 'auth', undefined, true);
    if (!this.o.verify(key, pushSignedBytes(nonce, body), sig)) {
      const gate = this.wrong.hit(ip);
      return gate.ok ? this.refuse(401, 'auth', undefined, true) : this.refuse(429, 'rate_limited', gate.retryAfter);
    }
    this.spend(nonce);

    // the pass: the backend signed this room for an account; anyone can make a key, not this
    const room = roomIdForPublicKey(key);
    const ticket = String(req.headers[CONNECT_TICKET_HEADER] ?? '');
    const account = ticket && verifyConnectTicket(ticket, this.o.ticketPublicKey!, room, this.now()) ? readConnectTicket(ticket)?.account : undefined;
    if (!account) return this.refuse(403, 'blocked', BLOCKED_SECONDS, true);

    const mine = this.perComputer.hit(room);
    if (!mine.ok) return this.refuse(429, 'rate_limited', mine.retryAfter, true);
    const messages = parse(body);
    if (!messages) return this.refuse(400, 'bad_request', undefined, true);
    for (let i = 0; i < messages.length; i += 1) {
      const gate = this.perAccount.hit(account);
      if (!gate.ok) return this.refuse(429, 'rate_limited', gate.retryAfter, true);
    }

    this.stats.requests += 1;
    const results = await Promise.all(messages.map((m) => this.one(m)));
    const off = results.find((r) => r.status === 'off');
    if (off && results.every((r) => r.status === 'off')) return this.refuse(503, 'push_unavailable', off.retryAfter, true);
    const out = results.map((r): PushResult => (r.status === 'off' ? { status: 'failed' } : r));
    for (const r of out) this.stats[r.status] += 1;
    const bad = out.filter((r) => r.status === 'limited' || r.status === 'failed');
    if (bad.length) this.o.log?.(`push ${room.slice(0, 6)}: ${bad.length} of ${out.length} not sent (${[...new Set(bad.map((r) => r.status))].join(', ')})`);
    return { status: 200, body: { results: out, nonce: this.mint() } };
  }

  private async one(m: PushMessage | null): Promise<SendResult> {
    // iPhones wait for Labib's Apple account (labib/relay/README.md): their messages take another form (`apns`)
    if (!m || m.platform !== 'android') return { status: 'failed' };
    // the phone, whoever asks: by its token's hash, the token itself isn't kept
    const phone = createHash('sha256').update(m.token).digest('base64url');
    if (!this.perPhone.hit(phone).ok || !this.perPhoneHour.hit(phone).ok) return { status: 'limited' };
    return this.o.sender!.send(m);
  }

  /* ----------------------------------------------------------- nonces */

  private sealOf(head: Uint8Array): Buffer { return createHmac('sha256', this.seal).update(head).digest().subarray(0, 16); }

  private mint(): string {
    const head = Buffer.alloc(22);
    head.writeUIntBE(this.now(), 0, 6);
    randomBytes(16).copy(head, 6);
    return toBase64Url(new Uint8Array(Buffer.concat([head, this.sealOf(head)])));
  }

  /** made here, not too long ago, and not used */
  private fresh(nonce: Uint8Array): boolean {
    const b = Buffer.from(nonce);
    if (!timingSafeEqual(b.subarray(22), this.sealOf(b.subarray(0, 22)))) return false;
    // by its bytes: base64 has several spellings of the same ones
    return this.now() - b.readUIntBE(0, 6) < NONCE_MS && !this.used.has(b.toString('hex'));
  }

  private spend(nonce: Uint8Array): void {
    const now = this.now();
    for (const [k, until] of this.used) { if (until > now) break; this.used.delete(k); }
    this.used.set(Buffer.from(nonce).toString('hex'), now + NONCE_MS);
  }
}

/** a header holding `bytes` bytes in base64url */
function field(req: IncomingMessage, name: string, bytes: number): Uint8Array | null {
  const v = req.headers[name];
  if (typeof v !== 'string' || v.length > Math.ceil(bytes * 4 / 3)) return null;
  const b = fromBase64Url(v);
  return b?.length === bytes ? b : null;
}

/** The body, or null when it is bigger than `max`. Rejects when the caller goes away or takes too long over it. */
function readBody(req: IncomingMessage, max: number): Promise<Uint8Array | null> {
  if (Number(req.headers['content-length'] ?? 0) > max) return Promise.resolve(null);
  return new Promise((resolve, reject) => {
    const parts: Buffer[] = [];
    let size = 0;
    const done = (f: () => void) => { clearTimeout(timer); req.off('data', onData); f(); };
    const timer = setTimeout(() => done(() => { reject(new Gone()); req.destroy(); }), BODY_TIMEOUT_MS);
    const onData = (d: Buffer) => {
      size += d.length;
      if (size > max) { done(() => { req.pause(); resolve(null); }); return; }
      parts.push(d);
    };
    req.on('data', onData);
    req.once('end', () => done(() => resolve(new Uint8Array(Buffer.concat(parts)))));
    req.once('error', () => done(() => reject(new Gone())));
    req.once('close', () => done(() => reject(new Gone())));
  });
}

/* ------------------------------------------------------------ messages */

/** The request's messages, null for each one that isn't one; null when the request itself makes no sense. */
function parse(body: Uint8Array): Array<PushMessage | null> | null {
  let j: unknown;
  try { j = JSON.parse(Buffer.from(body).toString('utf8')); } catch { return null; }
  const list = (j as { messages?: unknown } | null)?.messages;
  if (!Array.isArray(list) || list.length < 1 || list.length > PUSH_LIMITS.messages) return null;
  return list.map(readMessage);
}

/** One message with only what the contract names in it, its texts cut to size. */
function readMessage(v: unknown): PushMessage | null {
  if (!v || typeof v !== 'object') return null;
  const m = v as Record<string, unknown>;
  const d = (m.data && typeof m.data === 'object' ? m.data : {}) as Record<string, unknown>;
  const token = word(m.token, PUSH_LIMITS.token);
  const body = text(m.body, PUSH_LIMITS.text);
  const [nid, deviceId, threadId, botId, collapse] = [d.nid, d.deviceId, d.threadId, d.botId, m.collapse].map((x) => word(x, PUSH_LIMITS.id));
  if (!token || !body || !nid || !deviceId || (m.platform !== 'ios' && m.platform !== 'android') || !PUSH_KINDS.includes(d.kind as PushKind)) return null;
  const title = text(m.title, PUSH_LIMITS.title);
  const data: PushData = { nid, kind: d.kind as PushKind, deviceId, ...(threadId ? { threadId } : {}), ...(botId ? { botId } : {}) };
  return { token, platform: m.platform, ...(title ? { title } : {}), body, ...(collapse ? { collapse } : {}), data };
}

/** an id or a token: printable ASCII without spaces, at most `max` long */
const word = (v: unknown, max: number): string | null => (typeof v === 'string' && v.length <= max && /^[\x21-\x7e]+$/.test(v) ? v : null);

/** plain text of at most `max` characters, never ending in half of one */
function text(v: unknown, max: number): string | null {
  if (typeof v !== 'string') return null;
  const cut = v.replace(/[\u0000-\u001f\u007f]+/g, ' ').slice(0, max).replace(/[\ud800-\udbff]$/, '');
  return Buffer.from(cut, 'utf8').toString('utf8').trim() || null;
}
