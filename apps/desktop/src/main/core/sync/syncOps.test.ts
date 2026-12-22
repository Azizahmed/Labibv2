import { afterEach, describe, expect, it } from 'vitest';
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BotSchema, MessageSchema, ThreadSchema, type Bot, type Message, type Thread } from '@appubot/protocol';
import { Store } from '../store';
import { silentLogger } from '../util';
import { Hlc, decodeHlc, encodeHlc } from './hlc';
import { OpLog, OpState, type Op } from './ops';
import { THREAD_LOCAL, SyncOps } from './syncOps';
import { memoryLines, memoryText } from './trackers';

const dirs: string[] = [];
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });
const makeDir = (): string => { const d = mkdtempSync(join(tmpdir(), 'labib-sync-')); dirs.push(d); return d; };

/** a clock that moves on 1 ms per call, so stamps never depend on how fast the test runs */
const ticking = (start = 1_800_000_000_000) => { let t = start; return () => t++; };

const bot = (id: string, workspace: string, extra: Partial<Bot> = {}): Bot =>
  BotSchema.parse({ id, slug: id, name: `Agent ${id}`, providerId: 'claude-code', workspace, createdAt: 1, updatedAt: 1, ...extra });
const thread = (id: string, botId: string): Thread =>
  ThreadSchema.parse({ id, botId, title: `Thread ${id}`, providerId: 'claude-code', cwd: '/tmp', createdAt: 1, updatedAt: 1 });
const message = (threadId: string, i: number, text: string, status: Message['status'] = 'complete'): Message =>
  MessageSchema.parse({ id: `msg_${i}`, threadId, role: i % 2 ? 'agent' : 'user', parts: [{ type: 'text', text }], status, createdAt: 1000 + i, updatedAt: 1000 + i });

const without = (o: Record<string, unknown>, local: readonly string[]) => Object.fromEntries(Object.entries(o).filter(([k, v]) => v !== undefined && !local.includes(k)));
const plain = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

describe('hlc', () => {
  it('orders stamps by time, then counter, as strings', () => {
    const now = () => 5_000;
    const c = new Hlc('aaaaaaaaaa', now);
    const a = c.tick(), b = c.tick(), d = c.tick();
    expect(a < b && b < d).toBe(true);
    expect(decodeHlc(b)).toEqual({ ms: 5_000, counter: 1, node: 'aaaaaaaaaa' });
    expect(encodeHlc({ ms: 9, counter: 0, node: 'x' }) < encodeHlc({ ms: 10, counter: 0, node: 'x' })).toBe(true);
  });

  it('stamps after a stamp it has seen from a copy whose clock is ahead', () => {
    const c = new Hlc('aaaaaaaaaa', () => 1_000);
    const ahead = encodeHlc({ ms: 90_000, counter: 7, node: 'bbbbbbbbbb' });
    c.see(ahead);
    expect(c.tick() > ahead).toBe(true);
  });
});

describe('operations', () => {
  const ops: Op[] = [
    { h: '000000001-0000-a', c: 'bots', k: 'b1', f: 'name', v: 'One' },
    { h: '000000002-0000-b', c: 'bots', k: 'b1', f: 'name', v: 'Uno' },
    { h: '000000003-0000-a', c: 'bots', k: 'b1', f: 'job', v: 'Writer' },
    { h: '000000004-0000-b', c: 'bots', k: 'b2', f: 'name', v: 'Two' },
    { h: '000000005-0000-a', c: 'bots', k: 'b2', d: 1 },
    { h: '000000006-0000-b', c: 'bots', k: 'b1', f: 'job', d: 1 },
  ];

  it('gives the same state in any order: latest wins per field, a tombstone hides what came before it', () => {
    const states = [ops, [...ops].reverse(), [ops[3]!, ops[0]!, ops[5]!, ops[2]!, ops[4]!, ops[1]!]].map((list) => {
      const s = new OpState();
      for (const op of list) s.apply(op);
      return s.records('bots');
    });
    expect(states[0]).toEqual([{ name: 'Uno' }]);
    expect(states[1]).toEqual(states[0]);
    expect(states[2]).toEqual(states[0]);
  });

  it('brings a record back when it is made again after its tombstone, without its fields from before; a field changed alone doesn\'t', () => {
    const s = new OpState();
    for (const op of ops) s.apply(op);
    s.apply({ h: '000000007-0000-a', c: 'bots', k: 'b2', f: 'job', v: 'Back' });
    expect(s.record('bots', 'b2')).toBeUndefined();
    s.apply({ h: '000000008-0000-a', c: 'bots', k: 'b2', f: 'id', v: 'b2' });
    expect(s.record('bots', 'b2')).toEqual({ id: 'b2', job: 'Back' });
  });

  it('drops a last line cut short and appends after it on a line of its own', () => {
    const path = join(makeDir(), 'ops.jsonl');
    const log = new OpLog(path);
    log.append(ops.slice(0, 2));
    appendFileSync(path, '{"h":"000000003-0000-a","c":"bo');
    const again = new OpLog(path);
    expect(again.read()).toHaveLength(2);
    again.append([ops[2]!]);
    expect(new OpLog(path).read()).toHaveLength(3);
    expect(again.vector.get('a')).toBe('000000003-0000-a');
    expect(again.vector.get('b')).toBe('000000002-0000-b');
  });
});

