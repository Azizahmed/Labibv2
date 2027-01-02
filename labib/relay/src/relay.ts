/**
 * Labib Connect's relay (docs/PLAN.md, 5.4; the wire protocol is the one the open clients speak, written down in
 * docs/contracts/backend-api.md, section 6, and played by the desktop's test relay, `testing/fakeRelay.ts`).
 *
 * Two kinds of socket meet in a room:
 *
 *  - the computer ("host"): `WS /host` with `x-connect-pubkey` (base64, its 32-byte Ed25519 public key). The relay sends
 *    `{t:'challenge',nonce}`; the computer answers `{t:'auth',sig,ticket}`: its signature over the challenge (it owns the key,
 *    and the room is the key's fingerprint) and the relay pass the backend signed for that room (the relay checks it with the
 *    backend's public key and never calls the backend for it). `{t:'ready',room}` follows, or `{t:'error',reason}` and a close.
 *  - a phone: `WS /join/<room>`. `{t:'ready'}` when the computer is there, or `{t:'no_host'}` and a close when it isn't (and
 *    then the backend is asked to wake that room's computer, `wake.ts`).
 *
 * Every phone is multiplexed over its computer's one socket in binary frames `[type u8][stream u32 BE][payload]`: OPEN (a
 * phone arrived: its address as text), DATA (its binary messages, and the computer's answers to it), CLOSE, PING (echoed:
 * how the computer knows the relay is there). The relay reads those five header bytes and nothing else: the payload is a
 * sealed end-to-end message (`@appubot/protocol` connect.ts) it has no key for, and is copied as it came.
 *
 * Close codes the clients understand: 1012 restart (reason `restart <seconds>` spreads the computers' return), 4004 full,
 * 4008 too many computers from one address, 4009 replaced (another socket proved the same key), 4011 ticket required, 4029
 * rate limited; a phone is closed with reason `host_gone` when the computer leaves and 1013 when it falls too far behind.
 *
 * Beside the rooms: `/push`, where a computer asks for its phones to be notified (push.ts, fcm.ts). That is the one thing
 * the relay can read, since Firebase shows it; it isn't part of the sealed channel.
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { createPublicKey, randomBytes, timingSafeEqual, verify as edVerify } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import type { Duplex } from 'node:stream';
import { WebSocket, WebSocketServer, type RawData } from 'ws';
import { ROOM_ID_RE, RELAY_HEADER, RelayFrame, challengeMessage, decodeRelayFrame, encodeRelayFrame, roomIdForPublicKey, verifyConnectTicket } from '@appubot/protocol';
import type { RelayConfig } from './config';
import { Bucket, Tally, WindowCounter } from './limits';
import { PushGate, type PushSender, type PushStats } from './push';
import type { Waker } from './wake';

export interface RelayDeps {
  /** asked to wake a room's computer when a phone joins an empty room (none: the join is only answered `no_host`) */
  waker?: Waker | null;
  /** sends phone notifications (none: `/push` answers that they are off) */
  push?: PushSender | null;
  log?: (line: string) => void;
  now?: () => number;
}

interface Host {
  ws: WebSocket;
  room: string;
  ip: string;
  phones: Map<number, Phone>;
  nextStream: number;
  bucket: Bucket;
  gone: boolean;
}

interface Phone {
  ws: WebSocket;
  id: number;
  host: Host;
  ip: string;
  bucket: Bucket;
  gone: boolean;
  /** bytes sent to it since the last ping */
  unpinged: number;
}

/**
 * a phone is pinged after every this much sent to it, besides the beat: the beat's own ping waits behind a long message
 * (a big account's first one takes minutes on a slow link), and the phone looked silent while it was still downloading
 */
const PING_EVERY_BYTES = 64 * 1024;

export interface RelayStats {
  hosts: number;
  phones: number;
  draining: boolean;
  /** since start */
  hostsClaimed: number;
  joins: number;
  noHost: number;
  wakes: number;
  framesForwarded: number;
  bytesForwarded: number;
  refused: Record<string, number>;
  /** sockets ended for staying silent through every beat they were allowed */
  silentEnds: number;
  /** phone notifications since start, by what came of them */
  push: PushStats & { on: boolean };
}

const SPKI_ED25519 = Buffer.from('302a300506032b6570032100', 'hex');
/** the biggest `auth` message (a signature and a pass of at most 512 characters, as JSON) */
const AUTH_MAX = 4096;

