import { randomBytes } from 'node:crypto';
import { WebSocket, type ClientOptions, type RawData } from 'ws';
import {
  RelayFrame, connectTicketPublicKey, createIdentity, decodeRelayFrame, encodeRelayFrame, makeConnectTicket, roomIdForPublicKey, signChallenge, type Identity,
} from '@appubot/protocol';
import { defaultLimits, defaultTimers, type RelayConfig, type RelayLimits, type RelayTimers } from '../src/config';
import { Relay, type RelayDeps } from '../src/relay';

/** the backend's ticket secret, as the tests play the backend */
export const TICKET_SECRET = Uint8Array.from(randomBytes(32));
export const TICKET_PUBLIC = connectTicketPublicKey(TICKET_SECRET);
export const OTHER_SECRET = Uint8Array.from(randomBytes(32));

export const toU8 = (d: RawData): Uint8Array => new Uint8Array(Buffer.isBuffer(d) ? d : Array.isArray(d) ? Buffer.concat(d) : Buffer.from(d));

export interface ConfigOverrides {
  tickets?: RelayConfig['tickets'];
  trustProxy?: number;
  limits?: Partial<RelayLimits>;
  timers?: Partial<RelayTimers>;
  statsToken?: string | null;
}

export function makeConfig(o: ConfigOverrides = {}): RelayConfig {
  return {
    port: 0,
    host: '127.0.0.1',
    tickets: o.tickets ?? 'require',
    ticketPublicKey: TICKET_PUBLIC,
    trustProxy: o.trustProxy ?? 1,
    backend: { url: null, token: null, cooldownMs: 30_000, unknownMs: 600_000, timeoutMs: 5000, concurrency: 8 },
    push: { account: null, problem: null },
    statsToken: o.statsToken ?? null,
    limits: { ...defaultLimits(), ...o.limits },
    timers: { ...defaultTimers(), drainMs: 2000, ...o.timers },
  };
}

export interface Started { relay: Relay; url: string; httpUrl: string }

const running: Relay[] = [];

export async function startRelay(o: ConfigOverrides = {}, deps: RelayDeps = {}): Promise<Started> {
  const relay = new Relay(makeConfig(o), deps);
  running.push(relay);
  const port = await relay.listen(0, '127.0.0.1');
  return { relay, url: `ws://127.0.0.1:${port}`, httpUrl: `http://127.0.0.1:${port}` };
}

export async function stopRelays(): Promise<void> {
  for (const r of running.splice(0)) await r.close();
}

export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export async function until(test: () => boolean, ms = 4000, what = 'the condition'): Promise<void> {
  const end = Date.now() + ms;
  while (!test()) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await sleep(5);
  }
}

/** a pass the backend would sign for `identity`'s room */
export function ticketFor(identity: Identity, o: { secret?: Uint8Array; expiresAt?: number; room?: string; account?: string } = {}): string {
  return makeConnectTicket(o.secret ?? TICKET_SECRET, {
    room: o.room ?? roomIdForPublicKey(identity.edPublic),
    account: o.account ?? 'acc_test',
    expiresAt: o.expiresAt ?? Date.now() + 3600_000,
  });
}

/** a socket whose messages are kept, so a test reads them in order */
export class Wire {
  ws: WebSocket;
  texts: Record<string, unknown>[] = [];
  binaries: Uint8Array[] = [];
  closed: { code: number; reason: string } | null = null;
  private waiters: (() => void)[] = [];

  constructor(url: string, opts?: ClientOptions) {
    this.ws = new WebSocket(url, opts);
    this.ws.on('message', (data, isBinary) => {
      if (isBinary) this.binaries.push(toU8(data));
      else this.texts.push(JSON.parse(data.toString()) as Record<string, unknown>);
      this.wake();
    });
    this.ws.on('close', (code, reason) => { this.closed = { code, reason: reason.toString() }; this.wake(); });
    this.ws.on('error', () => this.wake());
  }

  private wake(): void { for (const w of this.waiters.splice(0)) w(); }

