import { afterEach, describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MessageSchema, ThreadSchema, type Message, type Thread } from '@appubot/protocol';
import { ARCHIVE_COMPACT_SUFFIX, ARCHIVE_TOOL_MAX, ThreadStore, compactArchivedMessages } from './store';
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

  it('compacts oversized tool_call payloads at archive time while leaving hot messages and non-tool parts intact', () => {
    const dir = makeDir();
    const store = new ThreadStore(dir, silentLogger, { debounceMs: 0, hotMax: 4, hotKeep: 2 });
    const t = makeThread('thr_compact');
    store.put(t);

    const bigText = 'A'.repeat(20_000);
    const bigTerm = 'T'.repeat(20_000);
    const bigRaw = { stdout: 'R'.repeat(20_000) };
    const bigDiffOld = Array.from({ length: 400 }, (_, i) => `old line ${i} ${'x'.repeat(25)}`).join('\n');
    const bigDiffNew = Array.from({ length: 410 }, (_, i) => `new line ${i} ${'y'.repeat(25)}`).join('\n');
    const bigUserText = 'Important user message '.repeat(600);
    const bigThought = 'Deep reasoning '.repeat(600);

    const archivedToolMsg: Message = MessageSchema.parse({
      id: 'msg_0000',
      threadId: t.id,
      role: 'agent',
      parts: [
        { type: 'text', text: bigUserText },
        { type: 'thought', text: bigThought },
        {
          type: 'tool_call',
          toolCallId: 'tc_1',
          title: 'Edit & run',
          kind: 'edit',
          status: 'completed',
          rawOutput: bigRaw,
          content: [
            { type: 'text', text: bigText },
            { type: 'terminal', terminalId: 'term_1', output: bigTerm, exitCode: 0 },
            { type: 'diff', path: 'src/app.ts', oldText: bigDiffOld, newText: bigDiffNew },
          ],
        },
        { type: 'question', questionId: 'q_1', question: 'Keep going?', options: ['Yes', 'No'], answer: 'Yes' },
      ],
      status: 'complete',
      createdAt: 1000,
      updatedAt: 1000,
    });

    const hotToolMsg: Message = MessageSchema.parse({
      id: 'msg_0004',
      threadId: t.id,
      role: 'agent',
      parts: [
        {
          type: 'tool_call',
          toolCallId: 'tc_hot',
          title: 'Hot tool',
          kind: 'execute',
          status: 'completed',
          rawOutput: 'H'.repeat(20_000),
          content: [{ type: 'text', text: 'H'.repeat(20_000) }],
        },
      ],
      status: 'complete',
      createdAt: 5000,
      updatedAt: 5000,
    });

    const msgs = store.getMessages(t.id);
    msgs.push(archivedToolMsg, makeMessage(t.id, 1, 'm1'), makeMessage(t.id, 2, 'm2'), makeMessage(t.id, 3, 'm3'), hotToolMsg);
    store.flushThread(t.id);

    // Hot message must stay 100% untouched
    const hotLoaded = store.getMessages(t.id).find((m) => m.id === 'msg_0004')!;
    const hotTool = hotLoaded.parts[0]!;
    expect(hotTool.type === 'tool_call' && hotTool.rawOutput === 'H'.repeat(20_000)).toBe(true);

    // Reopen and inspect archived message
    const reopened = new ThreadStore(dir, silentLogger, { debounceMs: 0, hotMax: 4, hotKeep: 2 });
    const all = reopened.allMessages(t.id);
    expect(all).toHaveLength(5);
    for (const m of all) expect(MessageSchema.safeParse(m).success).toBe(true);

    const compacted = all[0]!;
    expect(compacted.parts[0]).toEqual({ type: 'text', text: bigUserText });
    expect(compacted.parts[1]).toEqual({ type: 'thought', text: bigThought });
    expect(compacted.parts[3]).toEqual({ type: 'question', questionId: 'q_1', question: 'Keep going?', options: ['Yes', 'No'], answer: 'Yes' });

    const tc = compacted.parts[2]!;
    expect(tc.type).toBe('tool_call');
    if (tc.type === 'tool_call') {
      expect(typeof tc.rawOutput).toBe('string');
      expect((tc.rawOutput as string).length).toBe(ARCHIVE_TOOL_MAX + ARCHIVE_COMPACT_SUFFIX.length);
      expect((tc.rawOutput as string).endsWith(ARCHIVE_COMPACT_SUFFIX)).toBe(true);

      const c0 = tc.content[0]!;
      expect(c0.type === 'text' && c0.text.length === ARCHIVE_TOOL_MAX + ARCHIVE_COMPACT_SUFFIX.length).toBe(true);

      const c1 = tc.content[1]!;
      expect(c1.type === 'terminal' && c1.output?.length === ARCHIVE_TOOL_MAX + ARCHIVE_COMPACT_SUFFIX.length).toBe(true);

      const c2 = tc.content[2]!;
      expect(c2.type).toBe('text');
      if (c2.type === 'text') {
        expect(c2.text).toContain('src/app.ts');
        expect(c2.text).toMatch(/\+\d+ -\d+ lines/);
        expect(c2.text).toContain(ARCHIVE_COMPACT_SUFFIX);
      }
    }

    // Verify compactArchive: false leaves archive uncompacted
    const uncompacted = compactArchivedMessages([archivedToolMsg]);
    expect(JSON.stringify(uncompacted).length).toBeLessThan(JSON.stringify([archivedToolMsg]).length * 0.6);
  });
});
