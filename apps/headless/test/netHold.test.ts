/**
 * The network hold's side in the core (docs/design/network-hold.md §2.1, §4.1, §9.1, §9.2): the session groups and
 * their leases, the spawn taking its group from the environment, the egress socket's state machine against a fake
 * egress, and the one-shot ticket for a command that already waited.
 */
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { connect, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createOutwardGate, type OutwardHold, type OutwardSettled } from '@labib/outward';
import type { AgentRuntime, CreateSessionOptions, SessionInfo } from '@appubot/agent-runtime';
import { NET_LEASE_ENV, SETPRIV, asUser, forkAsUser, resolveNetLeases, sessionGroup, setprivArgs, shellAsUser } from '../src/agentUser';
import { groupId, parseConfig } from '../src/config';
import { execFileSync } from 'node:child_process';
import { GidPool, NetPoolFull, Tickets, TICKET_MS, chatFor, leaseSessions, liveSessionGroups, netTrust, netTrustEnv, readHold, readyFile, startNetHold, type NetHoldHost, type NetLease } from '../src/netHold';

describe('a session\'s programs run in its own group', () => {
  afterEach(() => resolveNetLeases(undefined));

  it('setpriv takes the session group as the primary group, the user\'s own beside it', () => {
    expect(setprivArgs('labib', 'labib-n07')).toEqual(['--reuid=labib', '--regid=labib-n07', '--groups=labib', '--inh-caps=-all', '--ambient-caps=-all', '--no-new-privs', '--']);
    expect(setprivArgs('labib')).toEqual(['--reuid=labib', '--regid=labib', '--init-groups', '--inh-caps=-all', '--ambient-caps=-all', '--no-new-privs', '--']);
  });

  it('reads the group from the spawn\'s lease key and takes the key out before the program starts', () => {
    resolveNetLeases((k) => (k === 'key-1' ? 'labib-n07' : undefined));
    const env = { PATH: '/bin', [NET_LEASE_ENV]: 'key-1' };
    const r = asUser('labib', 'codex', ['acp'], { env, cwd: '/w' });
    expect(r).toEqual({ file: SETPRIV, args: [...setprivArgs('labib', 'labib-n07'), 'codex', 'acp'], options: { env: { PATH: '/bin' }, cwd: '/w' } });
    expect(shellAsUser('labib', 'python send.py', { env }).args.slice(0, 3)).toEqual(['--reuid=labib', '--regid=labib-n07', '--groups=labib']);
    expect(shellAsUser('labib', 'python send.py', { env }).options.env).toEqual({ PATH: '/bin' });
    expect(forkAsUser('labib', { env }, '/usr/bin/node', []).execArgv!.slice(0, 2)).toEqual(['--reuid=labib', '--regid=labib-n07']);
    expect(asUser('labib', 'sh', [], { env, shell: true }).options).toEqual({ env: { PATH: '/bin' }, shell: false });
  });

  it('leaves a spawn without a key as it was: the person\'s terminals and the core\'s own programs keep the user\'s group', () => {
    resolveNetLeases(() => 'labib-n07');
    expect(sessionGroup({ env: { PATH: '/bin' } })).toEqual({ options: { env: { PATH: '/bin' } } });
    expect(sessionGroup(undefined)).toEqual({ options: undefined });
    expect(asUser('labib', 'git', ['status']).args.slice(0, 3)).toEqual(['--reuid=labib', '--regid=labib', '--init-groups']);
  });

  it('refuses to start a session\'s program whose key names no live lease, or when nothing resolves keys', () => {
    resolveNetLeases((k) => (k === 'key-1' ? 'labib-n07' : k === 'odd' ? 'labib' : undefined));
    for (const key of ['', 'key-2', 'labib-n00', 'odd']) expect(() => asUser('labib', 'curl', [], { env: { [NET_LEASE_ENV]: key } }), key).toThrow(/network group has ended/);
    resolveNetLeases(undefined);
    expect(() => shellAsUser('labib', 'curl x', { env: { [NET_LEASE_ENV]: 'key-1' } })).toThrow(/network group has ended/);
  });
});

