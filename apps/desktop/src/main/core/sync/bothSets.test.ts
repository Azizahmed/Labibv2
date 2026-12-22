import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ThreadSchema } from '@appubot/protocol';
import { Store } from '../store';
import { silentLogger } from '../util';
import { memoryWith } from './bothSets';
import { SyncOps } from './syncOps';

const dirs: string[] = [];
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });
const ticking = (start: number) => { let t = start; return () => t++; };

function copy(start: number) {
  const dir = mkdtempSync(join(tmpdir(), 'labib-both-'));
  dirs.push(dir);
  const store = new Store(dir, silentLogger);
  const sync = new SyncOps(dir, silentLogger, { now: ticking(start) });
  sync.attach(store);
  return { store, sync };
}
const all = (sync: SyncOps) => sync.oplog.missing({}, 10_000).ops;
const chat = (id: string, title: string) => ThreadSchema.parse({ id, botId: 'b', title, providerId: 'claude-code', cwd: '/x', createdAt: 1, updatedAt: 1 });

describe('the two managers’ memory, joined', () => {
  const theirs = '# Memory - Labib\n\n- [2026-12-01] Likes tea\n';

  it('keeps theirs as it is and puts what only this computer says after it', () => {
    const joined = memoryWith(theirs, '# Memory - Labib\n\n- [2026-12-05] Likes tea\n- [2026-12-06] Has a cat\n', 'From your computer');
    expect(joined).toBe(`${theirs}\n## From your computer\n\n- [2026-12-06] Has a cat\n`);
    // done again after a stop, it adds nothing
    expect(memoryWith(joined, '- [2026-12-06] Has a cat\n', 'From your computer')).toBe(joined);
  });

  it('adds nothing when this computer has nothing to say', () => {
    for (const mine of ['', '# Memory - Labib\n', theirs, '## Another heading\n']) expect(memoryWith(theirs, mine, 'From your computer')).toBe(theirs);
  });
});

describe('a log that yields to another', () => {
  it('neither deletes nor overwrites what the other has, and keeps what only it has', () => {
    const cloud = copy(1_800_000_000_000);
    // the computer's clock is ahead: left alone, its changes would win
    const mac = copy(1_900_000_000_000);
    cloud.store.settings.update((s) => ({ ...s, theme: 'dark' }));
    cloud.store.threads.put(chat('same', 'the cloud’s'));
    mac.store.settings.update((s) => ({ ...s, theme: 'light' }));
    mac.store.threads.put(chat('same', 'the computer’s'));
    mac.store.threads.delete('same');
    mac.store.threads.put(chat('mine', 'only here'));

    cloud.sync.settle();
    mac.sync.yieldTo(cloud.sync.state);
    mac.sync.receive(all(cloud.sync));
    cloud.sync.receive(all(mac.sync));
    for (const c of [mac, cloud]) {
      expect(c.store.settings.get().theme).toBe('dark');
      expect(c.store.threads.list().map((t) => t.title).sort()).toEqual(['only here', 'the cloud’s']);
    }
  });
});

describe('a strict receive', () => {
  it('takes nothing into the log when something could not be written, so that all of it comes again', () => {
    const cloud = copy(1_800_000_000_000);
    const mac = copy(1_800_000_060_000);
    cloud.store.threads.put(chat('t1', 'theirs'));
    cloud.sync.settle();
    const put = mac.store.threads.put.bind(mac.store.threads);
    mac.store.threads.put = () => { throw new Error('disk full'); };
    const size = mac.sync.oplog.size;
    expect(() => mac.sync.receive(all(cloud.sync), { strict: true })).toThrow('disk full');
    expect(mac.sync.oplog.size).toBe(size);
    expect(mac.sync.state.live('threads', 't1')).toBeFalsy();
    mac.store.threads.put = put;
    mac.sync.receive(all(cloud.sync), { strict: true });
    expect(mac.store.threads.get('t1')).toMatchObject({ title: 'theirs' });
  });
});
