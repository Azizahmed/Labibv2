/**
 * LABIB: the search index remembers which chats it holds over a restart. A chat wrongly taken as held would hide its
 * messages from search for good, so: random changes, stops and kills, then the index against one built from nothing.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { copyFileSync, existsSync, linkSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Message, Thread } from '@appubot/protocol';
import type { CoreCtx } from '../context';
import { ThreadStore } from '../store';
import { silentLogger } from '../util';
import { MessageSearchService } from './messageSearch';

const sleep = (ms: number) => new Promise<void>((r) => { const end = performance.now() + ms; const go = () => (performance.now() >= end ? r() : void setImmediate(go)); go(); });
const INDEX = ['message-index.sqlite', 'message-index.sqlite-wal'];

/** the insides the tests reach for */
type Inside = { db: import('node:sqlite').DatabaseSync | null; work: Promise<unknown>; put: { run: (...a: unknown[]) => unknown }; settling: Map<string, NodeJS.Timeout>; flushTimer: NodeJS.Timeout | null; closed: boolean };
const inside = (s: MessageSearchService) => s as unknown as Inside;

class App {
  threads: ThreadStore;
  search: MessageSearchService;
  private on: ((e: { event: string; payload: unknown }) => void)[] = [];
  constructor(readonly dir: string) {
    this.threads = new ThreadStore(dir, silentLogger, { hotMax: 14, hotKeep: 5, chunkCache: 2 });
    this.search = this.service(dir);
  }
  service(dataDir: string): MessageSearchService {
    const ctx = { bus: { on: (fn: (e: { event: string; payload: unknown }) => void) => { this.on.push(fn); } }, store: { threads: this.threads }, paths: { dataDir }, log: silentLogger, s: {} };
    return new MessageSearchService(ctx as unknown as CoreCtx);
  }
  emit(event: string, payload: unknown): void { for (const fn of this.on) fn({ event, payload }); }
  /** everything written and compared */
  async quiet(): Promise<void> {
    for (let n = 0; n < 3; n++) { await vi.advanceTimersByTimeAsync(10_000); await inside(this.search).work; }
  }
  /** as the process ending on the spot: nothing more is written, by the chats or by the index */
  kill(): void {
    const t = this.threads as unknown as { timers: Map<string, NodeJS.Timeout>; index: { timer: NodeJS.Timeout | null } };
    for (const x of t.timers.values()) clearTimeout(x);
    clearTimeout(t.index.timer ?? undefined);
    const s = inside(this.search);
    for (const x of s.settling.values()) clearTimeout(x);
    clearTimeout(s.flushTimer ?? undefined);
    s.closed = true;
    s.db?.close();
    s.db = null;
  }
  stop(): void {
    this.search.shutdown();
    this.threads.flush();
  }
}

const thread = (id: string, over: Partial<Thread> = {}): Thread => ({
  id, botId: 'bot_a', title: id, providerId: 'claude-code', cwd: '/made-up', modeId: 'auto', modes: [], models: [], status: 'idle', source: 'desktop', createdAt: 1, updatedAt: 1, ...over,
} as unknown as Thread);

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'labib-index-'));
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
});
afterEach(() => {
  vi.useRealTimers();
  rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
});

/** all the index holds, in a fixed order (a part's keys too: a message from disk has them in another order) */
function rows(s: MessageSearchService): string[] {
  const db = inside(s).db!;
  db.exec("INSERT INTO msg_fts (msg_fts) VALUES ('integrity-check')");
  const sorted = (v: unknown): unknown => (v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => [k, sorted(x)])) : v);
  return [
    ...db.prepare('SELECT mid, thread, bot, role, at, body FROM msg').all().map((r) => JSON.stringify(Object.values(r))),
    ...db.prepare('SELECT mid, n, k, thread, bot, mine, kind, type, file, at, words, part FROM shared').all().map((r) => JSON.stringify([...Object.values({ ...r, part: '' }), sorted(JSON.parse(String(r.part)))])),
  ].sort();
}

let zero = 0;
async function fromNothing(app: App): Promise<string[]> {
  const dir = join(root, `zero${++zero}`);
  mkdirSync(dir);
  const watcher = app.threads.watcher;
  const s = app.service(dir);
  app.threads.watcher = watcher;
  await s.indexAll();
  const out = rows(s);
  s.shutdown();
  return out;
}

