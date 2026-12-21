/**
 * The network hold's side in the core (docs/design/network-hold.md §2.1, §4.1): what lets `labib-egress`, the network
 * gate inside the cloud computer, hold an agent's request with the same countdown and Undo as a tool call.
 *
 * - **Groups and leases.** Each agent session's programs run with a group of their own from a pool of 64 (`labib-n00` to
 *   `labib-n63`, `agentUser.ts`). The lease says which chat a group's traffic belongs to, and lasts while any program
 *   in that group lives (a background script stays with the chat that started it), not while the session does.
 * - **The egress socket.** The egress asks here, one JSON object per line, before anything outward leaves. The core
 *   finds the chat from the group, runs the person's countdown (`OutwardGate`, so the windows and the phone show the
 *   same card), and answers `go` or `refuse`. Nothing is answered `go` that wasn't counted down, ticketed or both: a
 *   group with no lease is refused (`unattributed`), and a core that is stopped or silent leaves the egress refusing.
 * - **Tickets.** A Claude Code or OpenCode command that already waited its countdown gives its session a one-shot ticket
 *   for a minute, so the request it makes doesn't raise a second card (§9.1).
 * - **Level 2's trust** (§3.2, phase 3). Where the egress made Labib's certificate (`bundle.pem` in its folder), each
 *   agent session's environment points its programs' roots at it (`netTrustEnv`), and its git reaches GitHub over
 *   HTTPS instead of SSH (§9.5), so a push is told from a fetch. Nothing else trusts it: not the
 *   system, not Chromium, not the person's terminals.
 *
 * What it never does: write a request's path, query, headers or body anywhere. The egress sends none of them; the card's
 * words come from the rule's label, and the log has the hold's id, the group, the rule and how it ended.
 */
