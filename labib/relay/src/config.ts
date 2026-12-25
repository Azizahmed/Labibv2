/**
 * Everything the relay reads from its environment (labib/relay/README.md and .env.example list them). Nothing is read
 * from a file in the repository. The relay holds two secrets: the backend's shared token and, once notifications are on,
 * the Firebase service account (`push.account`: a key object, which prints as nothing).
 */
import { readServiceAccount, type ServiceAccount } from './fcm';

export type TicketMode = 'require' | 'allow' | 'off';

export interface RelayLimits {
  /** the biggest message either side may send: the channel's sealed frame is at most 256 KiB, the contract says "under ~1 MB" */
  frameBytes: number;
  /** computers connected, all together */
  hosts: number;
  /** computers connected from one address */
  hostsPerIp: number;
  /** phones on one computer's room at once (the computer itself holds 64) */
  phonesPerRoom: number;
  /** phones on the relay, all together */
  phones: number;
  /** phones from one address at once */
  phonesPerIp: number;
  /** host sockets one address may open per minute (a 429 before the upgrade past it) */
  hostDialsPerMin: number;
  /** joins one address may make per minute */
  joinsPerMin: number;
  /** wrong signatures one address may send per minute before it is told to slow down */
  authFailsPerMin: number;
  /** messages per second one phone may send (twice that in a burst) */
  phoneMsgsPerSec: number;
  /** messages per second one computer may send (twice that in a burst), pings included */
  hostMsgsPerSec: number;
  /** bytes queued for a phone that doesn't read: past it the phone is dropped with 1013 */
  phoneBufferBytes: number;
  /** bytes queued for a computer that doesn't read: past it the phone that is sending is dropped with 1013 */
  hostBufferBytes: number;
  /** calls to /push one address may make per minute (a computer that was quiet makes two for one notice) */
  pushCallsPerIpPerMin: number;
  /** push requests one computer may make per minute (up to 10 messages each) */
  pushCallsPerComputerPerMin: number;
  /** messages all the computers of one account may send per minute */
  pushesPerAccountPerMin: number;
  /** messages one phone may be sent per minute, and per hour, by all its computers */
  pushesPerPhonePerMin: number;
  pushesPerPhonePerHour: number;
  /** messages on their way to Firebase at once */
  pushesInFlight: number;
}

export interface RelayTimers {
  /** how long a computer has to answer the challenge */
  challengeMs: number;
  /** a ping to every socket this often */
  heartbeatMs: number;
  /** a socket that said nothing at all for this many beats in a row is ended (at least 1) */
  missedBeats: number;
  /** how long a drain waits for sockets to close before it ends them */
  drainMs: number;
}

export interface RelayConfig {
  port: number;
  host: string;
  /** `require`: no computer without a good relay pass (production). `allow`: one without a pass is let in, a bad one isn't. `off`: no check (development) */
  tickets: TicketMode;
  /** the 32-byte Ed25519 public key that checks relay passes (`connectTicketPublicKey` of the backend's secret) */
  ticketPublicKey: Uint8Array | null;
  /** proxies in front of the relay that each add the caller's address to `x-forwarded-for` (CranL's edge: 1); 0 trusts nothing and uses the socket */
  trustProxy: number;
  backend: {
    /** e.g. https://run.labib.bot ; null: a phone joining an empty room is only told `no_host` */
    url: string | null;
    /** the backend's `RELAY_TOKEN` */
    token: string | null;
    /** the same room is asked about at most this often */
    cooldownMs: number;
    /** a room the backend doesn't know isn't asked about again for this long */
    unknownMs: number;
    timeoutMs: number;
    /** wake calls in flight at once; more are dropped */
    concurrency: number;
  };
  /**
   * Phone notifications: the Firebase service account that sends them, or null (off). A key that can't be used doesn't
   * stop the relay, which everything else needs: `problem` says what is wrong with it, without any of its text.
   */
  push: { account: ServiceAccount | null; problem: string | null };
  /** `GET /stats` takes this as a bearer token; null: the route is closed */
  statsToken: string | null;
  limits: RelayLimits;
  timers: RelayTimers;
}

const HEX32 = /^[0-9a-fA-F]{64}$/;

function num(env: Record<string, string | undefined>, key: string, d: number, min = 0): number {
  const v = env[key];
  if (v === undefined || v === '') return d;
  const n = Number(v);
  if (!Number.isFinite(n) || n < min) throw new Error(`${key} must be a number >= ${min}`);
  return n;
}

export function defaultLimits(): RelayLimits {
  return {
    frameBytes: 1024 * 1024,
    hosts: 20_000,
    hostsPerIp: 20,
    phonesPerRoom: 32,
    phones: 50_000,
    phonesPerIp: 64,
    hostDialsPerMin: 30,
    joinsPerMin: 60,
    authFailsPerMin: 10,
    phoneMsgsPerSec: 400,
    hostMsgsPerSec: 4000,
    phoneBufferBytes: 16 * 1024 * 1024,
    hostBufferBytes: 64 * 1024 * 1024,
    pushCallsPerIpPerMin: 240,
    pushCallsPerComputerPerMin: 30,
    pushesPerAccountPerMin: 120,
    pushesPerPhonePerMin: 20,
    pushesPerPhonePerHour: 200,
    pushesInFlight: 200,
  };
}

export function defaultTimers(): RelayTimers {
  return { challengeMs: 10_000, heartbeatMs: 20_000, missedBeats: 3, drainMs: 15_000 };
}