  async opened(): Promise<void> {
    if (this.ws.readyState === WebSocket.OPEN) return;
    await new Promise<void>((resolve, reject) => { this.ws.once('open', () => resolve()); this.ws.once('error', reject); this.ws.once('close', () => reject(new Error('closed before open'))); });
  }

  /** wait for `test` to hold (checked whenever something arrives) */
  async when(test: () => boolean, ms = 4000, what = 'a message'): Promise<void> {
    const end = Date.now() + ms;
    while (!test()) {
      const left = end - Date.now();
      if (left <= 0) throw new Error(`timed out waiting for ${what}; texts ${JSON.stringify(this.texts)}, ${this.binaries.length} binary, closed ${JSON.stringify(this.closed)}`);
      await new Promise<void>((r) => { this.waiters.push(r); setTimeout(r, Math.min(left, 50)); });
    }
  }

  async nextText(ms = 4000): Promise<Record<string, unknown>> {
    await this.when(() => this.texts.length > 0, ms, 'a text message');
    return this.texts.shift()!;
  }

  async nextBinary(ms = 4000): Promise<Uint8Array> {
    await this.when(() => this.binaries.length > 0, ms, 'a binary message');
    return this.binaries.shift()!;
  }

  async untilClosed(ms = 4000): Promise<{ code: number; reason: string }> {
    await this.when(() => this.closed !== null, ms, 'the close');
    return this.closed!;
  }

  send(data: string | Uint8Array): void { this.ws.send(data); }
  close(): void { try { this.ws.close(); } catch { /* gone */ } }
}

/** a computer talking to the relay: the challenge, the proof, then frames */
export class RawHost extends Wire {
  readonly room: string;
  constructor(url: string, readonly identity: Identity = createIdentity(), headers: Record<string, string> = {}, options: ClientOptions = {}) {
    super(`${url}/host`, { ...options, headers: { 'x-connect-pubkey': Buffer.from(identity.edPublic).toString('base64'), ...headers } });
    this.room = roomIdForPublicKey(identity.edPublic);
  }

  /** answer the challenge (the pass is the right one unless said otherwise) and wait for the relay's word */
  async claim(o: { ticket?: string | null; sig?: Uint8Array } = {}): Promise<Record<string, unknown>> {
    const ch = await this.nextText();
    if (ch.t !== 'challenge') return ch;
    const sig = o.sig ?? signChallenge(this.identity.edSecret, new Uint8Array(Buffer.from(String(ch.nonce), 'base64')));
    const ticket = o.ticket === undefined ? ticketFor(this.identity) : o.ticket;
    this.send(JSON.stringify({ t: 'auth', sig: Buffer.from(sig).toString('base64'), ...(ticket ? { ticket } : {}) }));
    return this.nextText();
  }

  /** a host that is in its room */
  static async ready(url: string, identity?: Identity, headers?: Record<string, string>, options?: ClientOptions): Promise<RawHost> {
    const h = new RawHost(url, identity, headers, options);
    const r = await h.claim();
    if (r.t !== 'ready') throw new Error(`not ready: ${JSON.stringify(r)}`);
    return h;
  }

  /** the next relay frame (OPEN, DATA, CLOSE, PING) */
  async nextFrame(ms = 4000): Promise<{ type: number; streamId: number; payload: Uint8Array }> {
    const f = decodeRelayFrame(await this.nextBinary(ms));
    if (!f) throw new Error('not a relay frame');
    return f;
  }

  sendFrame(type: 1 | 2 | 3 | 4, streamId: number, payload?: Uint8Array): void {
    this.send(encodeRelayFrame(type, streamId, payload));
  }
}

/** a phone's socket in a room (no end-to-end channel: the bytes are whatever the test sends) */
export class RawPhone extends Wire {
  constructor(url: string, room: string, headers: Record<string, string> = {}) {
    super(`${url}/join/${room}`, { headers });
  }

  /** joined: `ready` came */
  static async join(url: string, room: string, headers?: Record<string, string>): Promise<RawPhone> {
    const p = new RawPhone(url, room, headers);
    const r = await p.nextText();
    if (r.t !== 'ready') throw new Error(`not ready: ${JSON.stringify(r)}`);
    return p;
  }
}

export { RelayFrame };