import { randomBytes } from 'node:crypto';
import { chmodSync, chownSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { createServer, type Server, type Socket } from 'node:net';
import { dirname, join } from 'node:path';
import type { AgentRuntime } from '@appubot/agent-runtime';
import {
  ACTION_OBJECTS, ACTION_VERBS, NET_GID_POOL, NET_GIT_HTTPS, OUTWARD_KINDS, actionLabel, commandOutward, refusalText, isSessionGid, sessionGid, ticketHosts,
  type OutwardAction, type OutwardGate, type OutwardKind, type OutwardSpec,
} from '@labib/outward';
import type { NetHoldHost } from '../../desktop/src/main/core/context';
import { NET_LEASE_ENV } from './agentUser';

export type { NetHoldHost };

interface Log { debug(m: string, meta?: unknown): void; info(m: string, meta?: unknown): void; warn(m: string, meta?: unknown): void; error(m: string, meta?: unknown): void }

/* ------------------------------------------------------------------------------------------------------------------
 * Groups and leases
 * ---------------------------------------------------------------------------------------------------------------- */

export interface NetLease {
  gid: string;
  /** what the spawn's environment carries (`NET_LEASE_ENV`); never given to a program */
  key: string;
  /** the chat that started it; absent for an agent the core runs for itself (a usage check), whose holds are refused */
  threadId?: string;
  botId?: string;
  providerId: string;
  sessionId?: string;
  /** the session is up: its programs may still start */
  open: boolean;
  since: number;
}

export class NetPoolFull extends Error {
  readonly code = 'busy';
  // the windows and the phone say it in Arabic by these words (@labib/outward refusals.ts)
  constructor() { super(refusalText('netPoolFull', { n: NET_GID_POOL })); }
}

export class GidPool {
  private leases = new Map<string, NetLease>();
  private keys = new Map<string, NetLease>();

  constructor(private readonly o: { size?: number; now?: () => number; newKey?: () => string } = {}) {}

  /** A free group for a new session; throws `NetPoolFull` when every one still has a program running. */
  lease(who: { threadId?: string; botId?: string; providerId: string }): NetLease {
    const size = Math.min(this.o.size ?? NET_GID_POOL, NET_GID_POOL);
    for (let n = 0; n < size; n++) {
      const gid = sessionGid(n);
      if (this.leases.has(gid)) continue;
      const lease: NetLease = {
        gid, key: this.o.newKey?.() ?? randomBytes(24).toString('base64url'), providerId: who.providerId,
        ...(who.threadId ? { threadId: who.threadId } : {}), ...(who.botId ? { botId: who.botId } : {}), open: true, since: (this.o.now ?? Date.now)(),
      };
      this.leases.set(gid, lease);
      this.keys.set(lease.key, lease);
      return lease;
    }
    throw new NetPoolFull();
  }

  /** The group a spawn's lease key names, while its session is open (`agentUser.ts` `resolveNetLeases`). */
  groupOf(key: string): string | undefined {
    const l = this.keys.get(key);
    return l?.open ? l.gid : undefined;
  }

  get(gid: string): NetLease | undefined { return this.leases.get(gid); }
  list(): NetLease[] { return [...this.leases.values()]; }
  /** the open leases of a chat: the session whose commands run now */
  forThread(threadId: string): NetLease[] { return this.list().filter((l) => l.open && l.threadId === threadId); }

  /** The session ended: no new program starts in its group; the lease stays while one still runs. */
  close(gid: string): void {
    const l = this.leases.get(gid);
    if (l) l.open = false;
  }

  /** Ends the closed leases with no program left in their group (`live`: the groups some process still has). */
  sweep(live: ReadonlySet<string>): string[] {
    const ended: string[] = [];
    for (const l of this.list()) {
      if (l.open || live.has(l.gid)) continue;
      this.leases.delete(l.gid);
      this.keys.delete(l.key);
      ended.push(l.gid);
    }
    return ended;
  }
}

/** The session groups some process has as its effective group, from `/proc/<pid>/status` and `/etc/group`. */
export function liveSessionGroups(proc = '/proc', groupFile = '/etc/group'): Set<string> {
  const names = new Map<number, string>();
  try {
    for (const line of readFileSync(groupFile, 'utf8').split('\n')) {
      const [name, , id] = line.split(':');
      if (name && isSessionGid(name) && id) names.set(Number(id), name);
    }
  } catch { /* no group file: nothing is live, and nothing is ended wrongly either, since a missing file means no pool */ }
  const live = new Set<string>();
  let pids: string[] = [];
  try { pids = readdirSync(proc).filter((p) => /^\d+$/.test(p)); } catch { return live; }
  for (const pid of pids) {
    try {
      const egid = Number(/^Gid:\s+\d+\s+(\d+)/m.exec(readFileSync(`${proc}/${pid}/status`, 'utf8'))?.[1]);
      const name = names.get(egid);
      if (name) live.add(name);
    } catch { /* it ended while we looked */ }
  }
  return live;
}

/** Where the egress writes Labib's certificate for agent sessions (`ca.pem`, and `bundle.pem`: the system's roots and it). */
export const NET_CA_DIR = '/run/labib-net';

/**
 * What an agent session's environment gets where level 2 is on (§3.2): every root-store variable the spike found its
 * tools read (curl, git's GnuTLS, Python's requests, Node built by nodejs.org, pip, Cargo, Deno, the AWS CLI), and git's
 * own settings through its environment (`GIT_CONFIG_COUNT`, after any the session already has) so `git@github.com:o/r`
 * and `ssh://git@github.com/o/r` go over HTTPS (§9.5). Never written to a file, never given to the person's terminals.
 */
export function netTrustEnv(dir: string, env: Record<string, string | undefined> = {}): Record<string, string> {
  const bundle = join(dir, 'bundle.pem');
  const out: Record<string, string> = {
    SSL_CERT_FILE: bundle, CURL_CA_BUNDLE: bundle, REQUESTS_CA_BUNDLE: bundle, GIT_SSL_CAINFO: bundle, PIP_CERT: bundle,
    CARGO_HTTP_CAINFO: bundle, DENO_CERT: bundle, AWS_CA_BUNDLE: bundle,
    // Node adds these to its own roots (the image's Node ignores SSL_CERT_FILE)
    NODE_EXTRA_CA_CERTS: join(dir, 'ca.pem'),
  };
  const had = Number(env.GIT_CONFIG_COUNT);
  let n = Number.isInteger(had) && had > 0 && had < 1000 ? had : 0;
  for (const host of NET_GIT_HTTPS) {
    for (const from of [`git@${host}:`, `ssh://git@${host}/`]) {
      out[`GIT_CONFIG_KEY_${n}`] = `url.https://${host}/.insteadOf`;
      out[`GIT_CONFIG_VALUE_${n}`] = from;
      n++;
    }
  }
  out.GIT_CONFIG_COUNT = String(n);
  return out;
}

/** `netTrustEnv` for a new session while the egress's certificate is there, else nothing (level 2 off: trust nothing new). */
export function netTrust(dir: string): (env: Record<string, string | undefined>) => Record<string, string> | undefined {
  return (env) => (existsSync(join(dir, 'bundle.pem')) ? netTrustEnv(dir, env) : undefined);
}

/**
 * The agent runtime with every session's programs in a group of its own: the lease key goes in the session's
 * environment (its terminals inherit it in the core, never in the agent), and the lease closes with the session.
 * `trust`: level 2's environment for a new session (`netTrust`), while the egress has its certificate. `active`: whether
 * the hold is on yet; until then a new session gets no group and no trust, as before the hold.
 */
export function leaseSessions(
  rt: AgentRuntime, pool: GidPool, log?: Log, trust?: (env: Record<string, string | undefined>) => Record<string, string> | undefined,
  active: () => boolean = () => true,
  waitReady?: () => Promise<void>,
): AgentRuntime & { sweepSessions(): void } {
  const bySession = new Map<string, string>();
  const end = (sessionId: string) => {
    const gid = bySession.get(sessionId);
    if (!gid) return;
    bySession.delete(sessionId);
    pool.close(gid);
  };
  return {
    ...rt,
    async createSession(o) {
      // If the boot-time network-hold check is still running beside headless, wait briefly for it so no agent turn
      // slips through unheld during the first second of boot; once it settles (ready or off), proceed immediately.
      if (!active() && waitReady) await waitReady();
      // the hold not on yet (the computer's network check hasn't passed): the session runs as it did before the hold
      if (!active()) return rt.createSession(o);
      const lease = pool.lease({ threadId: o.env?.APPUBOT_THREAD_ID, botId: o.env?.APPUBOT_BOT_ID, providerId: o.providerId });
      try {
        const env = { ...o.env, ...trust?.(o.env ?? {}), [NET_LEASE_ENV]: lease.key };
        const info = await rt.createSession({ ...o, env });
        if (bySession.has(info.id)) pool.close(lease.gid); // a session still up, handed back: it keeps its own group
        else {
          lease.sessionId = info.id;
          bySession.set(info.id, lease.gid);
          log?.debug(`net hold: session ${info.id} runs in ${lease.gid}`);
        }
        return info;
      } catch (e) {
        pool.close(lease.gid);
        throw e;
      }
    },
    async closeSession(id) {
      try { await rt.closeSession(id); } finally { end(id); }
    },
    /** sessions that ended on their own (the agent exited) close their lease too */
    sweepSessions() {
      for (const id of [...bySession.keys()]) {
        const s = rt.getSession(id);
        if (!s || s.state === 'closed' || s.state === 'error') end(id);
      }
    },
  };
}

/* ------------------------------------------------------------------------------------------------------------------
 * Which chat a group's request belongs to
 * ---------------------------------------------------------------------------------------------------------------- */

export interface ThreadLookup {
  /** the thread, while it exists */
  thread(id: string): { id: string; botId: string } | undefined;
  /** the bot's threads, while the bot exists (none: it was deleted) */
  threadsOf(botId: string): { id: string; createdAt: number }[];
}

/**
 * The chat a held request's card goes to: the lease's own while it lives; if it was deleted, the bot's newest (§9.2);
 * none when the group has no lease or the bot is gone (the request is then refused, never sent unseen).
 */
export function chatFor(lease: NetLease | undefined, t: ThreadLookup): { threadId: string; botId: string } | null {
  if (!lease?.threadId || !lease.botId) return null;
  const own = t.thread(lease.threadId);
  if (own) return { threadId: own.id, botId: own.botId };
  const newest = [...t.threadsOf(lease.botId)].sort((a, b) => b.createdAt - a.createdAt)[0];
  return newest ? { threadId: newest.id, botId: lease.botId } : null;
}

/* ------------------------------------------------------------------------------------------------------------------
 * One-shot tickets for commands that already waited
 * ---------------------------------------------------------------------------------------------------------------- */

export const TICKET_MS = 60_000;

interface Ticket { hosts?: string[]; until: number }

export class Tickets {
  private byGid = new Map<string, Ticket[]>();
  constructor(private readonly now: () => number = Date.now) {}

  give(gid: string, hosts: string[] | undefined): void {
    const list = (this.byGid.get(gid) ?? []).filter((t) => t.until > this.now());
    list.push({ ...(hosts ? { hosts } : {}), until: this.now() + TICKET_MS });
    this.byGid.set(gid, list);
  }

  /** Uses the group's first live ticket for `host` (any host when the ticket names none); true when there was one. */
  take(gid: string, host: string | undefined): boolean {
    const list = (this.byGid.get(gid) ?? []).filter((t) => t.until > this.now());
    const at = list.findIndex((t) => !t.hosts || (!!host && t.hosts.includes(host)));
    if (at >= 0) list.splice(at, 1);
    if (list.length) this.byGid.set(gid, list);
    else this.byGid.delete(gid);
    return at >= 0;
  }
}

/* ------------------------------------------------------------------------------------------------------------------
 * The egress socket
 * ---------------------------------------------------------------------------------------------------------------- */

/** Where `labib-egress` reaches the core (mode 0660, the core's user and the egress's group). */
export const EGRESS_SOCKET = '/run/labib/egress.sock';
/** How long a request that went may take to say how it ended before it counts as failed. */
export const RESULT_TIMEOUT_MS = 120_000;
const MAX_LINE = 8192;

/** core → egress: why a request must not go (`invalid`: a message the core couldn't read). */
export type RefuseOutcome = 'undone' | 'stopped' | 'unattributed' | 'invalid';

export interface EgressHold { op: 'hold'; id: string; gid: string; kind: OutwardKind; action: OutwardAction; rule: string; level: 1 | 2; host?: string }

const str = (v: unknown, max: number, re?: RegExp): v is string => typeof v === 'string' && v.length > 0 && v.length <= max && (!re || re.test(v));

/** A hold message, read strictly: its words must be the action words both languages have. Null when it isn't one. */
export function readHold(m: Record<string, unknown>): EgressHold | null {
  const a = m.action as Record<string, unknown> | undefined;
  if (!str(m.id, 64, /^[A-Za-z0-9_-]+$/) || !str(m.gid, 16) || !OUTWARD_KINDS.includes(m.kind as OutwardKind)) return null;
  if (!str(m.rule, 80, /^[a-z0-9.-]+$/) || (m.level !== 1 && m.level !== 2)) return null;
  if (m.host !== undefined && !str(m.host, 253, /^[a-z0-9.-]+$/)) return null;
  if (!a || typeof a !== 'object' || !str(a.app, 80) || !str(a.verb, 40) || !Object.hasOwn(ACTION_VERBS, a.verb)) return null;
  if (a.object !== undefined && (!str(a.object, 40) || !Object.hasOwn(ACTION_OBJECTS, a.object))) return null;
  if (a.to !== undefined && !str(a.to, 200)) return null;
  const action: OutwardAction = { app: a.app, verb: a.verb, ...(a.object ? { object: a.object as string } : {}), ...(a.to ? { to: a.to as string } : {}) };
  return { op: 'hold', id: m.id, gid: m.gid, kind: m.kind as OutwardKind, action, rule: m.rule, level: m.level, ...(m.host ? { host: m.host as string } : {}) };
}

export interface EgressServerOptions {
  socketPath: string;
  gate: Pick<OutwardGate, 'holdAs' | 'cancel'>;
  /** the chat a session group's request belongs to, or null (`chatFor`) */
  chat: (gid: string) => { threadId: string; botId: string } | null;
  tickets: Tickets;
  log: Log;
  /** the egress's group, given the socket (0660) */
  group?: number;
  resultTimeoutMs?: number;
}

interface Entry { holdId?: string; went: boolean; gone: boolean; result?: (ok: boolean) => void }

export interface EgressServer {
  listening: Promise<void>;
  /** the core is stopping: every request still counting down is refused, and the socket closes */
  stop(): Promise<void>;
}

export function createEgressServer(o: EgressServerOptions): EgressServer {
  const sockets = new Set<Socket>();
  const counting = new Map<string, string>(); // gate hold id → its connection's entry, for stop()
  let stopping = false;
  const resultMs = o.resultTimeoutMs ?? RESULT_TIMEOUT_MS;

  function serve(sock: Socket): void {
    sockets.add(sock);
    const entries = new Map<string, Entry>();
    let buf = '';
    const send = (m: Record<string, unknown>) => { if (!sock.destroyed) sock.write(`${JSON.stringify(m)}\n`); };
    const refuse = (id: string, outcome: RefuseOutcome) => send({ op: 'refuse', id, outcome });

    function hold(h: EgressHold): void {
      if (entries.has(h.id)) { refuse(h.id, 'invalid'); return; }
      if (stopping) { refuse(h.id, 'stopped'); return; }
      const who = isSessionGid(h.gid) ? o.chat(h.gid) : null;
      if (!who) {
        o.log.info(`net hold ${h.id}: ${h.gid} ${h.rule} refused, no chat to show it in`);
        refuse(h.id, 'unattributed');
        return;
      }
      if (o.tickets.take(h.gid, h.host)) {
        o.log.info(`net hold ${h.id}: ${h.gid} ${h.rule} went on its command's countdown`);
        send({ op: 'go', id: h.id });
        return;
      }
      const entry: Entry = { went: false, gone: false };
      entries.set(h.id, entry);
      const spec: OutwardSpec = { kind: h.kind, tools: [`net: ${h.rule}`], labels: [actionLabel(h.action)], actions: [h.action], via: 'network' };
      const run = () => new Promise<boolean>((resolve) => {
        entry.went = true;
        const timer = setTimeout(() => resolve(false), resultMs);
        timer.unref?.();
        entry.result = (ok) => { clearTimeout(timer); entry.result = undefined; resolve(ok); };
        send({ op: 'go', id: h.id });
      });
      const notRun = (_k: OutwardKind, outcome: 'undone' | 'stopped') => {
        if (!entry.gone) refuse(h.id, outcome);
        return false;
      };
      void o.gate.holdAs(who, spec, run, notRun, (ok) => !ok, { held: (id) => { entry.holdId = id; counting.set(id, h.id); } })
        .then((ok) => o.log.info(`net hold ${h.id}: ${h.gid} ${h.rule} ${entry.went ? (ok ? 'went' : 'went and failed') : entry.gone ? 'given up by the program' : 'not sent'}`))
        .catch((e) => o.log.warn(`net hold ${h.id}: ${h.gid} ${h.rule} failed`, e instanceof Error ? e.message : String(e)))
        .finally(() => {
          entries.delete(h.id);
          if (entry.holdId) counting.delete(entry.holdId);
        });
    }

    function line(text: string): void {
      let m: Record<string, unknown>;
      try { m = JSON.parse(text) as Record<string, unknown>; } catch { o.log.warn('net hold: the egress sent a line that is not JSON'); return; }
      if (!m || typeof m !== 'object') return;
      switch (m.op) {
        case 'hold': {
          const h = readHold(m);
          if (h) hold(h);
          else {
            o.log.warn('net hold: the egress sent a hold the core could not read');
            if (str(m.id, 64, /^[A-Za-z0-9_-]+$/)) refuse(m.id, 'invalid');
          }
          return;
        }
        case 'gone': {
          const e = typeof m.id === 'string' ? entries.get(m.id) : undefined;
          if (!e) return;
          e.gone = true;
          if (e.went) e.result?.(false);
          else if (e.holdId) o.gate.cancel(e.holdId, 'program');
          return;
        }
        case 'result': {
          const e = typeof m.id === 'string' ? entries.get(m.id) : undefined;
          e?.result?.(m.ok === true);
          return;
        }
        case 'fallback':
          // a program refused Labib's certificate; the egress holds that host whole for the session from now on
          if (typeof m.gid === 'string' && isSessionGid(m.gid)) o.log.info(`net hold: ${m.gid} refused Labib's certificate for a listed service; held whole from now on`);
          return;
        default:
          o.log.warn('net hold: the egress sent an unknown message');
      }
    }

    sock.setEncoding('utf8');
    sock.on('data', (chunk: string) => {
      buf += chunk;
      let nl: number;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const text = buf.slice(0, nl);
        buf = buf.slice(nl + 1);
        if (text.trim()) line(text);
      }
      if (buf.length > MAX_LINE) {
        o.log.warn('net hold: the egress sent a line too long to read; closing its connection');
        sock.destroy();
      }
    });
    sock.on('error', () => undefined);
    sock.on('close', () => {
      sockets.delete(sock);
      // the egress went away: the programs it was holding went with it, so nothing of theirs was or will be sent
      for (const e of entries.values()) {
        e.gone = true;
        if (e.went) e.result?.(false);
        else if (e.holdId) o.gate.cancel(e.holdId, 'egress');
      }
    });
  }

  mkdirSync(dirname(o.socketPath), { recursive: true, mode: 0o750 });
  rmSync(o.socketPath, { force: true });
  const server: Server = createServer(serve);
  const listening = new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(o.socketPath, () => {
      server.off('error', reject);
      try {
        chmodSync(o.socketPath, 0o660);
        if (o.group !== undefined) chownSync(o.socketPath, process.getuid?.() ?? 0, o.group);
      } catch (e) {
        o.log.warn('net hold: could not set the egress socket\'s access', e instanceof Error ? e.message : String(e));
      }
      resolve();
    });
  });

  return {
    listening,
    async stop() {
      stopping = true;
      for (const holdId of [...counting.keys()]) o.gate.cancel(holdId, 'core');
      // their refusals are written as the gate settles them, a turn of the loop later; then the socket closes
      await new Promise((r) => setImmediate(r));
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
        for (const s of sockets) s.end();
        setTimeout(() => { for (const s of sockets) s.destroy(); }, 200).unref?.();
      });
      rmSync(o.socketPath, { force: true });
    },
  };
}

