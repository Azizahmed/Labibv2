import { afterEach, describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BotSchema, MessageSchema, ThreadSchema, type Bot, type Message, type Thread } from '@appubot/protocol';
import { Store } from '../store';
import { silentLogger } from '../util';
import { OpLog, type Op } from './ops';
import { localPeer, syncWith, type SyncPeer } from './peer';
import { SyncOps } from './syncOps';

const dirs: string[] = [];
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });
const makeDir = (): string => { const d = mkdtempSync(join(tmpdir(), 'labib-peer-')); dirs.push(d); return d; };
const ticking = (start: number) => { let t = start; return () => t++; };

const T_COMPUTER = 1_800_000_000_000;
/** the cloud's clock: a minute ahead, so its edits made "after" the computer's are later */
const T_CLOUD = T_COMPUTER + 60_000;

interface Copy { dir: string; store: Store; sync: SyncOps; botsRoot: string; now: () => number }

function open(dir: string, now: () => number): Copy {
  const botsRoot = join(dir, 'Labib');
  mkdirSync(botsRoot, { recursive: true });
  const store = new Store(join(dir, 'data'), silentLogger);
  const sync = new SyncOps(join(dir, 'data'), silentLogger, { now, botsRoot, filesDir: join(dir, 'data', 'files') });
  sync.attach(store);
  return { dir, store, sync, botsRoot, now };
}
const copy = (start: number): Copy => open(makeDir(), ticking(start));
/** the same copy after Labib stops and starts again (from what is on disk) */
const restart = (c: Copy): Copy => { c.store.flush(); return open(c.dir, ticking(c.now() + 1_000)); };

function addBot(c: Copy, id: string, extra: Partial<Bot> = {}): Bot {
  const workspace = join(c.botsRoot, id);
  mkdirSync(workspace, { recursive: true });
  const b = BotSchema.parse({ id, slug: id, name: `Agent ${id}`, providerId: 'claude-code', workspace, createdAt: 1, updatedAt: 1, ...extra });
  c.store.bots.update((l) => [...l, b]);
  return b;
}
const botOf = (c: Copy, id: string): Bot | undefined => c.store.bots.get().find((b) => b.id === id);
const thread = (id: string, botId: string): Thread =>
  ThreadSchema.parse({ id, botId, title: `Thread ${id}`, providerId: 'claude-code', cwd: '/x', createdAt: 1, updatedAt: 1 });
const message = (threadId: string, id: string, at: number, text: string): Message =>
  MessageSchema.parse({ id, threadId, role: 'user', parts: [{ type: 'text', text }], status: 'complete', createdAt: at, updatedAt: at });

/** what both copies must agree on: each one's data less what is that machine's own */
function shared(c: Copy) {
  c.store.flush();
  const strip = (o: object, local: string[]) => Object.fromEntries(Object.entries(o).filter(([k, v]) => v !== undefined && !local.includes(k)));
  return {
    bots: c.store.bots.get().map((b) => strip(b, ['workspace', 'folder', 'computerUse'])),
    settings: strip(c.store.settings.get(), ['gateway', 'connect', 'computer', 'launchAtLogin', 'power', 'cloudOnly', 'storage', 'fileAccess', 'voice']),
    threads: c.store.threads.list().map((t) => strip(t, ['acpSessionId', 'cwd', 'status', 'held', 'fallback'])).sort((a, b) => String(a.id).localeCompare(String(b.id))),
    messages: Object.fromEntries(c.store.threads.list().map((t) => [t.id, c.store.threads.getMessages(t.id).map((m) => m.id)])),
    state: c.sync.snapshot(),
  };
}

function edit(c: Copy, id: string, patch: Partial<Bot>): void {
  c.store.bots.update((l) => l.map((b) => (b.id === id ? { ...b, ...patch } : b)));
}

