/**
 * The phone keeps each computer's last task list after it is closed (the owner's decision, 2026-12-06): in the secure
 * store, in small pieces, capped, per computer, and gone when the phone unpairs, forgets the computer or is removed there.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { TaskSchema, type Task } from '@appubot/protocol';
import { TASKS_KEPT_MAX, TASKS_KEPT_PIECE, TASKS_KEPT_PIECES_MAX, keptTasksKey, packTasks, tasksKeeper, tasksToKeep, unpackTasks, type KeptStore } from './tasksKept';
import { tasksOnArrival, tasksWaiting } from './tasks';

let n = 0;
const task = (o: Partial<Task> & Pick<Task, 'title'>): Task => ({
  id: `t${++n}`, notes: '', status: 'todo', priority: 'normal', assignee: { kind: 'person' }, shared: false, blockedBy: [],
  source: { kind: 'person' }, suggested: [], createdAt: n, updatedAt: n, ...o,
});
const parse = (raw: unknown): Task | null => { const r = TaskSchema.safeParse(raw); return r.success ? r.data : null; };

/** SecureStore as a Map, counting writes; values past 2048 bytes throw, as the warning says they may */
function fakeStore(): KeptStore & { map: Map<string, string>; writes: number } {
  const map = new Map<string, string>();
  const s = {
    map, writes: 0,
    get: async (k: string) => map.get(k) ?? null,
    set: async (k: string, v: string) => {
      if (!/^[A-Za-z0-9._-]+$/.test(k)) throw new Error(`bad key ${k}`);
      if (Buffer.byteLength(v, 'utf8') > 2048) throw new Error('value too big');
      s.writes++;
      map.set(k, v);
    },
    delete: async (k: string) => { map.delete(k); },
  };
  return s;
}