describe('the group pool and its leases', () => {
  let n = 0;
  const pool = (size?: number) => new GidPool({ ...(size ? { size } : {}), newKey: () => `k${++n}`, now: () => 1000 });

  it('hands out free groups in order, each with a key that names it only while its session is open', () => {
    const p = pool();
    const a = p.lease({ threadId: 't1', botId: 'b1', providerId: 'codex' });
    const b = p.lease({ threadId: 't2', botId: 'b1', providerId: 'cursor' });
    expect([a.gid, b.gid]).toEqual(['labib-n00', 'labib-n01']);
    expect(p.groupOf(a.key)).toBe('labib-n00');
    p.close(a.gid);
    expect(p.groupOf(a.key)).toBeUndefined();
    expect(p.get('labib-n00')).toMatchObject({ threadId: 't1', open: false });
    expect(p.groupOf('nope')).toBeUndefined();
  });

  it('keeps a closed lease while a program in its group lives, and frees it after', () => {
    const p = pool();
    const a = p.lease({ threadId: 't1', botId: 'b1', providerId: 'codex' });
    p.close(a.gid);
    expect(p.sweep(new Set(['labib-n00']))).toEqual([]);
    expect(p.get('labib-n00')?.threadId).toBe('t1');
    expect(p.sweep(new Set())).toEqual(['labib-n00']);
    expect(p.get('labib-n00')).toBeUndefined();
    // an open one is never swept, program or not
    p.lease({ threadId: 't3', botId: 'b1', providerId: 'codex' });
    expect(p.sweep(new Set())).toEqual([]);
  });

  it('refuses a new session when every group still has a program running (fails closed)', () => {
    const p = pool(2);
    p.lease({ providerId: 'a' });
    p.lease({ providerId: 'b' });
    expect(() => p.lease({ providerId: 'c' })).toThrow(NetPoolFull);
    p.close('labib-n00');
    expect(() => p.lease({ providerId: 'c' })).toThrow(NetPoolFull);
    p.sweep(new Set(['labib-n01']));
    expect(p.lease({ providerId: 'c' }).gid).toBe('labib-n00');
  });

  it('finds the groups still in use from /proc and /etc/group', () => {
    const root = mkdtempSync(join(tmpdir(), 'nh-proc-'));
    try {
      const proc = join(root, 'proc');
      const status = (pid: string, gids: string) => { mkdirSync(join(proc, pid), { recursive: true }); writeFileSync(join(proc, pid, 'status'), `Name:\tx\nUid:\t1000\t1000\t1000\t1000\nGid:\t${gids}\n`); };
      status('10', '1000\t1000\t1000\t1000');
      status('11', '1000\t2007\t2007\t2007');
      status('12', '2003\t1000\t1000\t1000'); // the real group alone doesn't count: the effective one is what the egress sees
      mkdirSync(join(proc, 'self'), { recursive: true });
      writeFileSync(join(root, 'group'), 'labib:x:1000:\nlabib-n03:x:2003:labib\nlabib-n07:x:2007:labib\n');
      expect([...liveSessionGroups(proc, join(root, 'group'))]).toEqual(['labib-n07']);
      expect([...liveSessionGroups(join(root, 'none'), join(root, 'group'))]).toEqual([]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('the runtime leases a group for every session', () => {
  function fakeRuntime() {
    const seen: CreateSessionOptions[] = [];
    const states = new Map<string, SessionInfo['state']>();
    let n = 0;
    let fail = false;
    const rt = {
      async createSession(o: CreateSessionOptions) {
        seen.push(o);
        if (fail) throw new Error('no agent');
        const id = o.resumeSessionId && states.get(o.resumeSessionId) === 'ready' ? o.resumeSessionId : `s${++n}`;
        states.set(id, 'ready');
        return { id, providerId: o.providerId, cwd: o.cwd, state: 'ready' } as unknown as SessionInfo;
      },
      async closeSession(id: string) { states.set(id, 'closed'); },
      getSession(id: string) { const state = states.get(id); return state ? ({ id, state } as unknown as SessionInfo) : undefined; },
    } as unknown as AgentRuntime;
    return { rt, seen, states, failNext: (v: boolean) => { fail = v; } };
  }

  it('puts the lease key in the session\'s environment and the chat in the lease', async () => {
    const f = fakeRuntime();
    const p = new GidPool({ newKey: () => 'sk-test-0000-key' });
    const rt = leaseSessions(f.rt, p);
    const info = await rt.createSession({ providerId: 'codex', cwd: '/w', env: { APPUBOT_THREAD_ID: 't1', APPUBOT_BOT_ID: 'b1' } });
    expect(f.seen[0]!.env).toEqual({ APPUBOT_THREAD_ID: 't1', APPUBOT_BOT_ID: 'b1', [NET_LEASE_ENV]: 'sk-test-0000-key' });
    expect(p.get('labib-n00')).toMatchObject({ threadId: 't1', botId: 'b1', providerId: 'codex', sessionId: info.id, open: true });
    await rt.closeSession(info.id);
    expect(p.get('labib-n00')?.open).toBe(false);
  });

  it('gives a session level 2\'s trust only while the egress\'s certificate is there (§3.2)', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'nh-ca-'));
    try {
      const f = fakeRuntime();
      const rt = leaseSessions(f.rt, new GidPool({ newKey: () => 'sk-test-0000-key' }), undefined, netTrust(dir));
      await rt.createSession({ providerId: 'codex', cwd: '/w', env: { APPUBOT_THREAD_ID: 't1', APPUBOT_BOT_ID: 'b1' } });
      expect(f.seen[0]!.env).toEqual({ APPUBOT_THREAD_ID: 't1', APPUBOT_BOT_ID: 'b1', [NET_LEASE_ENV]: 'sk-test-0000-key' });
      writeFileSync(join(dir, 'bundle.pem'), '-----BEGIN CERTIFICATE-----\n');
      await rt.createSession({ providerId: 'codex', cwd: '/w', env: { APPUBOT_THREAD_ID: 't2', APPUBOT_BOT_ID: 'b1', GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'user.name', GIT_CONFIG_VALUE_0: 'bot' } });
      const env = f.seen[1]!.env!;
      expect(env).toMatchObject({ SSL_CERT_FILE: join(dir, 'bundle.pem'), GIT_SSL_CAINFO: join(dir, 'bundle.pem'), NODE_EXTRA_CA_CERTS: join(dir, 'ca.pem'), GIT_CONFIG_KEY_0: 'user.name', GIT_CONFIG_COUNT: '3' });
      expect(env.GIT_CONFIG_KEY_1).toBe('url.https://github.com/.insteadOf');
      expect(env[NET_LEASE_ENV]).toBe('sk-test-0000-key');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('closes the lease when the session fails to start, or ends on its own', async () => {
    const f = fakeRuntime();
    const p = new GidPool();
    const rt = leaseSessions(f.rt, p);
    f.failNext(true);
    await expect(rt.createSession({ providerId: 'codex', cwd: '/w' })).rejects.toThrow('no agent');
    expect(p.get('labib-n00')?.open).toBe(false);
    f.failNext(false);
    const info = await rt.createSession({ providerId: 'codex', cwd: '/w', env: { APPUBOT_THREAD_ID: 't1', APPUBOT_BOT_ID: 'b1' } });
    expect(p.get('labib-n01')?.open).toBe(true);
    f.states.set(info.id, 'closed');
    rt.sweepSessions();
    expect(p.get('labib-n01')?.open).toBe(false);
  });

  it('leases nothing while the hold is not on yet: the session runs as before the hold', async () => {
    const f = fakeRuntime();
    const p = new GidPool();
    let on = false;
    const rt = leaseSessions(f.rt, p, undefined, undefined, () => on);
    await rt.createSession({ providerId: 'codex', cwd: '/w', env: { APPUBOT_THREAD_ID: 't1', APPUBOT_BOT_ID: 'b1' } });
    expect(f.seen[0]!.env).toEqual({ APPUBOT_THREAD_ID: 't1', APPUBOT_BOT_ID: 'b1' });
    expect(p.get('labib-n00')).toBeUndefined();
    on = true;
    await rt.createSession({ providerId: 'codex', cwd: '/w', env: { APPUBOT_THREAD_ID: 't2', APPUBOT_BOT_ID: 'b1' } });
    expect(f.seen[1]!.env).toHaveProperty(NET_LEASE_ENV);
    expect(p.get('labib-n00')).toMatchObject({ threadId: 't2', open: true });
  });

  it('a session handed back still up keeps its own group and the new lease closes at once', async () => {
    const f = fakeRuntime();
    const p = new GidPool();
    const rt = leaseSessions(f.rt, p);
    const first = await rt.createSession({ providerId: 'codex', cwd: '/w', env: { APPUBOT_THREAD_ID: 't1', APPUBOT_BOT_ID: 'b1' } });
    const again = await rt.createSession({ providerId: 'codex', cwd: '/w', resumeSessionId: first.id, env: { APPUBOT_THREAD_ID: 't1', APPUBOT_BOT_ID: 'b1' } });
    expect(again.id).toBe(first.id);
    expect(p.get('labib-n00')?.open).toBe(true);
    expect(p.get('labib-n01')?.open).toBe(false);
    expect(p.forThread('t1').map((l) => l.gid)).toEqual(['labib-n00']);
  });
});

describe('which chat a held request\'s card goes to', () => {
  const lease = (over: Partial<NetLease> = {}): NetLease => ({ gid: 'labib-n07', key: 'k', threadId: 't1', botId: 'b1', providerId: 'codex', open: false, since: 0, ...over });
  const threads = [{ id: 't1', botId: 'b1', createdAt: 1 }, { id: 't2', botId: 'b1', createdAt: 5 }, { id: 't3', botId: 'b1', createdAt: 3 }];
  const lookup = (alive: string[], bots = ['b1']) => ({
    thread: (id: string) => threads.find((t) => t.id === id && alive.includes(id)),
    threadsOf: (botId: string) => (bots.includes(botId) ? threads.filter((t) => t.botId === botId && alive.includes(t.id)) : []),
  });

  it('the chat that started the program, while the program lives', () => {
    expect(chatFor(lease(), lookup(['t1', 't2', 't3']))).toEqual({ threadId: 't1', botId: 'b1' });
  });

  it('the bot\'s newest chat when that one was deleted', () => {
    expect(chatFor(lease(), lookup(['t2', 't3']))).toEqual({ threadId: 't2', botId: 'b1' });
  });

  it('none when there is no lease, no chat, or the bot is gone: the request is refused, never sent unseen', () => {
    expect(chatFor(undefined, lookup(['t1']))).toBeNull();
    expect(chatFor(lease({ threadId: undefined }), lookup(['t1']))).toBeNull();
    expect(chatFor(lease(), lookup([]))).toBeNull();
    expect(chatFor(lease(), lookup(['t2'], []))).toBeNull();
  });
});

describe('one-shot tickets', () => {
  it('lets one request through, for the hosts it names, within the minute', () => {
    let now = 0;
    const t = new Tickets(() => now);
    t.give('labib-n07', ['api.github.com']);
    expect(t.take('labib-n08', 'api.github.com')).toBe(false);
    expect(t.take('labib-n07', 'gmail.googleapis.com')).toBe(false);
    expect(t.take('labib-n07', 'api.github.com')).toBe(true);
    expect(t.take('labib-n07', 'api.github.com')).toBe(false);
    t.give('labib-n07', undefined);
    now += TICKET_MS;
    expect(t.take('labib-n07', 'smtp.example.com')).toBe(false);
    t.give('labib-n07', undefined);
    expect(t.take('labib-n07', undefined)).toBe(true);
  });
});

describe('reading the egress\'s hold', () => {
  const ok = { op: 'hold', id: 'h1', gid: 'labib-n07', kind: 'send', action: { app: 'Gmail', verb: 'send', object: 'email' }, rule: 'gmail.send', level: 2 };
  it('takes only the action words both languages have, and plain ids', () => {
    expect(readHold(ok)).toEqual(ok);
    for (const bad of [
      { ...ok, id: 'h 1' }, { ...ok, kind: 'wire' }, { ...ok, level: 3 }, { ...ok, rule: 'Gmail Send' }, { ...ok, action: { app: 'Gmail', verb: 'exfiltrate' } },
      { ...ok, action: { app: 'Gmail', verb: 'send', object: 'secret' } }, { ...ok, action: { app: '', verb: 'send' } }, { ...ok, host: 'a b' }, { ...ok, action: undefined },
    ]) expect(readHold(bad as Record<string, unknown>), JSON.stringify(bad)).toBeNull();
  });
});

describe('the egress socket', () => {
  let dir: string;
  let host: NetHoldHost | undefined;
  const socks: Socket[] = [];
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'nh-')); });
  afterEach(async () => {
    for (const s of socks.splice(0)) s.destroy();
    await host?.stop();
    host = undefined;
    rmSync(dir, { recursive: true, force: true });
  });

  function core(o: { delayMs?: number; threads?: { id: string; botId: string; createdAt: number }[]; ready?: () => boolean } = {}) {
    const pending: OutwardHold[] = [];
    const settled: OutwardSettled[] = [];
    const logs: string[] = [];
    let n = 0;
    const gate = createOutwardGate({ delayMs: () => o.delayMs ?? 60, pending: (h) => pending.push(h), settled: (s) => settled.push(s), newId: () => `out${++n}` });
    const threads = o.threads ?? [{ id: 't1', botId: 'b1', createdAt: 1 }];
    const pool = new GidPool();
    const log = { debug: (m: string) => logs.push(m), info: (m: string) => logs.push(m), warn: (m: string, meta?: unknown) => logs.push(`${m} ${String(meta ?? '')}`), error: (m: string, meta?: unknown) => logs.push(`${m} ${String(meta ?? '')}`) };
    const socketPath = join(dir, 'egress.sock');
    host = startNetHold({ s: { outward: gate, threads: { get: (id) => threads.find((t) => t.id === id), list: ({ botId }) => threads.filter((t) => t.botId === botId) }, bots: { get: (id) => (id === 'b1' ? {} : undefined) } } }, { pool, socketPath, log, live: () => new Set(), ...(o.ready ? { ready: o.ready, pollMs: 20 } : {}) });
    return { gate, pending, settled, logs, pool, socketPath, threads };
  }

  async function egress(path: string) {
    // the server listens as startNetHold returns; a moment for it to bind
    await vi.waitFor(() => new Promise<void>((resolve, reject) => { const s = connect(path); s.once('connect', () => { s.destroy(); resolve(); }); s.once('error', reject); }));
    const sock = connect(path);
    socks.push(sock);
    await new Promise((r) => sock.once('connect', r));
    const got: Record<string, unknown>[] = [];
    let buf = '';
    sock.setEncoding('utf8');
    sock.on('data', (c: string) => {
      buf += c;
      let i: number;
      while ((i = buf.indexOf('\n')) >= 0) { got.push(JSON.parse(buf.slice(0, i))); buf = buf.slice(i + 1); }
    });
    return {
      sock, got,
      send: (m: unknown) => sock.write(`${typeof m === 'string' ? m : JSON.stringify(m)}\n`),
      answer: (id: string) => vi.waitFor(() => { const a = got.find((m) => m.id === id); if (!a) throw new Error(`no answer for ${id}`); return a; }),
    };
  }

  const hold = (id: string, over: Record<string, unknown> = {}) => ({ op: 'hold', id, gid: 'labib-n00', kind: 'send', action: { app: 'Gmail', verb: 'send', object: 'email' }, rule: 'gmail.send', level: 2, host: 'gmail.googleapis.com', ...over });
  const session = (c: ReturnType<typeof core>, threadId = 't1') => c.pool.lease({ threadId, botId: 'b1', providerId: 'codex' });

  it('hold → the same card as a tool call → the countdown ends → go → the egress\'s result settles it', async () => {
    const c = core();
    session(c);
    const e = await egress(c.socketPath);
    e.send(hold('h1'));
    await vi.waitFor(() => expect(c.pending).toHaveLength(1));
    expect(c.pending[0]).toMatchObject({ threadId: 't1', botId: 'b1', kind: 'send', tools: ['net: gmail.send'], labels: ['Gmail · send email'], actions: [{ app: 'Gmail', verb: 'send', object: 'email' }], via: 'network' });
    expect(e.got).toEqual([]);
    expect(await e.answer('h1')).toEqual({ op: 'go', id: 'h1' });
    expect(c.settled).toEqual([]);
    e.send({ op: 'result', id: 'h1', ok: true });
    await vi.waitFor(() => expect(c.settled).toEqual([{ id: 'out1', threadId: 't1', botId: 'b1', kind: 'send', outcome: 'done' }]));
  });

  it('Undo during the countdown: refused as undone, nothing goes', async () => {
    const c = core({ delayMs: 5000 });
    session(c);
    const e = await egress(c.socketPath);
    e.send(hold('h1'));
    await vi.waitFor(() => expect(c.pending).toHaveLength(1));
    expect(c.gate.undo(c.pending[0]!.id, 'phone')).toBe(true);
    expect(await e.answer('h1')).toEqual({ op: 'refuse', id: 'h1', outcome: 'undone' });
    await vi.waitFor(() => expect(c.settled).toEqual([{ id: 'out1', threadId: 't1', botId: 'b1', kind: 'send', outcome: 'undone', by: 'phone' }]));
    expect(e.got.filter((m) => m.op === 'go')).toEqual([]);
  });

  it('the program hangs up during the countdown: it settles stopped by the program, and nothing is answered', async () => {
    const c = core({ delayMs: 5000 });
    session(c);
    const e = await egress(c.socketPath);
    e.send(hold('h1'));
    await vi.waitFor(() => expect(c.pending).toHaveLength(1));
    e.send({ op: 'gone', id: 'h1' });
    await vi.waitFor(() => expect(c.settled).toEqual([{ id: 'out1', threadId: 't1', botId: 'b1', kind: 'send', outcome: 'stopped', by: 'program' }]));
    expect(c.gate.list()).toEqual([]);
    await new Promise((r) => setTimeout(r, 50));
    expect(e.got).toEqual([]);
  });

  it('a request that went and never says how it ended counts as failed', async () => {
    const c = core();
    // a short result timeout: its own server beside the host's
    const { createEgressServer } = await import('../src/netHold');
    session(c);
    const path = join(dir, 'short.sock');
    const server = createEgressServer({ socketPath: path, gate: c.gate, chat: () => ({ threadId: 't1', botId: 'b1' }), tickets: new Tickets(), log: { debug() {}, info() {}, warn() {}, error() {} }, resultTimeoutMs: 80 });
    try {
      const e = await egress(path);
      e.send(hold('h1'));
      expect(await e.answer('h1')).toEqual({ op: 'go', id: 'h1' });
      await vi.waitFor(() => expect(c.settled.map((s) => s.outcome)).toEqual(['failed']));
    } finally {
      await server.stop();
    }
  });

  it('a group with no lease, or one that is not a session\'s, is refused without a card', async () => {
    const c = core();
    const e = await egress(c.socketPath);
    e.send(hold('h1'));
    e.send(hold('h2', { gid: 'labib' }));
    expect(await e.answer('h1')).toEqual({ op: 'refuse', id: 'h1', outcome: 'unattributed' });
    expect(await e.answer('h2')).toEqual({ op: 'refuse', id: 'h2', outcome: 'unattributed' });
    expect(c.pending).toEqual([]);
  });

  it('a background script whose chat was deleted: the card goes to the bot\'s newest chat', async () => {
    const c = core({ threads: [{ id: 't2', botId: 'b1', createdAt: 2 }, { id: 't3', botId: 'b1', createdAt: 9 }] });
    session(c, 't1');
    const e = await egress(c.socketPath);
    e.send(hold('h1'));
    await vi.waitFor(() => expect(c.pending[0]).toMatchObject({ threadId: 't3', botId: 'b1' }));
    expect(await e.answer('h1')).toEqual({ op: 'go', id: 'h1' });
  });

  it('a command that already waited its countdown gives one request a ticket: no second card', async () => {
    const c = core();
    session(c);
    const e = await egress(c.socketPath);
    host!.commandWent('t1', 'gh issue create -t "sk-test-0000" -b hi');
    e.send(hold('h1', { kind: 'post', action: { app: 'GitHub', verb: 'create', object: 'issue', to: 'acme/site' }, rule: 'github.issue.create', host: 'api.github.com' }));
    expect(await e.answer('h1')).toEqual({ op: 'go', id: 'h1' });
    expect(c.pending).toEqual([]);
    // one-shot: the next one waits its own countdown
    e.send(hold('h2', { kind: 'post', action: { app: 'GitHub', verb: 'create', object: 'issue', to: 'acme/site' }, rule: 'github.issue.create', host: 'api.github.com' }));
    await vi.waitFor(() => expect(c.pending).toHaveLength(1));
    // a command that isn't outward, or another chat's, gives none
    host!.commandWent('t1', 'ls -la');
    host!.commandWent('t9', 'curl -d x https://hooks.slack.com/x');
    e.send(hold('h3'));
    await vi.waitFor(() => expect(c.pending).toHaveLength(2));
  });

  it('a ticket for one host doesn\'t let a request to another through', async () => {
    const c = core();
    session(c);
    const e = await egress(c.socketPath);
    host!.commandWent('t1', 'curl -d x https://hooks.slack.com/services/x');
    e.send(hold('h1'));
    await vi.waitFor(() => expect(c.pending).toHaveLength(1));
  });

  it('the core stopping: what is counting down is refused, the socket closes, and the file goes', async () => {
    const c = core({ delayMs: 5000 });
    session(c);
    const e = await egress(c.socketPath);
    e.send(hold('h1'));
    await vi.waitFor(() => expect(c.pending).toHaveLength(1));
    const closed = new Promise((r) => e.sock.once('close', r));
    await host!.stop();
    host = undefined;
    await closed;
    expect(e.got).toEqual([{ op: 'refuse', id: 'h1', outcome: 'stopped' }]);
    expect(c.settled).toEqual([{ id: 'out1', threadId: 't1', botId: 'b1', kind: 'send', outcome: 'stopped', by: 'core' }]);
    await expect(new Promise((resolve, reject) => { const s = connect(c.socketPath); s.once('connect', resolve); s.once('error', reject); })).rejects.toThrow();
  });

  it('the egress going away mid-countdown: nothing of it was sent, it settles stopped', async () => {
    const c = core({ delayMs: 5000 });
    session(c);
    const e = await egress(c.socketPath);
    e.send(hold('h1'));
    await vi.waitFor(() => expect(c.pending).toHaveLength(1));
    e.sock.destroy();
    await vi.waitFor(() => expect(c.settled).toEqual([{ id: 'out1', threadId: 't1', botId: 'b1', kind: 'send', outcome: 'stopped', by: 'egress' }]));
  });

  it('refuses a hold it can\'t read, ignores lines that aren\'t messages, and never lets the egress set the countdown', async () => {
    const c = core();
    session(c);
    const e = await egress(c.socketPath);
    e.send('not json');
    e.send({ op: 'nope' });
    e.send(hold('h1', { action: { app: 'Gmail', verb: 'exfiltrate' } }));
    expect(await e.answer('h1')).toEqual({ op: 'refuse', id: 'h1', outcome: 'invalid' });
    expect(c.pending).toEqual([]);
    e.send(hold('h2', { delayMs: 1, leftMs: 0, threadId: 't9' }));
    await vi.waitFor(() => expect(c.pending).toHaveLength(1));
    expect(c.pending[0]).toMatchObject({ threadId: 't1', delayMs: 60 });
  });

  it('writes no request data in its log: no path parts, labels, tokens or hosts', async () => {
    const c = core();
    session(c);
    const e = await egress(c.socketPath);
    e.send(hold('h1', { kind: 'post', action: { app: 'GitHub', verb: 'create', object: 'issue', to: 'acme-sk-test-0000' }, rule: 'github.issue.create', host: 'api.github.com' }));
    await e.answer('h1');
    e.send({ op: 'result', id: 'h1', ok: true });
    e.send(hold('h2', { gid: 'labib-n05', action: { app: 'SMTP', verb: 'send', object: 'email', to: 'mail.secret-host.example' }, rule: 'smtp', level: 1, host: 'mail.secret-host.example' }));
    await e.answer('h2');
    e.send('{"op":"hold","id":"h3","token":"sk-test-0000"');
    await vi.waitFor(() => expect(c.logs.some((l) => l.includes('went'))).toBe(true));
    const all = c.logs.join('\n');
    for (const secret of ['sk-test', 'acme', 'secret-host', 'create issue', 'api.github.com']) expect(all, secret).not.toContain(secret);
    expect(all).toContain('github.issue.create');
  });
});

describe('a network check that passes after the core started', () => {
  it('opens the egress socket then, and says so in the log', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'nh-late-'));
    const ready = join(dir, 'net-ready');
    const socketPath = join(dir, 'egress.sock');
    const logs: string[] = [];
    const log = { debug: (m: string) => logs.push(m), info: (m: string) => logs.push(m), warn: (m: string) => logs.push(m), error: (m: string) => logs.push(m) };
    const gate = createOutwardGate({ delayMs: () => 60, pending: () => undefined, settled: () => undefined, newId: () => 'out1' });
    const host = startNetHold({ s: { outward: gate, threads: { get: () => undefined, list: () => [] }, bots: { get: () => undefined } } }, { pool: new GidPool(), socketPath, log, live: () => new Set(), ready: readyFile(ready), pollMs: 20 });
    try {
      expect(host.on()).toBe(false);
      await new Promise((r) => setTimeout(r, 80));
      expect(existsSync(socketPath)).toBe(false);
      expect(logs.join('\n')).toMatch(/net hold: off for now/);
      writeFileSync(ready, '');
      await vi.waitFor(() => expect(existsSync(socketPath)).toBe(true));
      expect(host.on()).toBe(true);
      await vi.waitFor(() => expect(logs.join('\n')).toMatch(/net hold: on now: the computer's network check passed after the core started/));
    } finally {
      await host.stop();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('waits briefly for boot-time net-starting before creating a session, then holds it once net-ready appears', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'nh-boot-'));
    const ready = join(dir, 'net-ready');
    const starting = join(dir, 'net-starting');
    const socketPath = join(dir, 'egress.sock');
    writeFileSync(starting, '');
    const logs: string[] = [];
    const log = { debug: (m: string) => logs.push(m), info: (m: string) => logs.push(m), warn: (m: string) => logs.push(m), error: (m: string) => logs.push(m) };
    const gate = createOutwardGate({ delayMs: () => 60, pending: () => undefined, settled: () => undefined, newId: () => 'out1' });
    const pool = new GidPool({ newKey: () => 'sk-boot-key' });
    const host = startNetHold(
      { s: { outward: gate, threads: { get: () => undefined, list: () => [] }, bots: { get: () => undefined } } },
      { pool, socketPath, log, live: () => new Set(), ready: readyFile(ready), starting: readyFile(starting), pollMs: 5_000, bootPollMs: 15 },
    );
    const seen: CreateSessionOptions[] = [];
    const rt = leaseSessions(
      {
        async createSession(o: CreateSessionOptions) { seen.push(o); return { id: 's1', providerId: o.providerId, cwd: o.cwd, state: 'ready' } as unknown as SessionInfo; },
        async closeSession() {},
        getSession() { return undefined; },
      } as unknown as AgentRuntime,
      pool, undefined, undefined, () => host.on(), () => host.waitReady(),
    );
    try {
      expect(host.on()).toBe(false);
      // Session created while net-starting is present waits until net-ready lands, then gets a network group
      const pending = rt.createSession({ providerId: 'codex', cwd: '/w', env: { APPUBOT_THREAD_ID: 't1', APPUBOT_BOT_ID: 'b1' } });
      await new Promise((r) => setTimeout(r, 30));
      expect(seen).toHaveLength(0);
      writeFileSync(ready, '');
      rmSync(starting, { force: true });
      await pending;
      expect(host.on()).toBe(true);
      expect(seen[0]!.env).toHaveProperty(NET_LEASE_ENV, 'sk-boot-key');
    } finally {
      await host.stop();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('releases waiting sessions immediately if boot-time net-starting ends without net-ready (e.g. runc)', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'nh-boot-off-'));
    const ready = join(dir, 'net-ready');
    const starting = join(dir, 'net-starting');
    const socketPath = join(dir, 'egress.sock');
    writeFileSync(starting, '');
    const log = { debug: () => undefined, info: () => undefined, warn: () => undefined, error: () => undefined };
    const gate = createOutwardGate({ delayMs: () => 60, pending: () => undefined, settled: () => undefined, newId: () => 'out1' });
    const host = startNetHold(
      { s: { outward: gate, threads: { get: () => undefined, list: () => [] }, bots: { get: () => undefined } } },
      { pool: new GidPool(), socketPath, log, live: () => new Set(), ready: readyFile(ready), starting: readyFile(starting), pollMs: 5_000, bootPollMs: 15 },
    );
    try {
      const w = host.waitReady();
      setTimeout(() => rmSync(starting, { force: true }), 25);
      await w;
      expect(host.on()).toBe(false);
    } finally {
      await host.stop();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('the network hold is off unless the computer proved it', () => {
  const env = { LABIB_CLOUD_CONTROL_TOKEN: 'a-control-token-of-sixteen-plus', HOME: '/data/home' };
  const args = ['--data', '/data/core/.labib', '--bots', '/workspace'];

  it('set up only with the agents\' own user, watching the start script\'s net-ready file', () => {
    const dir = mkdtempSync(join(tmpdir(), 'nh-ready-'));
    try {
      const ready = join(dir, 'net-ready');
      // the file need not exist yet: the core watches for it (startNetHold)
      expect(parseConfig(args, { ...env, LABIB_AGENT_USER: 'labib', LABIB_NET_READY: ready }, '/x').netHold).toMatchObject({ socketPath: '/run/labib/egress.sock', readyPath: ready });
      expect(parseConfig(args, { ...env, LABIB_AGENT_USER: 'labib', LABIB_NET_READY: ready, LABIB_NET_HOLD: '0' }, '/x').netHold).toBeUndefined();
      writeFileSync(ready, '');
      expect(parseConfig(args, { ...env, LABIB_NET_READY: ready }, '/x').netHold).toBeUndefined();
      expect(parseConfig(args, { ...env, LABIB_AGENT_USER: 'labib', LABIB_NET_READY: ready, LABIB_EGRESS_SOCKET: '/run/x.sock' }, '/x').netHold).toMatchObject({ socketPath: '/run/x.sock' });
      // the egress runs as labib-net: the socket is given its group, or the egress could not connect and every send would be refused
      expect(parseConfig(args, { ...env, LABIB_AGENT_USER: 'labib', LABIB_NET_READY: ready, LABIB_EGRESS_GROUP: '998' }, '/x').netHold).toEqual({ socketPath: '/run/labib/egress.sock', readyPath: ready, group: 998, caDir: '/run/labib-net' });
      expect(parseConfig(args, { ...env, LABIB_AGENT_USER: 'labib', LABIB_NET_READY: ready, LABIB_NET_CA_DIR: '/run/x' }, '/x').netHold).toMatchObject({ caDir: '/run/x' });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('finds the egress\'s group in the group file', () => {
    const dir = mkdtempSync(join(tmpdir(), 'nh-group-'));
    try {
      const file = join(dir, 'group');
      writeFileSync(file, 'root:x:0:\nlabib:x:1000:\nlabib-net:x:998:\nlabib-n00:x:3000:\n');
      expect(groupId('labib-net', file)).toBe(998);
      expect(groupId('labib-n01', file)).toBeUndefined();
      expect(groupId('labib-net', join(dir, 'none'))).toBeUndefined();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('level 2\'s trust for agent sessions (§3.2, §9.5)', () => {
  it('points every root store the spike found at Labib\'s bundle, Node at the certificate alone', () => {
    const e = netTrustEnv('/run/labib-net');
    for (const k of ['SSL_CERT_FILE', 'CURL_CA_BUNDLE', 'REQUESTS_CA_BUNDLE', 'GIT_SSL_CAINFO', 'PIP_CERT', 'CARGO_HTTP_CAINFO', 'DENO_CERT', 'AWS_CA_BUNDLE']) {
      expect(e[k], k).toBe('/run/labib-net/bundle.pem');
    }
    expect(e.NODE_EXTRA_CA_CERTS).toBe('/run/labib-net/ca.pem');
    expect(e.GIT_CONFIG_COUNT).toBe('2');
    // a nonsense count already there is not built on
    expect(netTrustEnv('/d', { GIT_CONFIG_COUNT: 'x' }).GIT_CONFIG_KEY_0).toBe('url.https://github.com/.insteadOf');
  });

  it('makes git reach GitHub\'s SSH remotes over HTTPS, so a push is told from a fetch', () => {
    const e = netTrustEnv('/run/labib-net', { GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'user.name', GIT_CONFIG_VALUE_0: 'bot' });
    const git = (url: string) => execFileSync('git', ['ls-remote', '--get-url', url], { env: { PATH: process.env.PATH, HOME: tmpdir(), GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'user.name', GIT_CONFIG_VALUE_0: 'bot', ...e }, encoding: 'utf8' }).trim();
    expect(git('git@github.com:acme/site.git')).toBe('https://github.com/acme/site.git');
    expect(git('ssh://git@github.com/acme/site.git')).toBe('https://github.com/acme/site.git');
    // GitLab's and Bitbucket's HTTPS isn't read at level 2, so their SSH is left alone and waits whole (git.ssh)
    expect(git('git@gitlab.com:acme/site.git')).toBe('git@gitlab.com:acme/site.git');
    expect(git('ssh://git@bitbucket.org/acme/site.git')).toBe('ssh://git@bitbucket.org/acme/site.git');
    expect(git('git@git.example.com:acme/site.git')).toBe('git@git.example.com:acme/site.git');
  });
});