describe('two copies syncing', () => {
  it('end up the same after edits on both sides: agents, settings, chats, memory and folder files', async () => {
    const computer = copy(T_COMPUTER);
    const cloud = copy(T_CLOUD);

    const writer = addBot(computer, 'writer', { job: 'Writer' });
    writeFileSync(join(writer.workspace, 'MEMORY.md'), '# Memory - Writer\n\n- [2026-12-01] Likes tea\n');
    mkdirSync(join(writer.workspace, 'notes'));
    writeFileSync(join(writer.workspace, 'notes', 'plan.md'), 'step one\n');
    computer.store.settings.update((s) => ({ ...s, theme: 'dark', launchAtLogin: false }));
    computer.store.threads.put(thread('t1', 'writer'));
    computer.store.threads.getMessages('t1').push(message('t1', 'm1', 10, 'hello'), message('t1', 'm2', 20, 'hi'));
    computer.sync.scanAgent(writer);

    const ledger = addBot(cloud, 'ledger', { job: 'Bookkeeper' });
    writeFileSync(join(ledger.workspace, 'sheet.csv'), 'a,b\n1,2\n');
    cloud.sync.scanAgent(ledger);

    const r = await syncWith(computer.sync, localPeer(cloud.sync), { chunk: 4 });
    expect(r.fetched).toBe(1);
    expect(r.given).toBe(1);

    expect(shared(cloud)).toEqual(shared(computer));
    // a machine's own: the computer's start-at-login didn't go to the cloud, and each agent's folder is on its own disk
    expect(cloud.store.settings.get().launchAtLogin).toBe(true);
    const there = botOf(cloud, 'writer')!;
    expect(there.workspace.startsWith(cloud.botsRoot)).toBe(true);
    expect(readFileSync(join(there.workspace, 'MEMORY.md'), 'utf8')).toBe('# Memory - Writer\n\n- [2026-12-01] Likes tea\n');
    expect(readFileSync(join(there.workspace, 'notes', 'plan.md'), 'utf8')).toBe('step one\n');
    expect(cloud.store.threads.getMessages('t1').map((m) => m.parts[0])).toEqual([{ type: 'text', text: 'hello' }, { type: 'text', text: 'hi' }]);
    expect(readFileSync(join(botOf(computer, 'ledger')!.workspace, 'sheet.csv'), 'utf8')).toBe('a,b\n1,2\n');

    // a second round has nothing to do
    const again = await syncWith(computer.sync, localPeer(cloud.sync));
    expect(again).toEqual({ sent: 0, received: 0, fetched: 0, given: 0, missingThere: [] });
  });

  it('after time apart: the latest change wins per field, chats and memory merge, a file changed on both sides keeps both', async () => {
    const computer = copy(T_COMPUTER);
    const cloud = copy(T_CLOUD);
    const writer = addBot(computer, 'writer', { job: 'Writer', name: 'Writer' });
    writeFileSync(join(writer.workspace, 'MEMORY.md'), '# Memory - Writer\n\n- [2026-12-01] Likes tea\n');
    writeFileSync(join(writer.workspace, 'plan.md'), 'v1\n');
    computer.store.threads.put(thread('t1', 'writer'));
    computer.sync.scanAgent(writer);
    await syncWith(computer.sync, localPeer(cloud.sync));

    // apart: both edit
    edit(computer, 'writer', { job: 'Computer job', name: 'Writer (computer)' });
    computer.store.threads.getMessages('t1').push(message('t1', 'from-computer', 100, 'sent on the computer'));
    // as BotsService writes it: the file, then the change
    const remember = (c: Copy, b: Bot, text: string) => { writeFileSync(join(b.workspace, 'MEMORY.md'), text); c.sync.memoryChanged(b.id, text); };
    remember(computer, writer, '# Memory - Writer\n\n- [2026-12-01] Likes tea\n- [2026-12-07] Has a cat\n');
    writeFileSync(join(writer.workspace, 'plan.md'), 'computer v2\n');
    computer.sync.scanAgent(writer);

    const cloudWriter = botOf(cloud, 'writer')!;
    edit(cloud, 'writer', { job: 'Cloud job' }); // later (the cloud's clock is ahead): wins
    cloud.store.threads.getMessages('t1').push(message('t1', 'from-phone', 200, 'sent from the phone'));
    cloud.store.threads.scheduleSave('t1');
    remember(cloud, cloudWriter, '# Memory - Writer\n\n- [2026-12-01] Likes tea\n- [2026-12-08] Lives in Riyadh\n');
    writeFileSync(join(cloudWriter.workspace, 'plan.md'), 'cloud v2\n');
    cloud.sync.scanAgent(cloudWriter);

    await syncWith(computer.sync, localPeer(cloud.sync));
    // the "(other copy)" a copy kept is a new file: the next round takes it across
    computer.sync.scanAgent(botOf(computer, 'writer')!);
    cloud.sync.scanAgent(botOf(cloud, 'writer')!);
    await syncWith(computer.sync, localPeer(cloud.sync));

    for (const c of [computer, cloud]) {
      const b = botOf(c, 'writer')!;
      expect(b.job).toBe('Cloud job');
      expect(b.name).toBe('Writer (computer)'); // only the computer changed the name
      expect(c.store.threads.getMessages('t1').map((m) => m.id)).toEqual(['from-computer', 'from-phone']);
      const memory = readFileSync(join(b.workspace, 'MEMORY.md'), 'utf8');
      expect(memory).toContain('Has a cat');
      expect(memory).toContain('Lives in Riyadh');
      // the cloud's edit came later: it is plan.md; the computer's is kept beside it, on both copies
      expect(readFileSync(join(b.workspace, 'plan.md'), 'utf8')).toBe('cloud v2\n');
      expect(readFileSync(join(b.workspace, 'plan (other copy).md'), 'utf8')).toBe('computer v2\n');
    }
    expect(shared(cloud)).toEqual(shared(computer));
  });

  it('chats made apart, in another order on each copy: once swapped, both are quiet', async () => {
    const computer = copy(T_COMPUTER);
    const cloud = copy(T_CLOUD);
    for (const id of ['c1', 'c2']) computer.store.threads.put(thread(id, 'b'));
    for (const id of ['d1', 'd2']) cloud.store.threads.put(thread(id, 'b'));
    for (let i = 0; i < 2; i++) { computer.store.flush(); cloud.store.flush(); await syncWith(computer.sync, localPeer(cloud.sync)); }
    const sizes = () => [computer.sync.oplog.size, cloud.sync.oplog.size];
    const settled = sizes();
    // each copy's own list keeps its order, which is no change to tell the other of
    for (let i = 0; i < 3; i++) {
      computer.store.threads.put({ ...computer.store.threads.get('c1')! });
      cloud.store.threads.put({ ...cloud.store.threads.get('d1')! });
      computer.store.flush(); cloud.store.flush();
      await syncWith(computer.sync, localPeer(cloud.sync));
    }
    expect(sizes()).toEqual(settled);
    expect(shared(computer)).toEqual(shared(cloud));
  });

  it('a chat\'s place that an earlier version logged is left as it is', () => {
    const c = copy(T_COMPUTER);
    c.store.threads.put(thread('t1', 'b'));
    c.store.flush();
    c.sync.oplog.append([{ h: '0zzzzzzzz-0000-othercopy0', c: 'threads', k: 't1', f: '#pos', v: 7 }]);
    const size = c.sync.oplog.size;
    const again = restart(c);
    again.store.threads.put({ ...again.store.threads.get('t1')! });
    again.store.flush();
    expect(again.sync.oplog.size).toBe(size);
  });

  it('an agent whose memory and files come a page before the agent itself still gets them', async () => {
    const computer = copy(T_COMPUTER);
    const cloud = copy(T_CLOUD);
    const writer = addBot(computer, 'writer');
    writeFileSync(join(writer.workspace, 'MEMORY.md'), '# Memory - Writer\n\n- [2026-12-01] Likes tea\n');
    writeFileSync(join(writer.workspace, 'notes.md'), 'notes');
    // looked at before the agent's record is written: its memory and folder are logged first
    computer.sync.scanAgent(writer);
    await syncWith(computer.sync, localPeer(cloud.sync), { page: 1 });
    const there = botOf(cloud, 'writer')!;
    expect(readFileSync(join(there.workspace, 'MEMORY.md'), 'utf8')).toBe('# Memory - Writer\n\n- [2026-12-01] Likes tea\n');
    expect(readFileSync(join(there.workspace, 'notes.md'), 'utf8')).toBe('notes');
  });

  it('an edit made after the other copy\'s (not at the same time) just replaces the file', async () => {
    const computer = copy(T_COMPUTER);
    const cloud = copy(T_CLOUD);
    const writer = addBot(computer, 'writer');
    writeFileSync(join(writer.workspace, 'plan.md'), 'v1\n');
    computer.sync.scanAgent(writer);
    await syncWith(computer.sync, localPeer(cloud.sync));
    const there = botOf(cloud, 'writer')!;
    writeFileSync(join(there.workspace, 'plan.md'), 'v2 from the cloud\n');
    cloud.sync.scanAgent(there);
    await syncWith(computer.sync, localPeer(cloud.sync));
    expect(readFileSync(join(writer.workspace, 'plan.md'), 'utf8')).toBe('v2 from the cloud\n');
    expect(existsSync(join(writer.workspace, 'plan (other copy).md'))).toBe(false);
  });

  it('a file edited several times between two rounds replaces the other copy\'s, with no "(other copy)" kept', async () => {
    const computer = copy(T_COMPUTER);
    const cloud = copy(T_CLOUD);
    const writer = addBot(computer, 'writer');
    const plan = join(writer.workspace, 'plan.md');
    writeFileSync(plan, 'v1\n');
    computer.sync.scanAgent(writer);
    await syncWith(computer.sync, localPeer(cloud.sync));
    const there = join(botOf(cloud, 'writer')!.workspace, 'plan.md');

    for (const v of ['v2 longer\n', 'v3 longer still\n']) { writeFileSync(plan, v); computer.sync.scanAgent(writer); }
    await syncWith(computer.sync, localPeer(cloud.sync));
    expect(readFileSync(there, 'utf8')).toBe('v3 longer still\n');
    expect(existsSync(there.replace('plan.md', 'plan (other copy).md'))).toBe(false);

    // and the other way, twice, on top of what came
    for (const v of ['cloud v4, longer\n', 'cloud v5, longer again\n']) { writeFileSync(there, v); cloud.sync.scanAgent(botOf(cloud, 'writer')!); }
    await syncWith(computer.sync, localPeer(cloud.sync));
    expect(readFileSync(plan, 'utf8')).toBe('cloud v5, longer again\n');
    expect(existsSync(plan.replace('plan.md', 'plan (other copy).md'))).toBe(false);
  });

  it('a file edited several times on both sides at once still keeps both', async () => {
    const computer = copy(T_COMPUTER);
    const cloud = copy(T_CLOUD);
    const writer = addBot(computer, 'writer');
    const plan = join(writer.workspace, 'plan.md');
    writeFileSync(plan, 'v1\n');
    computer.sync.scanAgent(writer);
    await syncWith(computer.sync, localPeer(cloud.sync));
    const there = join(botOf(cloud, 'writer')!.workspace, 'plan.md');
    for (const v of ['computer two\n', 'computer three\n']) { writeFileSync(plan, v); computer.sync.scanAgent(writer); }
    for (const v of ['the cloud\'s two\n', 'the cloud\'s three\n']) { writeFileSync(there, v); cloud.sync.scanAgent(botOf(cloud, 'writer')!); }
    await syncWith(computer.sync, localPeer(cloud.sync));
    expect(readFileSync(plan, 'utf8')).toBe('the cloud\'s three\n');
    expect(readFileSync(plan.replace('plan.md', 'plan (other copy).md'), 'utf8')).toBe('computer three\n');
    expect(existsSync(there.replace('plan.md', 'plan (other copy).md'))).toBe(false); // it comes with the next round, once
  });

  it('deletes reach the other copy: an agent, a thread, a message, a file', async () => {
    const computer = copy(T_COMPUTER);
    const cloud = copy(T_CLOUD);
    const writer = addBot(computer, 'writer');
    addBot(computer, 'helper');
    writeFileSync(join(writer.workspace, 'old.md'), 'old');
    computer.store.threads.put(thread('t1', 'writer'));
    computer.store.threads.put(thread('t2', 'writer'));
    computer.store.threads.getMessages('t1').push(message('t1', 'keep', 1, 'keep'), message('t1', 'drop', 2, 'drop'));
    computer.sync.scanAgent(writer);
    await syncWith(computer.sync, localPeer(cloud.sync));
    expect(existsSync(join(botOf(cloud, 'writer')!.workspace, 'old.md'))).toBe(true);

    computer.store.bots.update((l) => l.filter((b) => b.id !== 'helper'));
    computer.store.threads.delete('t2');
    computer.store.threads.removeMessage('t1', 'drop');
    rmSync(join(writer.workspace, 'old.md'));
    computer.sync.scanAgent(writer);
    await syncWith(computer.sync, localPeer(cloud.sync));

    expect(botOf(cloud, 'helper')).toBeUndefined();
    expect(cloud.store.threads.get('t2')).toBeUndefined();
    expect(cloud.store.threads.getMessages('t1').map((m) => m.id)).toEqual(['keep']);
    expect(existsSync(join(botOf(cloud, 'writer')!.workspace, 'old.md'))).toBe(false);
  });

  it('what one copy deleted stays deleted when the other, apart, changed it later: never half of it comes back', async () => {
    const computer = copy(T_COMPUTER);
    let cloud = copy(T_CLOUD);
    addBot(computer, 'writer', { job: 'Writer' });
    computer.store.threads.put(thread('t1', 'writer'));
    await syncWith(computer.sync, localPeer(cloud.sync));
    computer.store.bots.update((l) => l.filter((b) => b.id !== 'writer'));
    computer.store.threads.delete('t1');
    edit(cloud, 'writer', { job: 'Cloud job' }); // later than the delete
    cloud.store.threads.put({ ...cloud.store.threads.get('t1')!, title: 'Renamed' });
    await syncWith(computer.sync, localPeer(cloud.sync));
    for (const c of [computer, cloud]) {
      expect(c.store.bots.get()).toEqual([]);
      expect(c.store.threads.list()).toEqual([]);
    }
    // nor after the logs are compacted and it is changed once more by a copy that hadn't heard
    cloud.sync.compact();
    cloud = restart(cloud);
    expect(cloud.store.bots.get()).toEqual([]);
    expect(cloud.sync.snapshot().bots).toEqual([]);
    // made again, it is whole
    addBot(computer, 'writer', { job: 'New' });
    await syncWith(computer.sync, localPeer(cloud.sync));
    expect(botOf(cloud, 'writer')).toMatchObject({ id: 'writer', name: 'Agent writer', job: 'New' });
  });

  it('a round cut short while sending is finished by the next one, after a restart', async () => {
    const computer = copy(T_COMPUTER);
    let cloud = copy(T_CLOUD);
    const writer = addBot(computer, 'writer');
    computer.store.threads.put(thread('t1', 'writer'));
    for (let i = 0; i < 30; i++) computer.store.threads.getMessages('t1').push(message('t1', `m${i}`, i, `message ${i}`));
    computer.sync.scanAgent(writer);

    // the connection drops after the second page
    let pages = 0;
    const real = localPeer(cloud.sync);
    const flaky: SyncPeer = { ...real, receive: async (ops) => { if (++pages > 2) throw new Error('connection lost'); return real.receive(ops); } };
    await expect(syncWith(computer.sync, flaky, { page: 5 })).rejects.toThrow('connection lost');

    cloud = restart(cloud);
    await syncWith(computer.sync, localPeer(cloud.sync), { page: 5 });
    expect(shared(cloud)).toEqual(shared(computer));
    expect(cloud.store.threads.getMessages('t1')).toHaveLength(30);
  });

  it('a crash after the store was written but before the log was finishes on the next round', async () => {
    const computer = copy(T_COMPUTER);
    let cloud = copy(T_CLOUD);
    addBot(computer, 'writer', { job: 'Writer' });
    await syncWith(computer.sync, localPeer(cloud.sync));

    edit(computer, 'writer', { job: 'Editor' });
    const append = cloud.sync.oplog.append.bind(cloud.sync.oplog);
    cloud.sync.oplog.append = () => { throw new Error('disk full'); };
    await expect(syncWith(computer.sync, localPeer(cloud.sync))).rejects.toThrow('disk full');
    cloud.sync.oplog.append = append;

    cloud = restart(cloud);
    await syncWith(computer.sync, localPeer(cloud.sync));
    expect(botOf(cloud, 'writer')!.job).toBe('Editor');
    expect(shared(cloud)).toEqual(shared(computer));
  });

  it('a file whose bytes hadn\'t come yet is still waited for after a restart, not taken for deleted', async () => {
    const computer = copy(T_COMPUTER);
    let cloud = copy(T_CLOUD);
    const writer = addBot(computer, 'writer');
    writeFileSync(join(writer.workspace, 'big.txt'), 'x'.repeat(1000));
    computer.sync.scanAgent(writer);

    // the operations go over, then the connection drops before any bytes do
    const real = localPeer(computer.sync);
    computer.sync.settle();
    const ops = computer.sync.oplog.missing({}, 10_000).ops;
    await localPeer(cloud.sync).receive(ops);
    expect(cloud.sync.wanted()).toHaveLength(1);

    cloud = restart(cloud);
    expect(cloud.sync.wanted()).toHaveLength(1);
    // the restart's look at the folder didn't log the missing file as deleted
    await syncWith(cloud.sync, real);
    expect(readFileSync(join(botOf(cloud, 'writer')!.workspace, 'big.txt'), 'utf8')).toBe('x'.repeat(1000));
    expect(existsSync(join(writer.workspace, 'big.txt'))).toBe(true);
    expect(shared(cloud)).toEqual(shared(computer));
  });

  it('a changed file whose new bytes hadn\'t come yet doesn\'t go back as an edit of this copy\'s', async () => {
    const computer = copy(T_COMPUTER);
    const cloud = copy(T_CLOUD);
    const writer = addBot(computer, 'writer');
    const plan = join(writer.workspace, 'plan.md');
    writeFileSync(plan, 'v1\n');
    computer.sync.scanAgent(writer);
    await syncWith(computer.sync, localPeer(cloud.sync));
    const there = botOf(cloud, 'writer')!;

    writeFileSync(plan, 'v2, longer\n');
    computer.sync.scanAgent(writer);
    // the operations go over, the bytes don't; then an agent's turn ends on the cloud computer
    await localPeer(cloud.sync).receive(computer.sync.oplog.missing(cloud.sync.vector(), 10_000).ops);
    cloud.sync.scanAgent(there);
    await syncWith(computer.sync, localPeer(cloud.sync));
    expect(readFileSync(plan, 'utf8')).toBe('v2, longer\n');
    expect(readFileSync(join(there.workspace, 'plan.md'), 'utf8')).toBe('v2, longer\n');
    expect(existsSync(join(there.workspace, 'plan (other copy).md'))).toBe(false);
  });

  it('a page never ends inside a record, so a round cut between two leaves no half of an agent or a routine', async () => {
    const computer = copy(T_COMPUTER);
    const cloud = copy(T_CLOUD);
    addBot(computer, 'b1', { slug: 'the-writer', name: 'Writer', job: 'Writes' });
    computer.store.routines.update((l) => [...l, { id: 'r1', botId: 'b1', name: 'Brief', prompt: 'brief me', schedule: '0 9 * * *', enabled: true, createdAt: 1, updatedAt: 1 } as never]);
    computer.sync.settle();
    const routine = computer.store.routines.get()[0]!;

    // the smallest pages there are, looked at after each one (where a dropped line would leave the other copy)
    for (let more = true; more;) {
      const page = computer.sync.oplog.missing(cloud.sync.vector(), 1);
      cloud.sync.receive(page.ops);
      more = page.more;
      for (const b of cloud.store.bots.get()) {
        expect(b).toMatchObject({ slug: 'the-writer', name: 'Writer', job: 'Writes', providerId: 'claude-code' });
        expect(b.workspace).toBe(join(cloud.botsRoot, 'the-writer'));
      }
      for (const r of cloud.store.routines.get()) expect(r).toEqual(routine);
    }
    expect([cloud.store.bots.get().length, cloud.store.routines.get().length]).toEqual([1, 1]);
  });

  it('nothing is taken in when what is still to come can\'t be noted: a restart would forget it, and delete it there', async () => {
    const computer = copy(T_COMPUTER);
    const cloud = copy(T_CLOUD);
    const writer = addBot(computer, 'writer');
    writeFileSync(join(writer.workspace, 'plan.md'), 'the only one\n');
    computer.sync.scanAgent(writer);
    computer.sync.settle();

    const note = join(cloud.dir, 'data', 'sync', 'pending.json');
    mkdirSync(note, { recursive: true }); // it can't be written
    expect(() => cloud.sync.receive(computer.sync.oplog.missing({}, 10_000).ops)).toThrow();
    rmSync(note, { recursive: true });

    const again = restart(cloud);
    await syncWith(again.sync, localPeer(computer.sync));
    computer.sync.scanAgent(writer);
    expect(readFileSync(join(writer.workspace, 'plan.md'), 'utf8')).toBe('the only one\n');
    expect(readFileSync(join(botOf(again, 'writer')!.workspace, 'plan.md'), 'utf8')).toBe('the only one\n');
  });

  it('never writes outside an agent\'s folder, whatever path the other copy names', () => {
    const cloud = copy(T_CLOUD);
    const b = addBot(cloud, 'writer');
    cloud.store.flush();
    const bad: Op[] = ['../evil.txt', '/etc/evil', 'C:/evil', 'a/../../evil', 'a\\..\\evil'].map((f, i) => ({
      h: `zzzzzzzz${i}-0000-othercopy0`, c: 'folder', k: 'writer', f, v: { sha256: 'a'.repeat(64), size: 1, mtime: 1 },
    }));
    cloud.sync.receive(bad);
    expect(cloud.sync.wanted()).toEqual([]);
    expect(existsSync(join(b.workspace, '..', 'evil.txt'))).toBe(false);
  });
});

describe('compaction', () => {
  it('keeps only what builds the state, and the state stays the same', () => {
    const c = copy(T_COMPUTER);
    addBot(c, 'writer');
    for (let i = 0; i < 1_100; i++) { edit(c, 'writer', { job: `job ${i}` }); c.store.flush(); }
    const before = c.sync.snapshot();
    expect(c.sync.oplog.size).toBeGreaterThan(1_100);
    const again = restart(c);
    expect(again.sync.oplog.size).toBeLessThan(100);
    expect(again.sync.snapshot()).toEqual(before);
    expect(new OpLog(join(c.dir, 'data', 'sync', 'ops.jsonl')).read()).toHaveLength(again.sync.oplog.size);
  }, 60_000);
});
