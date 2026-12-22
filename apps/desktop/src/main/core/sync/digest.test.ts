import { afterEach, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BotSchema, MessageSchema, ThreadSchema, type Bot } from '@appubot/protocol';
import { Store } from '../store';
import { silentLogger } from '../util';
import type { DataRecord, DataSource } from './dataSource';
import { digestOf } from './digest';
import { localPeer, syncWith } from './peer';
import { SyncOps } from './syncOps';

const dirs: string[] = [];
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });
const ticking = (start: number) => { let t = start; return () => t++; };

interface Copy { store: Store; sync: SyncOps; botsRoot: string }
function copy(start = 1_800_000_000_000): Copy {
  const dir = mkdtempSync(join(tmpdir(), 'labib-digest-'));
  dirs.push(dir);
  const botsRoot = join(dir, 'Labib');
  mkdirSync(botsRoot, { recursive: true });
  const store = new Store(join(dir, 'data'), silentLogger);
  const sync = new SyncOps(join(dir, 'data'), silentLogger, { now: ticking(start), botsRoot, filesDir: join(dir, 'data', 'files') });
  sync.attach(store);
  return { store, sync, botsRoot };
}
const pair = () => [copy(), copy(1_800_000_060_000)] as const;
const swap = (a: Copy, b: Copy) => syncWith(a.sync, localPeer(b.sync));

function addBot(c: Copy, id: string): Bot {
  const workspace = join(c.botsRoot, id);
  mkdirSync(workspace, { recursive: true });
  const b = BotSchema.parse({ id, slug: id, name: `Agent ${id}`, providerId: 'claude-code', workspace, createdAt: 1, updatedAt: 1 });
  c.store.bots.update((l) => [...l, b]);
  return b;
}
const chat = (c: Copy, id: string, botId: string, ...said: string[]): void => {
  c.store.threads.put(ThreadSchema.parse({ id, botId, title: id, providerId: 'claude-code', cwd: '/x', createdAt: 1, updatedAt: 1 }));
  c.store.threads.setMessages(id, said.map((text, i) => MessageSchema.parse({ id: `${id}_${i}`, threadId: id, role: 'user', parts: [{ type: 'text', text }], status: 'complete', createdAt: 10 + i, updatedAt: 10 + i })));
};
const file = (b: Bot, name: string, text: string) => writeFileSync(join(b.workspace, name), text);