export function loadRelayConfig(env: Record<string, string | undefined> = process.env): RelayConfig {
  const problems: string[] = [];
  const mode = (env.RELAY_TICKETS ?? 'require').trim() || 'require';
  if (mode !== 'require' && mode !== 'allow' && mode !== 'off') problems.push('RELAY_TICKETS must be require, allow or off');
  const hex = env.CONNECT_TICKET_PUBLIC_KEY_HEX?.trim();
  if (hex && !HEX32.test(hex)) problems.push('CONNECT_TICKET_PUBLIC_KEY_HEX must be 64 hex characters (the Ed25519 public key of the backend\'s CONNECT_TICKET_SECRET_HEX)');
  if (mode !== 'off' && !hex) problems.push(`CONNECT_TICKET_PUBLIC_KEY_HEX is required unless RELAY_TICKETS=off (it is ${mode})`);
  const backendUrl = env.BACKEND_URL?.trim().replace(/\/+$/, '') || null;
  if (backendUrl && !/^https?:\/\//.test(backendUrl)) problems.push('BACKEND_URL must be an http(s) URL');
  const backendToken = env.BACKEND_TOKEN?.trim() || null;
  if (backendUrl && !backendToken) problems.push('BACKEND_TOKEN is required with BACKEND_URL (the backend\'s RELAY_TOKEN)');
  if (backendToken && backendToken.length < 32) problems.push('BACKEND_TOKEN must be at least 32 characters');
  const statsToken = env.STATS_TOKEN?.trim() || null;
  if (statsToken && statsToken.length < 16) problems.push('STATS_TOKEN must be at least 16 characters');

  const firebase = env.FIREBASE_SERVICE_ACCOUNT?.trim();
  const read = firebase ? readServiceAccount(firebase) : null;

  let cfg: RelayConfig | undefined;
  try {
    const L = defaultLimits();
    const T = defaultTimers();
    cfg = {
      port: num(env, 'PORT', 8080),
      host: env.HOST?.trim() || '0.0.0.0',
      tickets: mode as TicketMode,
      ticketPublicKey: hex && HEX32.test(hex) ? Uint8Array.from(Buffer.from(hex, 'hex')) : null,
      trustProxy: Math.floor(num(env, 'TRUST_PROXY', 1)),
      backend: {
        url: backendUrl,
        token: backendToken,
        cooldownMs: num(env, 'WAKE_COOLDOWN_SECONDS', 30) * 1000,
        unknownMs: num(env, 'WAKE_UNKNOWN_SECONDS', 600) * 1000,
        timeoutMs: num(env, 'WAKE_TIMEOUT_SECONDS', 5, 0.1) * 1000,
        concurrency: Math.floor(num(env, 'WAKE_CONCURRENCY', 8, 1)),
      },
      push: { account: read && 'account' in read ? read.account : null, problem: read && 'problem' in read ? read.problem : null },
      statsToken,
      limits: {
        frameBytes: num(env, 'MAX_FRAME_BYTES', L.frameBytes, 1024),
        hosts: num(env, 'MAX_HOSTS', L.hosts, 1),
        hostsPerIp: num(env, 'MAX_HOSTS_PER_IP', L.hostsPerIp, 1),
        phonesPerRoom: num(env, 'MAX_PHONES_PER_ROOM', L.phonesPerRoom, 1),
        phones: num(env, 'MAX_PHONES', L.phones, 1),
        phonesPerIp: num(env, 'MAX_PHONES_PER_IP', L.phonesPerIp, 1),
        hostDialsPerMin: num(env, 'HOST_DIALS_PER_MIN', L.hostDialsPerMin, 1),
        joinsPerMin: num(env, 'JOINS_PER_MIN', L.joinsPerMin, 1),
        authFailsPerMin: num(env, 'AUTH_FAILS_PER_MIN', L.authFailsPerMin, 1),
        phoneMsgsPerSec: num(env, 'PHONE_MSGS_PER_SEC', L.phoneMsgsPerSec, 1),
        hostMsgsPerSec: num(env, 'HOST_MSGS_PER_SEC', L.hostMsgsPerSec, 1),
        phoneBufferBytes: num(env, 'PHONE_BUFFER_BYTES', L.phoneBufferBytes, 1024),
        hostBufferBytes: num(env, 'HOST_BUFFER_BYTES', L.hostBufferBytes, 1024),
        pushCallsPerIpPerMin: num(env, 'PUSH_CALLS_PER_IP_PER_MIN', L.pushCallsPerIpPerMin, 1),
        pushCallsPerComputerPerMin: num(env, 'PUSH_CALLS_PER_COMPUTER_PER_MIN', L.pushCallsPerComputerPerMin, 1),
        pushesPerAccountPerMin: num(env, 'PUSHES_PER_ACCOUNT_PER_MIN', L.pushesPerAccountPerMin, 1),
        pushesPerPhonePerMin: num(env, 'PUSHES_PER_PHONE_PER_MIN', L.pushesPerPhonePerMin, 1),
        pushesPerPhonePerHour: num(env, 'PUSHES_PER_PHONE_PER_HOUR', L.pushesPerPhonePerHour, 1),
        pushesInFlight: num(env, 'PUSHES_IN_FLIGHT', L.pushesInFlight, 1),
      },
      timers: {
        challengeMs: num(env, 'CHALLENGE_TIMEOUT_MS', T.challengeMs, 10),
        heartbeatMs: num(env, 'HEARTBEAT_MS', T.heartbeatMs, 10),
        missedBeats: num(env, 'HEARTBEAT_MISSES', T.missedBeats, 1),
        drainMs: num(env, 'DRAIN_MS', T.drainMs, 0),
      },
    };
  } catch (e) {
    problems.push(e instanceof Error ? e.message : String(e));
  }
  if (problems.length || !cfg) throw new Error(`Bad configuration:\n - ${problems.join('\n - ')}`);
  return cfg;
}