function verifyEd25519(publicKey: Uint8Array, message: Uint8Array, signature: Uint8Array): boolean {
  try {
    return edVerify(null, message, createPublicKey({ key: Buffer.concat([SPKI_ED25519, publicKey]), format: 'der', type: 'spki' }), signature);
  } catch {
    return false;
  }
}

const toU8 = (d: RawData): Uint8Array => (Buffer.isBuffer(d) ? d : Array.isArray(d) ? Buffer.concat(d) : new Uint8Array(d));

function isOpen(ws: WebSocket): boolean { return ws.readyState === WebSocket.OPEN; }

export class Relay {
  readonly server: Server;
  private wss: WebSocketServer;
  private rooms = new Map<string, Host>();
  private phoneCount = 0;
  private hostIps = new Tally();
  private phoneIps = new Tally();
  private hostDials: WindowCounter;
  private joins: WindowCounter;
  private authFails: WindowCounter;
  private push: PushGate;
  /** per socket: the beats in a row it has been silent for (any message, pong or byte read starts it at 0 again) */
  private silent = new WeakMap<WebSocket, number>();
  /** per socket: bytes read at the last beat (a frame still arriving is a socket that is there) */
  private readAt = new WeakMap<WebSocket, number>();
  private beat: ReturnType<typeof setInterval> | null = null;
  private draining = false;
  private drained: Promise<void> | null = null;
  private log: (line: string) => void;
  private now: () => number;
  private counters = { hostsClaimed: 0, joins: 0, noHost: 0, wakes: 0, framesForwarded: 0, bytesForwarded: 0 };
  private refused: Record<string, number> = {};
  /** sockets ended for staying silent through `missedBeats` beats, since start */
  private silentEnds = 0;

