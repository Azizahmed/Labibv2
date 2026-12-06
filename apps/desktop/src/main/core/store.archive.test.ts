import { afterEach, describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MessageSchema, ThreadSchema, type Message, type Thread } from '@appubot/protocol';
import { ThreadStore } from './store';
import { silentLogger } from './util';

const dirs: string[] = [];
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });

function makeDir(): string {
  const d = mkdtempSync(join(tmpdir(), 'labib-archive-'));
  dirs.push(d);
  return d;
}

function makeThread(id = 'thr_1'): Thread {
  return ThreadSchema.parse({
    id, botId: 'bot_1', title: 'Long thread', providerId: 'claude-code', cwd: '/tmp',
    createdAt: 1000, updatedAt: 1000,
  });
}

function makeMessage(threadId: string, i: number, text: string): Message {
  return MessageSchema.parse({
    id: `msg_${String(i).padStart(4, '0')}`,
    threadId,
    role: i % 2 === 0 ? 'user' : 'agent',
    parts: [{ type: 'text', text }],
    status: 'complete',
    createdAt: 1000 + i * 1000,
    updatedAt: 1000 + i * 1000,
  });
}

describe('ThreadStore gzipped archive chunks', () => {
  it('writes archive chunks as .json.gz much smaller than raw JSON and reads back identically via page() and allMessages()', () => {
    const dir = makeDir();
    const store = new ThreadStore(dir, silentLogger, { debounceMs: 0, hotMax: 10, hotKeep: 4 });
    const t = makeThread('thr_gz');
    store.put(t);
    const body = 'Repeated conversation line for compression testing. '.repeat(20);
    const sent: Message[] = [];
    for (let i = 0; i < 15; i++) {
      const m = makeMessage(t.id, i, `Message ${i}: ${body}`);
      sent.push(m);
      store.getMessages(t.id).push(m);
    }
    store.flushThread(t.id);

    const archiveDir = join(dir, 'threads', `${t.id}.archive`);
    const gzPath = join(archiveDir, '1.json.gz');
    const jsonPath = join(archiveDir, '1.json');
    expect(existsSync(gzPath)).toBe(true);
    expect(existsSync(jsonPath)).toBe(false);

    const archived = sent.slice(0, 11);
    const rawSize = Buffer.byteLength(JSON.stringify({ threadId: t.id, messages: archived }), 'utf8');
    const gzSize = statSync(gzPath).size;
    expect(gzSize).toBeLessThan(rawSize * 0.25);

    // Reopen fresh ThreadStore to ensure disk reads (not memory cache) work
    const reopened = new ThreadStore(dir, silentLogger, { debounceMs: 0, hotMax: 10, hotKeep: 4 });
    expect(reopened.allMessages(t.id)).toEqual(sent);
    expect(reopened.page([t.id], { limit: 100 }).messages).toEqual(sent);
    // Page that reaches partially into archive
    const recent = reopened.page([t.id], { limit: 6 });
    expect(recent.messages).toEqual(sent.slice(-6));
    expect(recent.hasMore).toBe(true);
    expect(reopened.diskBytes(t.id)).toBeGreaterThan(gzSize);
  });

  it('transparently reads legacy uncompressed <n>.json archive chunks alongside new .json.gz chunks', () => {
    const dir = makeDir();
    const t = makeThread('thr_legacy');
    const legacyMsgs = [makeMessage(t.id, 0, 'Old legacy zero'), makeMessage(t.id, 1, 'Old legacy one')];
    const hotMsgs = [makeMessage(t.id, 2, 'Recent hot two')];

    const threadsDir = join(dir, 'threads');
    const archiveDir = join(threadsDir, `${t.id}.archive`);
    mkdirSync(archiveDir, { recursive: true });
    writeFileSync(join(dir, 'threads.json'), JSON.stringify([t]));
    writeFileSync(join(archiveDir, '1.json'), JSON.stringify({ threadId: t.id, messages: legacyMsgs }));
    writeFileSync(join(threadsDir, `${t.id}.json`), JSON.stringify({
      thread: t,
      messages: hotMsgs,
      archive: [{ n: 1, count: 2, first: legacyMsgs[0]!.createdAt, last: legacyMsgs[1]!.createdAt }],
    }));

    const store = new ThreadStore(dir, silentLogger, { debounceMs: 0 });
    expect(store.allMessages(t.id)).toEqual([...legacyMsgs, ...hotMsgs]);
    expect(store.page([t.id], { limit: 10 }).messages).toEqual([...legacyMsgs, ...hotMsgs]);
    expect(store.diskBytes(t.id)).toBeGreaterThan(statSync(join(archiveDir, '1.json')).size);
  });
});