const held = (app: App) => inside(app.search).db!.prepare('SELECT thread, file FROM indexed').all().map((r) => ({ id: String(r.thread), file: String(r.file) }));
/** every chat that counts as indexed has all its messages in the index, and the index has no others of it */
function provesItself(app: App): void {
  const db = inside(app.search).db!;
  for (const { id, file } of held(app)) {
    if (!file || file !== app.threads.fileMark(id)) continue;
    const p = app.threads.pieces(id);
    const ids = [...p.archive.flatMap((a) => a.read()!), ...p.hot].filter((m) => m.status !== 'streaming' && m.parts.length).map((m) => m.id).sort();
    expect(db.prepare('SELECT mid FROM msg WHERE thread = ?').all(id).map((r) => String(r.mid)).sort(), id).toEqual(ids);
  }
}

describe('the index follows the chats', () => {
  it.each(Array.from({ length: Number(process.env.INDEX_SEEDS ?? 5) }, (_, i) => i + 1 + Number(process.env.INDEX_FROM ?? 0)))('after random changes, stops and kills it is the one built from nothing (%i)', async (seed) => {
    let x = seed * 7919;
    const rnd = (n: number) => { x = (x * 1664525 + 1013904223) >>> 0; return Math.floor((x / 4294967296) * n); };
    const dir = join(root, 'data');
    let app = new App(dir);
    await app.search.indexAll();
    let n = 0;
    const text = () => `word${rnd(50)} تقرير ${++n} ${rnd(4) ? '' : `[file ${n}](https://example.com/f${n}.pdf)`}`;
    const message = (threadId: string, over: Partial<Message> = {}): Message => ({
      id: `m${++n}`, threadId, role: rnd(2) ? 'user' : 'agent', parts: [{ type: 'text', text: text() }], status: 'complete', via: 'desktop', createdAt: 1_000 + n, updatedAt: 1_000 + n, ...over,
    } as Message);
    const open = new Map<string, Message>();
    const touchChat = (id: string) => { const t = app.threads.get(id)!; app.threads.put({ ...t, updatedAt: ++n }); };
    const add = (id: string, over?: Partial<Message>) => {
      const m = message(id, over);
      app.threads.getMessages(id).push(m);
      app.threads.scheduleSave(id);
      app.emit('message.created', structuredClone(m));
      return m;
    };
    const finish = (id: string, m: Message) => {
      m.parts = [{ type: 'text', text: text() }];
      m.status = 'complete';
      app.threads.scheduleSave(id);
      app.emit('message.completed', { threadId: id, messageId: m.id });
      open.delete(id);
    };
    const change = (): void => {
      const list = app.threads.list();
      const op = rnd(20);
      if (!list.length || (op === 0 && list.length < 5)) return app.threads.put(thread(`t${++n}`));
      const id = list[rnd(list.length)]!.id;
      const hot = app.threads.getMessages(id);
      const settled = hot.filter((m) => m.status !== 'streaming');
      if (op <= 6) { for (let k = rnd(4); k >= 0; k--) add(id); if (rnd(2)) touchChat(id); }
      else if (op === 7 && !open.has(id)) open.set(id, add(id, { role: 'agent', status: 'streaming', ...(rnd(2) ? { parts: [] } : {}) }));
      else if (op === 8 && open.has(id)) finish(id, open.get(id)!);
      else if (op === 9 && settled.length) { const m = settled[rnd(settled.length)]!; m.parts.push({ type: 'text', text: text() }); app.threads.scheduleSave(id); } // no event, no updatedAt
      else if (op === 10) app.threads.put({ ...app.threads.get(id)!, title: `renamed ${++n}` });
      else if (op === 11 || op === 12) { // deleted, from the archive too
        const all = app.threads.allMessages(id).filter((m) => m.status !== 'streaming');
        const m = all[rnd(all.length)];
        if (m && app.threads.removeMessage(id, m.id)) app.emit('message.deleted', { threadId: id, messageId: m.id });
      } else if (op === 13 && !open.has(id)) { // imported over: some the same, some changed, some gone
        app.threads.setMessages(id, structuredClone(app.threads.allMessages(id)).filter(() => rnd(5) > 0).map((m) => (rnd(3) ? m : { ...m, parts: [{ type: 'text', text: text() }] } as Message)));
      } else if (op === 14 && settled.length) { // synced from another computer: put in place without a word
        hot[hot.indexOf(settled[0]!)] = { ...settled[0]!, parts: [{ type: 'text', text: text() }] } as Message;
        if (settled.length > 1) hot.splice(hot.indexOf(settled[1]!), 1);
        hot.push(message(id));
        app.threads.flushThread(id);
      } else if (op === 15 && rnd(3) === 0) { app.threads.delete(id); open.delete(id); if (rnd(2)) app.emit('thread.deleted', { id }); }
      else if (op === 16) app.threads.put({ ...app.threads.get(id)!, botId: rnd(2) ? 'bot_a' : 'bot_b' });
      else if (op === 17) app.threads.evict(new Set());
      else if (op === 18) { // the next write to the index fails
        const put = inside(app.search).put;
        if (put && !Object.hasOwn(put, 'run')) put.run = () => { delete (put as { run?: unknown }).run; throw new Error('database or disk is full'); };
      }
    };
    const saveIndex = (to: string) => { mkdirSync(to, { recursive: true }); for (const f of INDEX) { rmSync(join(to, f), { force: true }); if (existsSync(join(dir, f))) copyFileSync(join(dir, f), join(to, f)); } };
    const saveChats = (to: string) => { // the very files, with their times: a write replaces a file, it does not change it
      rmSync(to, { recursive: true, force: true });
      const walk = (from: string, at: string) => { mkdirSync(at, { recursive: true }); for (const f of readdirSync(from)) (statSync(join(from, f)).isDirectory() ? walk : linkSync)(join(from, f), join(at, f)); };
      app.threads.flush();
      walk(join(dir, 'threads'), join(to, 'threads'));
      copyFileSync(join(dir, 'threads.json'), join(to, 'threads.json'));
    };
    for (let life = 0; life < 7; life++) {
      const pass = rnd(2) ? app.search.indexAll() : null; // changes may come while it runs
      const end = rnd(6);
      const at = rnd(25);
      for (let i = 0; i < 25; i++) {
        change();
        if (i === at && end === 3) saveIndex(join(root, 'old'));
        if (i === at && end === 4) saveChats(join(root, 'old'));
        if (!rnd(4)) await vi.advanceTimersByTimeAsync(rnd(6_000));
        for (let k = rnd(4); k > 0; k--) await new Promise((r) => setImmediate(r));
        if (!rnd(3)) await sleep(2);
      }
      await pass;
      provesItself(app);
      if (end === 0) app.stop();
      else if (end === 1) { await app.quiet(); app.stop(); }
      else {
        if (rnd(2)) await vi.advanceTimersByTimeAsync(rnd(6_000));
        app.kill();
        if (end === 3) { for (const f of INDEX) rmSync(join(dir, f), { force: true }); for (const f of INDEX) if (existsSync(join(root, 'old', f))) copyFileSync(join(root, 'old', f), join(dir, f)); }
        if (end === 4) {
          rmSync(join(dir, 'threads'), { recursive: true });
          const walk = (from: string, to: string) => { mkdirSync(to, { recursive: true }); for (const f of readdirSync(from)) (statSync(join(from, f)).isDirectory() ? walk : linkSync)(join(from, f), join(to, f)); };
          walk(join(root, 'old', 'threads'), join(dir, 'threads'));
          copyFileSync(join(root, 'old', 'threads.json'), join(dir, 'threads.json'));
        }
        if (end === 5) { // a Labib that knows nothing of the index
          const other = new App(dir);
          other.threads.watcher = null;
          app = other;
          for (let i = 0; i < 5; i++) { const op = app.search; change(); app.search = op; }
          app.kill();
          (app.threads as unknown as { dir: string }).dir = join(root, 'nowhere');
        }
      }
      open.clear();
      const alive = (JSON.parse(readFileSync(join(dir, 'threads.json'), 'utf8')) as unknown[]).length;
      app = new App(dir);
      await app.search.indexAll();
      expect(app.threads.list().length, `life ${life}`).toBe(alive);
      expect(rows(app.search), `life ${life}, end ${end}`).toEqual(await fromNothing(app));
      provesItself(app);
    }
    await app.quiet();
    expect(rows(app.search)).toEqual(await fromNothing(app));
    // and once quiet, it knows every chat it holds
    for (const t of app.threads.list()) expect(held(app).find((h) => h.id === t.id)?.file || null, t.id).toBe(app.threads.fileMark(t.id)); // (one without a file has no mark)
    app.stop();
  }, 60_000);

  /** what a start reads: chats looked into, archived pieces read, rows written */
  function watch(app: App) {
    const seen = { chats: 0, archived: 0, written: 0 };
    const pieces = app.threads.pieces.bind(app.threads);
    app.threads.pieces = (id) => {
      seen.chats++;
      const p = pieces(id);
      return { ...p, archive: p.archive.map((a) => ({ key: a.key, read: () => { seen.archived++; return a.read(); } })) };
    };
    const before = () => Number(inside(app.search).db!.prepare('SELECT total_changes() AS n').get()!.n);
    return { seen, rowsBefore: before };
  }
  const fill = (app: App, id: string, count: number) => {
    app.threads.put(thread(id));
    for (let i = 0; i < count; i++) {
      app.threads.getMessages(id).push({ id: `${id}_${i}`, threadId: id, role: 'user', parts: [{ type: 'text', text: `line ${i}` }], status: 'complete', via: 'desktop', createdAt: i, updatedAt: i } as Message);
      if (i % 14 === 0) app.threads.flushThread(id);
    }
    app.threads.flushThread(id);
  };
  const say = (app: App, id: string, text: string) => {
    const m = { id: `new_${text}`, threadId: id, role: 'user', parts: [{ type: 'text', text }], status: 'complete', via: 'desktop', createdAt: 9_999, updatedAt: 9_999 } as Message;
    app.threads.getMessages(id).push(m);
    app.threads.put({ ...app.threads.get(id)!, updatedAt: 9_999 });
    app.emit('message.created', m);
  };

  it('reads no chat again at the next start, and only the recent part of one cut short', async () => {
    const dir = join(root, 'data');
    let app = new App(dir);
    await app.search.indexAll();
    for (const id of ['a', 'b', 'c']) fill(app, id, 100);
    await app.quiet();
    say(app, 'a', 'zebra');
    await app.quiet();
    app.stop();

    app = new App(dir);
    let w = watch(app);
    await app.search.indexAll();
    expect(w.seen).toMatchObject({ chats: 0, archived: 0 });
    expect(app.search.search('zebra').hits).toHaveLength(1);

    // killed after the message reached both files, before the chat was compared
    say(app, 'b', 'giraffe');
    app.threads.flush();
    app.search.flush();
    app.kill();
    app = new App(dir);
    w = watch(app);
    await app.search.indexAll();
    expect(w.seen).toMatchObject({ chats: 1, archived: 0 });
    expect(app.search.search('giraffe').hits).toHaveLength(1);
    expect(app.search.search('line').hits).toHaveLength(60);
    app.stop();
  });

  it('is put right when one of the two files was behind at the crash', async () => {
    const dir = join(root, 'data');
    let app = new App(dir);
    await app.search.indexAll();
    for (const id of ['ahead', 'behind', 'undeleted']) { fill(app, id, 30); say(app, id, `${id}old`); }
    await app.quiet();
    // the index has the message, the chat does not
    say(app, 'ahead', 'zebra');
    app.search.flush();
    // the chat has it, the index does not
    say(app, 'behind', 'giraffe');
    app.threads.flushThread('behind');
    // gone from the index, still in the chat
    app.threads.removeMessage('undeleted', 'new_undeletedold');
    app.emit('message.deleted', { threadId: 'undeleted', messageId: 'new_undeletedold' });
    app.kill();
    app = new App(dir);
    await app.search.indexAll();
    const found = (q: string) => app.search.search(q).hits.length;
    expect([found('zebra'), found('giraffe'), found('undeletedold'), found('aheadold')]).toEqual([0, 1, 1, 1]);
    expect(rows(app.search)).toEqual(await fromNothing(app));
    app.stop();
  });

  it('indexes a long chat a little at a time, and the search works meanwhile', async () => {
    const app = new App(join(root, 'data'));
    fill(app, 'long', 14);
    (app.threads as unknown as { o: { hotMax: number } }).o.hotMax = 10_000;
    fill(app, 'long', 1_000);
    let most = 0;
    let steps = 0;
    const db = (app.search as unknown as { open(): import('node:sqlite').DatabaseSync }).open();
    const count = () => Number(db.prepare('SELECT count(*) AS n FROM msg').get()!.n);
    const pass = app.search.indexAll();
    for (let before = 0, done = false; !done;) {
      void pass.then(() => { done = true; });
      await new Promise((r) => setImmediate(r));
      const now = count();
      if (now !== before) steps++;
      most = Math.max(most, now - before);
      before = now;
    }
    expect(count()).toBe(1_000);
    expect(most).toBeLessThanOrEqual(100);
    expect(steps).toBeGreaterThanOrEqual(10);
    app.stop();
  });

  it('keeps trying a part that cannot be read, and never counts that chat as indexed', async () => {
    const dir = join(root, 'data');
    let app = new App(dir);
    fill(app, 'a', 60);
    const read = app.threads.pieces.bind(app.threads);
    app.threads.pieces = (id) => { const p = read(id); return { ...p, archive: p.archive.map((a, i) => (i === 1 ? { ...a, read: () => null } : a)) }; };
    await app.search.indexAll();
    expect(held(app)[0]!.file).toBe('');
    expect(rows(app.search).length).toBeGreaterThan(20);
    app.threads.flush();
    app.kill();
    app = new App(dir);
    await app.search.indexAll();
    expect(rows(app.search)).toHaveLength(60);
    app.stop();
  });

  it('never counts a chat as indexed from what was left of it when it could not be read whole', async () => {
    const dir = join(root, 'data');
    let app = new App(dir);
    for (const id of ['a', 'b', 'c', 'd']) fill(app, id, 60);
    app.threads.flush();
    app.kill();
    const at = (...p: string[]) => join(dir, 'threads', ...p);
    // an archived part out of reach while the chat is opened, a chat out of reach (its older copy is read), one gone for a moment, and a message of a later version
    renameSync(at('d.json'), at('d.away'));
    renameSync(at('a.archive', '2.json.gz'), at('away'));
    renameSync(at('b.json'), at('b.away'));
    mkdirSync(at('b.json'));
    const later = JSON.parse(readFileSync(at('c.json'), 'utf8')) as { messages: unknown[] };
    writeFileSync(at('c.json'), JSON.stringify({ ...later, messages: [...later.messages, { id: 'later', parts: 'unknown' }] }));
    app = new App(dir);
    for (const id of ['a', 'b', 'c', 'd']) app.threads.allMessages(id);
    rmSync(at('b.json'), { recursive: true, force: true }); // (the store may have set it aside)
    renameSync(at('b.away'), at('b.json'));
    renameSync(at('d.away'), at('d.json'));
    renameSync(at('away'), at('a.archive', '2.json.gz'));
    await app.search.indexAll();
    await app.quiet();
    expect(held(app).filter((h) => h.file)).toEqual([]);
    app.kill();
    app = new App(dir);
    await app.search.indexAll();
    expect(rows(app.search)).toHaveLength(240);
    expect(held(app).filter((h) => h.file).map((h) => h.id).sort()).toEqual(['a', 'b', 'd']);
    app.stop();
  });

  it('finds nothing of a chat deleted just before a kill, though the list still has it', async () => {
    const dir = join(root, 'data');
    let app = new App(dir);
    await app.search.indexAll();
    fill(app, 'a', 60);
    await app.quiet();
    app.threads.delete('a'); // its files go at once, the list is written a moment later
    app.kill();
    app = new App(dir);
    await app.search.indexAll();
    expect(app.threads.get('a')).toBeTruthy();
    expect(rows(app.search)).toEqual([]);
    app.stop();
  });

  it('a message deleted from the archive stays deleted after a restart', async () => {
    const dir = join(root, 'data');
    let app = new App(dir);
    fill(app, 'a', 60);
    expect(app.threads.removeMessage('a', 'a_2')).toBeTruthy();
    app.threads.flush();
    app.kill();
    app = new App(dir);
    expect(app.threads.allMessages('a').map((m) => m.id)).not.toContain('a_2');
    expect(app.threads.allMessages('a')).toHaveLength(59);
    app.kill();
  });
});