describe('the last task list, kept on the phone', () => {
  test('comes back whole at the next launch, Arabic included, in pieces the secure store takes', async () => {
    const store = fakeStore();
    const items = [
      task({ title: 'أرسل العقد قبل الخميس', notes: 'ملاحظة '.repeat(500), due: '2026-12-10', time: '17:00' }),
      task({ title: 'Invoices', status: 'in_progress' }),
      task({ title: 'Website', status: 'done' }),
    ];
    await tasksKeeper(store, parse).save('pc_a1', items);
    expect(store.map.size).toBeGreaterThan(2); // the long Arabic note took more than one piece
    for (const v of store.map.values()) expect(Buffer.byteLength(v, 'utf8')).toBeLessThanOrEqual(TASKS_KEPT_PIECE);
    // a fresh launch: a new keeper, the same store
    const back = await tasksKeeper(store, parse).load('pc_a1');
    expect(back).toEqual(items);
    // shown at once with the quiet "Updating…" until the computer answers
    expect(tasksWaiting(tasksOnArrival(back!))).toBe('updating');
  });

  test('is per computer: one computer\'s list never shows on another, and forgetting one leaves the other', async () => {
    const store = fakeStore();
    const keeper = tasksKeeper(store, parse);
    await keeper.save('pc_a', [task({ title: 'A' })]);
    await keeper.save('pc_b', [task({ title: 'B' })]);
    expect((await keeper.load('pc_a'))!.map((t) => t.title)).toEqual(['A']);
    expect(await keeper.load('pc_c')).toBeNull();
    await keeper.clear('pc_a');
    expect(await keeper.load('pc_a')).toBeNull();
    expect([...store.map.keys()].some((k) => k.includes('pc_a'))).toBe(false);
    expect((await tasksKeeper(store, parse).load('pc_b'))!.map((t) => t.title)).toEqual(['B']);
  });

  test('clearing at the next launch (nothing read yet this run) still removes every piece', async () => {
    const store = fakeStore();
    await tasksKeeper(store, parse).save('pc_a', [task({ title: 'x', notes: 'y'.repeat(3900) }), task({ title: 'z', notes: 'w'.repeat(3900) })]);
    expect(store.map.size).toBeGreaterThan(3);
    await tasksKeeper(store, parse).clear('pc_a');
    expect(store.map.size).toBe(0);
  });

  test('stays small: at most TASKS_KEPT_MAX tasks, the open and most recently changed first, and a size cap', () => {
    const many = Array.from({ length: 150 }, (_, i) => task({ title: `t${i}`, status: i % 2 ? 'done' : 'todo', updatedAt: i }));
    const kept = tasksToKeep(many);
    expect(kept).toHaveLength(TASKS_KEPT_MAX);
    expect(kept.filter((t) => t.status === 'todo')).toHaveLength(75);
    expect(kept.filter((t) => t.status === 'done').map((t) => t.updatedAt)).toEqual(Array.from({ length: 25 }, (_, i) => 101 + 2 * i));
    // in the list's own order
    expect(kept.map((t) => t.updatedAt)).toEqual([...kept.map((t) => t.updatedAt)].sort((a, b) => a - b));
    // long Arabic notes on every task: fewer kept, never more pieces than the cap
    const heavy = Array.from({ length: 100 }, (_, i) => task({ title: `ث${i}`, notes: 'ن'.repeat(3000), updatedAt: i }));
    const pieces = packTasks(heavy);
    expect(pieces.length).toBeLessThanOrEqual(TASKS_KEPT_PIECES_MAX);
    const back = unpackTasks(`${pieces.length}:${pieces.join('').length}`, pieces, parse)!;
    expect(back.length).toBeGreaterThan(0);
    expect(back.length).toBeLessThan(100);
    expect(back.at(-1)!.updatedAt).toBe(99); // the most recent stayed
  });

  test('a list that isn\'t whole reads as nothing; a task that doesn\'t read is left out', async () => {
    const store = fakeStore();
    await tasksKeeper(store, parse).save('pc_a', [task({ title: 'a', notes: 'x'.repeat(3000) })]);
    store.map.delete(keptTasksKey('pc_a', 1));
    expect(await tasksKeeper(store, parse).load('pc_a')).toBeNull();
    expect(unpackTasks('1:5', ['[1,2]'], parse)).toEqual([]);
    expect(unpackTasks('1:9', ['[1,2]'], parse)).toBeNull();
    expect(unpackTasks('1:3', ['{}]'], parse)).toBeNull();
    expect(unpackTasks(null, [], parse)).toBeNull();
  });

  test('writes nothing for the list it already keeps, and drops pieces a shorter list no longer needs', async () => {
    const store = fakeStore();
    const keeper = tasksKeeper(store, parse);
    const long = [task({ title: 'a', notes: 'x'.repeat(3900) })];
    await keeper.save('pc_a', long);
    const writes = store.writes;
    await keeper.save('pc_a', long);
    expect(store.writes).toBe(writes);
    await keeper.save('pc_a', [task({ title: 'b' })]);
    expect([...store.map.keys()].sort()).toEqual([keptTasksKey('pc_a', 0), keptTasksKey('pc_a', 'head')].sort());
    expect((await tasksKeeper(store, parse).load('pc_a'))!.map((t) => t.title)).toEqual(['b']);
  });

  test('the app keeps it on every answer, shows it at launch, and forgets it on unpair, forget and removal', () => {
    const app = readFileSync(join(__dirname, '../platform/app.ts'), 'utf8');
    expect(app).toContain('void storage.keptTasks.save(linkComputer, items)');
    expect(app).toContain('if (!keptTasks.has(c.id)) void restoreTasks(c.id);');
    // unpair / forget, a computer paired again in its place, and this phone removed on the computer
    expect(app).toContain('await storage.deleteToken(id).catch(() => undefined);\n  await forgetKept(id);');
    expect(app).toContain('await forgetKept(replacedId)');
    expect(app).toContain("if (conn.phase === 'unauthorized') void forgetKept(c.id);");
    const storage = readFileSync(join(__dirname, '../platform/storage.ts'), 'utf8');
    expect(storage).toContain('SecureStore.setItemAsync(k, v)');
    expect(storage).toContain('export const keptTasks = tasksKeeper(');
  });
});