describe('the digest', () => {
  it('is the same on two copies that hold the same, whatever is each one’s own', async () => {
    const [mac, cloud] = pair();
    const a = addBot(mac, 'writer');
    file(a, 'MEMORY.md', '# Memory\n\n- Likes tea\n');
    file(a, 'plan.md', 'step one\n');
    mac.sync.scanAgent(a);
    chat(mac, 't1', 'writer', 'hello');
    addBot(cloud, 'ledger');
    chat(cloud, 't2', 'ledger', 'numbers');
    mac.store.settings.update((s) => ({ ...s, theme: 'dark', launchAtLogin: false }));
    expect(digestOf(mac.sync).collections).not.toEqual(digestOf(cloud.sync).collections);

    await swap(mac, cloud);
    expect(digestOf(mac.sync)).toEqual(digestOf(cloud.sync));
    expect(digestOf(mac.sync).wanted).toBe(0);
    expect(digestOf(mac.sync).collections.bots!.count).toBe(2);
    expect(digestOf(mac.sync).collections.messages!.count).toBe(2);

    // this computer's own: its settings, a thread's session, a chat's place in the list
    cloud.store.settings.update((s) => ({ ...s, launchAtLogin: true, cloudOnly: true }));
    cloud.store.threads.put({ ...cloud.store.threads.get('t1')!, acpSessionId: 'sess', status: 'running' });
    cloud.store.bots.update((l) => [...l].reverse());
    const [x, y] = [digestOf(mac.sync).collections, digestOf(cloud.sync).collections];
    expect(y.settings).toEqual(x.settings);
    expect(y.threads).toEqual(x.threads);
    expect(y.bots).toEqual(x.bots);
  });

  it('doesn’t depend on the order the operations came in, nor on a log being compacted', async () => {
    const [mac, cloud] = pair();
    const a = addBot(mac, 'writer');
    chat(mac, 't1', 'writer', 'one', 'two');
    const b = addBot(cloud, 'ledger');
    chat(cloud, 't2', 'ledger', 'three');
    mac.sync.scanAgent(a);
    cloud.sync.scanAgent(b);
    mac.sync.settle(); cloud.sync.settle();
    const ours = mac.sync.oplog.missing({}, 10_000).ops;
    const theirs = cloud.sync.oplog.missing({}, 10_000).ops;
    const first = copy(), second = copy();
    first.sync.receive(ours); first.sync.receive(theirs);
    second.sync.receive(theirs); second.sync.receive(ours);
    expect(digestOf(second.sync).collections).toEqual(digestOf(first.sync).collections);

    // a record deleted, and the log made short: neither shows
    second.store.threads.delete('t2');
    second.sync.settle();
    first.sync.receive(second.sync.oplog.missing(first.sync.vector(), 10_000).ops);
    first.sync.compact();
    expect(digestOf(first.sync).collections).toEqual(digestOf(second.sync).collections);
    expect(digestOf(first.sync).collections.threads!.count).toBe(1);
  });

  it('differs when one message differs, or a file', async () => {
    const [mac, cloud] = pair();
    const a = addBot(mac, 'writer');
    file(a, 'plan.md', 'v1');
    mac.sync.scanAgent(a);
    chat(mac, 't1', 'writer', 'hello', 'and this');
    await swap(mac, cloud);
    const before = digestOf(cloud.sync).collections;

    chat(mac, 't1', 'writer', 'hello', 'and that');
    const after = digestOf(mac.sync).collections;
    expect(after.messages!.hash).not.toBe(before.messages!.hash);
    expect(after.messages!.count).toBe(before.messages!.count);
    expect(after.bots).toEqual(before.bots);
    await swap(mac, cloud);
    expect(digestOf(cloud.sync).collections).toEqual(after);
    // the event bus's revision is each copy's own, also stamped on the object the log's state holds
    for (const m of cloud.store.threads.getMessages('t1')) m.rev = 3;
    expect(digestOf(cloud.sync).collections).toEqual(after);

    file(a, 'plan.md', 'v2 is longer');
    mac.sync.scanAgent(a);
    expect(digestOf(mac.sync).collections.folder!.hash).not.toBe(after.folder!.hash);
  });

  it('counts the files still to come, and not one that changed again or went before it came', async () => {
    const [mac, cloud] = pair();
    const a = addBot(mac, 'writer');
    file(a, 'one.txt', 'one');
    file(a, 'two.txt', 'two');
    mac.sync.scanAgent(a);
    mac.sync.settle();
    cloud.sync.receive(mac.sync.oplog.missing({}, 10_000).ops);
    expect(digestOf(cloud.sync).wanted).toBe(2);
    // before the cloud fetched them: one changed, one removed. Nobody has the old bytes any more
    file(a, 'one.txt', 'one, again');
    rmSync(join(a.workspace, 'two.txt'));
    mac.sync.scanAgent(a);
    cloud.sync.receive(mac.sync.oplog.missing(cloud.sync.vector(), 10_000).ops);
    expect(digestOf(cloud.sync).wanted).toBe(1);
    const r = await swap(mac, cloud);
    expect(r.missingThere).toEqual([]);
    expect(digestOf(cloud.sync)).toEqual(digestOf(mac.sync));
  });

  it('differs when a copy has in its log what it couldn’t keep', () => {
    const [mac, cloud] = pair();
    const source = (broken: boolean): DataSource => {
      const kept = new Map<string, DataRecord>();
      return {
        onWrite: null,
        read: () => new Map(kept),
        get: (k) => kept.get(k),
        write: (changed) => {
          if (broken) throw new Error('disk full');
          for (const [k, r] of changed) if (r) kept.set(k, r); else kept.delete(k);
        },
      };
    };
    const notes = source(false);
    mac.sync.attachServices([], [{ c: 'notes', source: notes }]);
    cloud.sync.attachServices([], [{ c: 'notes', source: source(true) }]);
    notes.write(new Map([['n1', { body: 'kept here' }]]));
    notes.onWrite!('n1');
    cloud.sync.receive(mac.sync.oplog.missing({}, 10_000).ops);
    expect(digestOf(mac.sync).collections.notes).toMatchObject({ count: 1 });
    expect(digestOf(cloud.sync).collections.notes).toBeUndefined();
  });
});