/* ------------------------------------------------------------------------------------------------------------------
 * In the core
 * ---------------------------------------------------------------------------------------------------------------- */

export interface NetHoldCore {
  s: {
    outward: Pick<OutwardGate, 'holdAs' | 'cancel'>;
    threads: { get(id: string): { id: string; botId: string } | undefined; list(o: { botId?: string; limit?: number }): { id: string; createdAt: number }[] };
    bots: { get(id: string): unknown };
  };
}

export const SWEEP_MS = 30_000;

/** The network hold in a running core: the egress socket, tickets, and the leases' sweep. */
/** How often the core looks for the start script's proof while the hold is still off (after boot). */
export const READY_POLL_MS = 5_000;
/** How often the core looks while boot-time network-hold setup (`net-starting`) is actively running. */
export const BOOT_POLL_MS = 200;
/** Longest an agent session waits for boot-time network-hold setup before proceeding. */
export const NET_START_WAIT_MS = 15_000;

/**
 * The network hold's side in the core. With `ready`, it waits for the start script's proof (`/run/labib/net-ready`)
 * before it opens the egress's socket: a computer whose self-test runs in parallel with the core's boot (or passes
 * on a later background try) gets the hold then, without the core restarting. While `starting()` is true, `waitReady()`
 * lets `createSession` wait briefly so no agent session starts unheld during boot.
 */