describe('memory lines', () => {
  const text = '# Memory - Labib\n\nDurable facts.\n\n- [2026-12-01] Likes tea\n- [2026-12-02] Lives in Riyadh\n\n## Pinned\n- [2026-12-03] Speak Arabic\n';

  it('turn back into the same file', () => {
    expect(memoryText(memoryLines(text))).toBe(text);
  });

  it('merges a fact added on each side, keeping both', () => {
    const base = memoryLines(text);
    const here = memoryLines(`${text}- [2026-12-04] Has a cat\n`);
    const there = memoryLines(text.replace('- [2026-12-01] Likes tea\n', '- [2026-12-05] Likes coffee now\n'));
    // the registers each side changed, applied over the base, as latest-wins would
    const merged = new Map(base);
    for (const side of [here, there]) {
      for (const [k, v] of side) if (JSON.stringify(base.get(k)) !== JSON.stringify(v)) merged.set(k, v);
      for (const k of base.keys()) if (!side.has(k)) merged.delete(k);
    }
    const out = memoryText(merged);
    expect(out).toContain('Has a cat');
    expect(out).toContain('Likes coffee now');
    expect(out).not.toContain('Likes tea');
  });
});

describe('SyncOps on a store', () => {
  function setUp() {
    const dataDir = makeDir();
    const ws1 = join(dataDir, 'ws', 'b1');
    const ws2 = join(dataDir, 'ws', 'b2');
    mkdirSync(join(ws1, 'notes'), { recursive: true });
    mkdirSync(ws2, { recursive: true });
    writeFileSync(join(ws1, 'MEMORY.md'), '# Memory - One\n\n- [2026-12-01] Likes tea\n');
    writeFileSync(join(ws1, 'notes', 'plan.md'), 'step one\n');
    writeFileSync(join(ws1, 'CLAUDE.md'), '<!-- Generated by Labib. -->\nmachine instructions\n');
    mkdirSync(join(ws1, 'node_modules', 'x'), { recursive: true });
    writeFileSync(join(ws1, 'node_modules', 'x', 'index.js'), 'scratch');
    const store = new Store(dataDir, silentLogger);
    store.bots.set([bot('b1', ws1, { job: 'Writer' }), bot('b2', ws2)]);
    store.settings.update((s) => ({ ...s, theme: 'dark', launchAtLogin: true }));
    store.threads.put(thread('t1', 'b1'));
    store.threads.getMessages('t1').push(message('t1', 0, 'hello'), message('t1', 1, 'hi there'));
    store.flush();
    return { dataDir, ws1, ws2, store };
  }

  it('logs every write, and replaying the log rebuilds the same data', () => {
    const { dataDir, ws1, store } = setUp();
    const sync = new SyncOps(dataDir, silentLogger, { now: ticking() });
    sync.attach(store);

    // edits after sync is on
    store.bots.update((l) => l.map((b) => (b.id === 'b1' ? { ...b, name: 'Renamed', workspace: '/elsewhere' } : b)));
    store.bots.update((l) => l.filter((b) => b.id !== 'b2'));
    store.settings.update((s) => ({ ...s, theme: 'light', launchAtLogin: false }));
    const msgs = store.threads.getMessages('t1');
    msgs.push(message('t1', 2, 'thinking…', 'streaming'));
    store.threads.scheduleSave('t1');
    store.threads.removeMessage('t1', 'msg_0');
    store.threads.put(thread('t2', 'b1'));
    store.threads.getMessages('t2').push(message('t2', 0, 'second chat'));
    store.threads.scheduleSave('t2');
    store.threads.delete('t2');
    sync.memoryChanged('b1', '# Memory - One\n\n- [2026-12-01] Likes tea\n- [2026-12-06] Has a cat\n');
    store.flush();

    const replayed = new SyncOps(dataDir, silentLogger).snapshot();
    // the store's own data, less what stays on this machine
    expect(replayed.bots).toEqual(plain(store.bots.get()).map((b) => without(b as unknown as Record<string, unknown>, ['workspace', 'folder', 'computerUse'])));
    expect(replayed.settings).toEqual(without(plain(store.settings.get()) as unknown as Record<string, unknown>, ['gateway', 'connect', 'computer', 'launchAtLogin', 'power', 'cloudOnly', 'storage', 'fileAccess', 'voice']));
    expect(replayed.settings?.theme).toBe('light');
    expect(replayed.threads).toEqual(plain(store.threads.list()).map((t) => without(t as unknown as Record<string, unknown>, THREAD_LOCAL)));
    // the settled messages; the reply still being written waits until it settles
    expect(replayed.messages.t1).toEqual(plain(store.threads.getMessages('t1').filter((m) => m.status !== 'streaming')));
    expect(replayed.messages.t2).toBeUndefined();
    expect(replayed.memory.b1).toBe('# Memory - One\n\n- [2026-12-01] Likes tea\n- [2026-12-06] Has a cat\n');
    // the deleted agent's memory and folder go with it
    expect(replayed.memory.b2).toBeUndefined();
    expect(replayed.folder.b2).toBeUndefined();
    // its folder: the user's files, not the memory, Labib's generated instructions or tool scratch
    expect(Object.keys(replayed.folder.b1 ?? {})).toEqual(['notes/plan.md']);
    expect(replayed.folder.b1!['notes/plan.md']!.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(ws1).toBeTruthy();
  });

  it('adds nothing when Labib starts again with nothing changed', () => {
    const { dataDir, store } = setUp();
    new SyncOps(dataDir, silentLogger, { now: ticking() }).attach(store);
    const before = readFileSync(join(dataDir, 'sync', 'ops.jsonl'), 'utf8');
    expect(before.split('\n').length).toBeGreaterThan(20);

    const again = new Store(dataDir, silentLogger);
    const sync = new SyncOps(dataDir, silentLogger, { now: ticking(1_900_000_000_000) });
    sync.attach(again);
    again.bots.set(again.bots.get());
    again.flush();
    expect(readFileSync(join(dataDir, 'sync', 'ops.jsonl'), 'utf8')).toBe(before);
  });

  it('finds what changed while sync was off, and only that', () => {
    const { dataDir, ws1, store } = setUp();
    const first = new SyncOps(dataDir, silentLogger, { now: ticking() });
    first.attach(store);
    const count = first.oplog.size;
    store.flush();

    // sync off: a fresh store with no observer, an edit and a new file in the folder
    const off = new Store(dataDir, silentLogger);
    off.bots.update((l) => l.map((b) => (b.id === 'b2' ? { ...b, job: 'Bookkeeper' } : b)));
    off.flush();
    writeFileSync(join(ws1, 'notes', 'new.md'), 'new');

    const on = new Store(dataDir, silentLogger);
    const sync = new SyncOps(dataDir, silentLogger, { now: ticking(1_900_000_000_000) });
    sync.attach(on);
    const added = new OpLog(join(dataDir, 'sync', 'ops.jsonl')).read().slice(count);
    expect(added.map((o) => [o.c, o.k, o.f])).toEqual([['bots', 'b2', 'job'], ['folder', 'b1', 'notes/new.md']]);
  });

  it('doesn’t take a message’s revision for a change, however it came to be on the message', () => {
    const { dataDir, store } = setUp();
    const sync = new SyncOps(dataDir, silentLogger, { now: ticking() });
    sync.attach(store);
    const theirs = { ...message('t1', 2, 'from the other copy'), id: 'msg_theirs' };
    sync.receive([{ h: encodeHlc({ ms: 1_900_000_000_000, counter: 0, node: 'othercopy0' }), c: 'messages', k: 't1', f: 'msg_theirs', v: theirs }]);
    // the event bus stamps the stored object, which is the one the log's state holds
    for (const m of store.threads.getMessages('t1')) m.rev = (m.rev ?? 0) + 1;
    store.threads.scheduleSave('t1');
    store.flush();
    expect(sync.state.writer('messages', 't1', 'msg_theirs')).toBe('othercopy0');

    const size = sync.oplog.size;
    // and again once the trackers are read from the state anew, as after a restart or a swap
    sync.receive([{ h: encodeHlc({ ms: 1_900_000_000_001, counter: 0, node: 'othercopy0' }), c: 'messages', k: 't1', f: 'msg_more', v: { ...theirs, id: 'msg_more' } }]);
    store.threads.scheduleSave('t1');
    store.flush();
    expect(sync.oplog.size).toBe(size + 1);
    expect(sync.state.writer('messages', 't1', 'msg_theirs')).toBe('othercopy0');
  });

  it('waits for the rest of a chat that a page of changes cut in two, and takes it for no delete meanwhile', () => {
    const { dataDir, store } = setUp();
    const sync = new SyncOps(dataDir, silentLogger, { now: ticking() });
    sync.attach(store);
    const theirs = thread('t9', 'b1');
    const ops = Object.entries(theirs).map(([f, v], i) => ({ h: encodeHlc({ ms: 1_900_000_000_000, counter: i, node: 'othercopy0' }), c: 'threads', k: 't9', f, v }));
    const at = ops.findIndex((o) => o.f === 'providerId');
    const whole = { ...thread('t8', 'b1') };
    // (a third copy's, so that it sorts after the half chat and doesn't hide its rest)
    const other = Object.entries(whole).map(([f, v], i) => ({ h: encodeHlc({ ms: 1_900_000_000_001, counter: i, node: 'othercopy1' }), c: 'threads', k: 't8', f, v }));
    sync.receive([...other, ...ops.slice(0, at)]);
    // the rest of the page is written, the half chat isn't
    expect(store.threads.get('t8')).toBeTruthy();
    expect(store.threads.get('t9')).toBeUndefined();
    store.flush();

    const again = new Store(dataDir, silentLogger);
    const restarted = new SyncOps(dataDir, silentLogger, { now: ticking(1_950_000_000_000) });
    restarted.attach(again);
    expect(restarted.state.live('threads', 't9')).toBeTruthy();
    restarted.receive(ops.slice(at));
    expect(again.threads.get('t9')).toMatchObject({ title: 'Thread t9', providerId: 'claude-code' });
  });

  it('logs nothing of what the disk refused, so that it all comes again', () => {
    const { dataDir, store } = setUp();
    const sync = new SyncOps(dataDir, silentLogger, { now: ticking() });
    sync.attach(store);
    const ops = Object.entries(thread('t9', 'b1')).map(([f, v], i) => ({ h: encodeHlc({ ms: 1_900_000_000_000, counter: i, node: 'othercopy0' }), c: 'threads', k: 't9', f, v }));
    const put = store.threads.put.bind(store.threads);
    store.threads.put = () => { throw Object.assign(new Error('in use by another program'), { code: 'EPERM' }); };
    const size = sync.oplog.size;
    expect(() => sync.receive(ops)).toThrow('in use');
    expect([sync.oplog.size, sync.state.live('threads', 't9')]).toEqual([size, undefined]);
    store.threads.put = put;
    expect(sync.receive(ops)).toBe(ops.length);
    expect(store.threads.get('t9')).toBeTruthy();
  });

  it('takes nothing while the disk is full: a write that failed would look like a delete after a restart', () => {
    const { dataDir, store } = setUp();
    let free = 10_000_000;
    const sync = new SyncOps(dataDir, silentLogger, { now: ticking(), free: () => free });
    sync.attach(store);
    const ops = Object.entries(thread('t9', 'b1')).map(([f, v], i) => ({ h: encodeHlc({ ms: 1_900_000_000_000, counter: i, node: 'othercopy0' }), c: 'threads', k: 't9', f, v }));
    const size = sync.oplog.size;
    expect(() => sync.receive(ops)).toThrow(expect.objectContaining({ code: 'ENOSPC' }));
    expect([sync.oplog.size, store.threads.get('t9')]).toEqual([size, undefined]);
    free = 1e12;
    expect(sync.receive(ops)).toBe(ops.length);
    expect(store.threads.get('t9')).toBeTruthy();
  });

  it('keeps one node id per copy', () => {
    const { dataDir } = setUp();
    const a = new SyncOps(dataDir, silentLogger);
    const b = new SyncOps(dataDir, silentLogger);
    expect(a.node).toBe(b.node);
    expect(a.node).toMatch(/^[0-9a-z]{10}$/);
  });
});