  constructor(readonly config: RelayConfig, private deps: RelayDeps = {}) {
    this.log = deps.log ?? (() => undefined);
    this.now = deps.now ?? Date.now;
    const L = config.limits;
    this.hostDials = new WindowCounter(L.hostDialsPerMin, 60_000, this.now);
    this.joins = new WindowCounter(L.joinsPerMin, 60_000, this.now);
    this.authFails = new WindowCounter(L.authFailsPerMin, 60_000, this.now);
    this.push = new PushGate({ sender: deps.push ?? null, ticketPublicKey: config.ticketPublicKey, limits: L, verify: verifyEd25519, now: this.now, log: this.log });
    this.wss = new WebSocketServer({ noServer: true, maxPayload: L.frameBytes + RELAY_HEADER, perMessageDeflate: false });
    this.server = createServer((req, res) => this.http(req, res));
    this.server.on('upgrade', (req, socket, head) => this.upgrade(req, socket, head));
    this.server.on('clientError', (_e, socket) => { if (socket.writable) socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n'); else socket.destroy(); });
  }

  /* ----------------------------------------------------------- process */

  /** Start listening; resolves with the port (0 asks for a free one). */
  listen(port = this.config.port, host = this.config.host): Promise<number> {
    return new Promise((resolve, reject) => {
      this.server.once('error', reject);
      this.server.listen(port, host, () => {
        this.server.off('error', reject);
        this.startBeat();
        resolve((this.server.address() as AddressInfo).port);
      });
    });
  }

  get port(): number { return (this.server.address() as AddressInfo | null)?.port ?? 0; }

  stats(): RelayStats {
    return { hosts: this.rooms.size, phones: this.phoneCount, draining: this.draining, ...this.counters, refused: { ...this.refused }, silentEnds: this.silentEnds, push: { on: this.push.on, ...this.push.stats } };
  }

  /** Whether a computer is in `room` right now. */
  hasHost(room: string): boolean { return this.rooms.has(room); }

  /** Phones in `room` right now. */
  phonesIn(room: string): number { return this.rooms.get(room)?.phones.size ?? 0; }

  /**
   * Stop for a deploy: take no new sockets, close every computer with 1012 and `restart <seconds>` (so they come back
   * spread over that long instead of all at once) and every phone with 1012, wait for them to go and for the pushes on
   * their way to be answered (at most `drainMs`), then stop.
   */
  drain(restartSeconds?: number): Promise<void> {
    this.drained ??= this.doDrain(restartSeconds);
    return this.drained;
  }

  private async doDrain(restartSeconds?: number): Promise<void> {
    this.draining = true;
    const seconds = restartSeconds ?? Math.min(120, Math.max(5, Math.ceil(this.rooms.size / 40)));
    this.log(`draining: ${this.rooms.size} computers, ${this.phoneCount} phones, back over ${seconds} s`);
    for (const h of [...this.rooms.values()]) { this.dropPhones(h, 1012, 'restart'); this.shut(h.ws, 1012, `restart ${seconds}`); }
    for (const ws of this.wss.clients) if (isOpen(ws)) this.shut(ws, 1012, 'restart');
    const end = this.now() + this.config.timers.drainMs;
    while ((this.wss.clients.size > 0 || this.push.busy > 0) && this.now() < end) await new Promise((r) => setTimeout(r, 20));
    await this.close();
  }

  /** Stop at once: every socket ended. */
  close(): Promise<void> {
    if (this.beat) clearInterval(this.beat);
    this.beat = null;
    for (const ws of this.wss.clients) ws.terminate();
    return new Promise((resolve) => {
      this.wss.close(() => {
        if (!this.server.listening) { resolve(); return; }
        this.server.close(() => resolve());
        this.server.closeAllConnections();
      });
    });
  }

  /* -------------------------------------------------------------- http */

  private http(req: IncomingMessage, res: ServerResponse): void {
    const path = (req.url ?? '/').split('?')[0];
    const send = (status: number, body: unknown, type = 'application/json', headers: Record<string, string> = {}) => {
      res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...headers });
      res.end(typeof body === 'string' ? body : JSON.stringify(body));
    };
    if (path === '/push' && (req.method === 'GET' || req.method === 'POST')) {
      // stopping: the computer keeps the notice and tries the next instance
      if (this.draining) return send(429, { error: 'rate_limited', retryAfter: 10 }, undefined, { 'retry-after': '10', connection: 'close' });
      void this.push.handle(req, this.addressOf(req)).then((a) => {
        if (a.status !== 200) { const k = `push_${String(a.body.error)}`; this.refused[k] = (this.refused[k] ?? 0) + 1; }
        if (!res.destroyed) send(a.status, a.body, undefined, a.headers);
      });
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(405, { error: 'method_not_allowed' });
    if (path === '/health' || path === '/v1/health') return this.draining ? send(503, { ok: false, draining: true }) : send(200, { ok: true, push: this.push.on });
    if (path === '/') return send(200, 'Labib Connect relay\n', 'text/plain; charset=utf-8');
    if (path === '/stats') {
      const token = this.config.statsToken;
      const given = /^Bearer\s+(.+)$/i.exec(req.headers.authorization ?? '')?.[1]?.trim() ?? '';
      const a = Buffer.from(given);
      const b = Buffer.from(token ?? '');
      if (!token || a.length !== b.length || !timingSafeEqual(a, b)) return send(token ? 401 : 404, { error: token ? 'unauthorized' : 'not_found' });
      return send(200, this.stats());
    }
    send(404, { error: 'not_found' });
  }

  /* ----------------------------------------------------------- upgrade */

  /** the caller's address: the socket's, or what the last `trustProxy` proxies wrote in `x-forwarded-for` */
  private addressOf(req: IncomingMessage): string {
    let ip = req.socket.remoteAddress ?? 'unknown';
    const hops = this.config.trustProxy;
    if (hops > 0) {
      const list = String(req.headers['x-forwarded-for'] ?? '').split(',').map((s) => s.trim()).filter(Boolean);
      if (list.length > 0) ip = list[Math.max(0, list.length - hops)]!;
    }
    return ip.replace(/^::ffff:/i, '');
  }

  private refuse(socket: Duplex, status: number, reason: string, headers: Record<string, string> = {}): void {
    this.refused[reason] = (this.refused[reason] ?? 0) + 1;
    const lines = [`HTTP/1.1 ${status} ${reason}`, 'Connection: close', 'Content-Length: 0', ...Object.entries(headers).map(([k, v]) => `${k}: ${v}`)];
    socket.end(`${lines.join('\r\n')}\r\n\r\n`);
  }

  private upgrade(req: IncomingMessage, socket: Duplex, head: Buffer): void {
    socket.on('error', () => undefined);
    const path = (req.url ?? '').split('?')[0]!;
    const join = /^\/join\/([^/]+)$/.exec(path);
    if (path !== '/host' && !join) return this.refuse(socket, 404, 'not_found');
    if (this.draining) return this.refuse(socket, 503, 'restarting', { 'retry-after': '5' });
    const ip = this.addressOf(req);
    if (path === '/host') {
      const gate = this.hostDials.hit(ip);
      if (!gate.ok) return this.refuse(socket, 429, 'rate_limited', { 'retry-after': String(gate.retryAfter) });
      this.wss.handleUpgrade(req, socket, head, (ws) => this.onHost(ws, req, ip));
    } else {
      this.wss.handleUpgrade(req, socket, head, (ws) => this.onPhone(ws, join![1]!, ip));
    }
  }

  /* ------------------------------------------------------------ sockets */

  private track(ws: WebSocket): void {
    this.silent.set(ws, 0);
    ws.on('pong', () => this.silent.set(ws, 0));
    ws.on('error', () => undefined);
  }

  /** a message from `ws`: it is there */
  private heard(ws: WebSocket): void { this.silent.set(ws, 0); }

  /** the bytes this socket has delivered so far (undefined where the transport doesn't say) */
  private bytesRead(ws: WebSocket): number | undefined {
    const n = (ws as unknown as { _socket?: { bytesRead?: unknown } })._socket?.bytesRead;
    return typeof n === 'number' ? n : undefined;
  }

  /**
   * Every `heartbeatMs` each socket is pinged. A socket is ended only after `missedBeats` beats in a row in which it
   * said nothing at all: no message, no pong, not one byte read. The edge proxy in front of the relay, or a computer
   * whose app is busy for a few seconds, can hold an answer back for a beat or two without the socket being dead, and
   * ending it then closes every phone in its room (they all come back, but the person sees "connection lost").
   */
  private startBeat(): void {
    if (this.beat) return;
    const misses = Math.max(1, this.config.timers.missedBeats);
    this.beat = setInterval(() => {
      for (const ws of this.wss.clients) {
        const read = this.bytesRead(ws);
        if (read !== undefined && read !== this.readAt.get(ws)) { this.readAt.set(ws, read); this.silent.set(ws, 0); }
        const quiet = this.silent.get(ws) ?? 0;
        if (quiet >= misses) {
          this.log(`ending a ${this.roleOf(ws)} socket that was silent for ${quiet} beats of ${this.config.timers.heartbeatMs} ms`);
          this.silentEnds += 1;
          ws.terminate();
          continue;
        }
        this.silent.set(ws, quiet + 1);
        try { ws.ping(); } catch { /* the socket is closing */ }
      }
    }, this.config.timers.heartbeatMs);
    this.beat.unref?.();
  }

  private roleOf(ws: WebSocket): string {
    for (const h of this.rooms.values()) if (h.ws === ws) return `computer (room ${h.room.slice(0, 6)})`;
    return 'phone or unadmitted';
  }

  private send(ws: WebSocket, data: string | Uint8Array): void {
    if (!isOpen(ws)) return;
    try { ws.send(data); } catch { /* closing */ }
  }

  private shut(ws: WebSocket, code: number, reason: string): void {
    try { ws.close(code, reason); } catch { try { ws.terminate(); } catch { /* gone */ } }
  }

  /** an error message, then the close that goes with it */
  private reject(ws: WebSocket, reason: string, code: number, closeReason = reason): void {
    this.refused[reason] = (this.refused[reason] ?? 0) + 1;
    this.send(ws, JSON.stringify({ t: 'error', reason }));
    this.shut(ws, code, closeReason);
  }

  /* -------------------------------------------------------------- hosts */

  private onHost(ws: WebSocket, req: IncomingMessage, ip: string): void {
    this.track(ws);
    let publicKey: Uint8Array | null = null;
    const raw = String(req.headers['x-connect-pubkey'] ?? '');
    if (/^[A-Za-z0-9+/]{43}=$/.test(raw)) {
      const k = Buffer.from(raw, 'base64');
      if (k.length === 32) publicKey = new Uint8Array(k);
    }
    if (!publicKey) return this.reject(ws, 'bad_pubkey', 1008);
    const room = roomIdForPublicKey(publicKey);
    const nonce = randomBytes(32);
    const challenge = challengeMessage(nonce);
    let host: Host | null = null;
    let answered = false;
    const timer = setTimeout(() => { if (!answered) this.reject(ws, 'challenge_timeout', 1008); }, this.config.timers.challengeMs);
    timer.unref?.();
    this.send(ws, JSON.stringify({ t: 'challenge', nonce: nonce.toString('base64') }));

    ws.on('message', (data, isBinary) => {
      this.heard(ws);
      if (host) {
        if (!host.bucket.take()) { this.shut(ws, 4029, 'rate_limited'); return; }
        if (isBinary) this.onHostFrame(host, toU8(data));
        return;
      }
      // before `ready`: only the one answer to the challenge counts, nothing is forwarded
      if (isBinary || answered) return;
      answered = true;
      clearTimeout(timer);
      host = this.admit(ws, ip, room, publicKey!, challenge, data);
    });
    ws.on('close', () => {
      clearTimeout(timer);
      if (host) this.dropHost(host);
    });
  }

  /** The challenge's answer: the signature, then the relay pass. Returns the host once it is in its room. */
  private admit(ws: WebSocket, ip: string, room: string, publicKey: Uint8Array, challenge: Uint8Array, data: RawData): Host | null {
    const L = this.config.limits;
    const bad = (): null => {
      const gate = this.authFails.hit(ip);
      if (!gate.ok) this.reject(ws, 'rate_limited', 4029);
      else this.reject(ws, 'bad_signature', 1008);
      return null;
    };
    const bytes = toU8(data);
    if (bytes.length > AUTH_MAX) return bad();
    let msg: { t?: unknown; sig?: unknown; ticket?: unknown };
    try { msg = JSON.parse(Buffer.from(bytes).toString('utf8')) as typeof msg; } catch { return bad(); }
    if (msg.t !== 'auth' || typeof msg.sig !== 'string') return bad();
    const sig = Buffer.from(msg.sig, 'base64');
    if (sig.length !== 64 || !verifyEd25519(publicKey, challenge, sig)) return bad();

    // the pass: the backend signed this room for this account; a copy of the app can't make one
    const mode = this.config.tickets;
    const ticket = typeof msg.ticket === 'string' ? msg.ticket : '';
    if (mode !== 'off' && (ticket || mode === 'require')) {
      const key = this.config.ticketPublicKey;
      if (!ticket || !key || !verifyConnectTicket(ticket, key, room, this.now())) { this.reject(ws, 'ticket_required', 4011); return null; }
    }

    const previous = this.rooms.get(room);
    if (!previous && this.rooms.size >= L.hosts) { this.reject(ws, 'relay_full', 4004); return null; }
    if (this.hostIps.get(ip) >= L.hostsPerIp && previous?.ip !== ip) { this.reject(ws, 'too_many_hosts', 4008); return null; }

    const host: Host = {
      ws, room, ip, phones: new Map(), nextStream: 1, gone: false,
      bucket: new Bucket(L.hostMsgsPerSec, L.hostMsgsPerSec * 2, this.now),
    };
    this.hostIps.add(ip);
    this.rooms.set(room, host);
    this.counters.hostsClaimed += 1;
    if (previous) {
      // another socket proved the same key: the old one is closed as replaced, and its phones with it (they come back)
      this.dropPhones(previous, 1001, 'host_gone');
      this.shut(previous.ws, 4009, 'replaced');
      this.dropHost(previous);
    }
    this.send(ws, JSON.stringify({ t: 'ready', room }));
    return host;
  }

  private dropHost(host: Host): void {
    if (host.gone) return;
    host.gone = true;
    this.hostIps.remove(host.ip);
    if (this.rooms.get(host.room) === host) this.rooms.delete(host.room);
    this.dropPhones(host, 1001, 'host_gone');
  }

  private dropPhones(host: Host, code: number, reason: string): void {
    for (const p of [...host.phones.values()]) {
      this.forget(p);
      this.shut(p.ws, code, reason);
    }
  }

  private forget(p: Phone): boolean {
    if (p.gone) return false;
    p.gone = true;
    p.host.phones.delete(p.id);
    this.phoneCount -= 1;
    this.phoneIps.remove(p.ip);
    return true;
  }

  /** A frame from a computer: only its five-byte header is read. */
  private onHostFrame(host: Host, bytes: Uint8Array): void {
    const f = decodeRelayFrame(bytes);
    if (!f) return;
    if (f.type === RelayFrame.PING) { this.send(host.ws, bytes); return; }
    const phone = host.phones.get(f.streamId);
    if (!phone) return;
    if (f.type === RelayFrame.DATA) {
      if (phone.ws.bufferedAmount > this.config.limits.phoneBufferBytes) { this.dropSlow(phone); return; }
      this.counters.framesForwarded += 1;
      this.counters.bytesForwarded += f.payload.length;
      this.send(phone.ws, f.payload);
      phone.unpinged += f.payload.length;
      if (phone.unpinged >= PING_EVERY_BYTES && isOpen(phone.ws)) { phone.unpinged = 0; phone.ws.ping(); }
    } else if (f.type === RelayFrame.CLOSE) {
      this.forget(phone);
      this.shut(phone.ws, 1000, 'closed');
    }
  }

  /** a phone that doesn't read what is queued for it: let it go (it reconnects), and tell the computer */
  private dropSlow(phone: Phone): void {
    if (!this.forget(phone)) return;
    this.refused.slow = (this.refused.slow ?? 0) + 1;
    this.shut(phone.ws, 1013, 'slow');
    this.send(phone.host.ws, encodeRelayFrame(RelayFrame.CLOSE, phone.id));
  }

  /* ------------------------------------------------------------- phones */

  private onPhone(ws: WebSocket, room: string, ip: string): void {
    this.track(ws);
    const L = this.config.limits;
    if (!ROOM_ID_RE.test(room)) return this.reject(ws, 'bad_room', 1008);
    const gate = this.joins.hit(ip);
    if (!gate.ok) return this.reject(ws, 'rate_limited', 1008);
    if (this.phoneCount >= L.phones) return this.reject(ws, 'relay_full', 1013);
    if (this.phoneIps.get(ip) >= L.phonesPerIp) return this.reject(ws, 'rate_limited', 1008);
    this.counters.joins += 1;
    const host = this.rooms.get(room);
    if (!host || host.gone || !isOpen(host.ws)) {
      this.counters.noHost += 1;
      this.send(ws, JSON.stringify({ t: 'no_host' }));
      this.shut(ws, 1000, 'no_host');
      this.wake(room);
      return;
    }
    if (host.phones.size >= L.phonesPerRoom) return this.reject(ws, 'room_busy', 1008);

    const id = host.nextStream;
    host.nextStream = host.nextStream >= 0xffffffff ? 1 : host.nextStream + 1;
    const phone: Phone = { ws, id, host, ip, gone: false, unpinged: 0, bucket: new Bucket(L.phoneMsgsPerSec, L.phoneMsgsPerSec * 2, this.now) };
    host.phones.set(id, phone);
    this.phoneCount += 1;
    this.phoneIps.add(ip);
    // the computer hears of the phone before the phone is told `ready`, so its hello never beats the OPEN
    this.send(host.ws, encodeRelayFrame(RelayFrame.OPEN, id, new TextEncoder().encode(ip)));
    this.send(ws, JSON.stringify({ t: 'ready' }));

    ws.on('message', (data, isBinary) => {
      this.heard(ws);
      if (phone.gone || !isBinary) return;
      const bytes = toU8(data);
      if (!phone.bucket.take()) { this.endPhone(phone, 1008, 'rate_limited'); return; }
      if (bytes.length > L.frameBytes) { this.endPhone(phone, 1009, 'too_big'); return; }
      if (host.ws.bufferedAmount > L.hostBufferBytes) { this.dropSlow(phone); return; }
      this.counters.framesForwarded += 1;
      this.counters.bytesForwarded += bytes.length;
      this.send(host.ws, encodeRelayFrame(RelayFrame.DATA, id, bytes));
    });
    ws.on('close', () => {
      if (this.forget(phone)) this.send(host.ws, encodeRelayFrame(RelayFrame.CLOSE, id));
    });
  }

  /** the relay ends one phone's stream (it broke a limit): the computer is told */
  private endPhone(phone: Phone, code: number, reason: string): void {
    if (!this.forget(phone)) return;
    this.refused[reason] = (this.refused[reason] ?? 0) + 1;
    this.shut(phone.ws, code, reason);
    this.send(phone.host.ws, encodeRelayFrame(RelayFrame.CLOSE, phone.id));
  }

  private wake(room: string): void {
    const waker = this.deps.waker;
    if (!waker) return;
    this.counters.wakes += 1;
    void waker.wake(room).then((r) => { if (r !== 'skipped') this.log(`wake ${room.slice(0, 6)}: ${r}`); }, () => undefined);
  }
}