export function startNetHold(
  core: NetHoldCore,
  o: {
    pool: GidPool; runtime?: { sweepSessions(): void }; socketPath: string; log: Log; group?: number;
    live?: () => ReadonlySet<string>; ready?: () => boolean; starting?: () => boolean;
    pollMs?: number; bootPollMs?: number; waitTimeoutMs?: number;
  },
): NetHoldHost & { on(): boolean; waitReady(): Promise<void> } {
  const tickets = new Tickets();
  const lookup: ThreadLookup = {
    thread: (id) => core.s.threads.get(id),
    threadsOf: (botId) => (core.s.bots.get(botId) ? core.s.threads.list({ botId, limit: 100_000 }) : []),
  };
  let server: ReturnType<typeof createEgressServer> | undefined;
  let timer: ReturnType<typeof setInterval> | undefined;
  let stopped = false;
  const waiters = new Set<() => void>();
  const flushWaiters = () => {
    for (const wake of waiters) wake();
    waiters.clear();
  };
  const open = (late: boolean) => {
    server = createEgressServer({
      socketPath: o.socketPath, gate: core.s.outward, tickets, log: o.log, ...(o.group !== undefined ? { group: o.group } : {}),
      chat: (gid) => chatFor(o.pool.get(gid), lookup),
    });
    server.listening.then(
      () => o.log.info(late
        ? `net hold: on now: the computer's network check passed after the core started; waiting for the egress on ${o.socketPath} (sessions from now on are held)`
        : `net hold: waiting for the egress on ${o.socketPath}`),
      (e) => o.log.error('net hold: the egress socket did not open, so held requests are refused', e instanceof Error ? e.message : String(e)),
    );
    const sweep = () => {
      o.runtime?.sweepSessions();
      const ended = o.pool.sweep((o.live ?? liveSessionGroups)());
      if (ended.length) o.log.debug(`net hold: ${ended.join(', ')} free again`);
    };
    timer = setInterval(sweep, SWEEP_MS);
    timer.unref?.();
    flushWaiters();
  };
  let wait: ReturnType<typeof setTimeout> | undefined;
  const check = (): boolean => {
    if (stopped || server !== undefined) return true;
    if (o.ready!()) {
      if (wait) clearTimeout(wait);
      wait = undefined;
      open(true);
      return true;
    }
    if (!o.starting?.()) flushWaiters();
    return false;
  };
  const scheduleWait = () => {
    if (stopped || server !== undefined) return;
    const ms = o.starting?.() ? (o.bootPollMs ?? Math.min(BOOT_POLL_MS, o.pollMs ?? BOOT_POLL_MS)) : (o.pollMs ?? READY_POLL_MS);
    wait = setTimeout(() => {
      wait = undefined;
      if (!check()) scheduleWait();
    }, ms);
    wait.unref?.();
  };
  if (!o.ready || o.ready()) open(false);
  else {
    o.log.info('net hold: off for now: the computer\'s network check has not passed; the core looks again every few seconds');
    scheduleWait();
  }
  return {
    on: () => server !== undefined,
    waitReady() {
      if (stopped || server !== undefined) return Promise.resolve();
      if (o.ready && check()) return Promise.resolve();
      if (!o.starting?.()) return Promise.resolve();
      return new Promise<void>((resolve) => {
        const ms = o.waitTimeoutMs ?? NET_START_WAIT_MS;
        let done = false;
        const finish = () => {
          if (done) return;
          done = true;
          clearTimeout(t);
          waiters.delete(finish);
          resolve();
        };
        const t = setTimeout(finish, ms);
        t.unref?.();
        waiters.add(finish);
      });
    },
    commandWent(threadId, command) {
      const c = commandOutward(command);
      if (!c) return;
      for (const l of o.pool.forThread(threadId)) tickets.give(l.gid, ticketHosts(c.action));
    },
    async stop() {
      stopped = true;
      if (wait) clearTimeout(wait);
      wait = undefined;
      flushWaiters();
      if (timer) clearInterval(timer);
      await server?.stop();
    },
  };
}

/** The start script's proof, looked at on each call. */
export const readyFile = (path: string) => (): boolean => existsSync(path);
