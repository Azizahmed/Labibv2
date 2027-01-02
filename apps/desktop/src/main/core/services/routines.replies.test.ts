/**
 * LABIB: Planning's answer (`routines.runs`) without loading the runs' chats (runReplies.ts): the same as reading every
 * chat gives, each file read at most once while it doesn't change, and never kept in memory.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Message, Thread } from '@appubot/protocol';
import { createCore, type Core } from '../app';
import { FakeRuntime } from '../testing/fakeRuntime';
import { silentLogger } from '../util';
import type { StoredRoutineRun } from '../store';
import { runStatus } from './routines';

vi.mock('node:fs', async (original) => {
  const fs = await original<typeof import('node:fs')>();
  return { ...fs, readFileSync: vi.fn(fs.readFileSync) };
});

const T = Date.now() - 3 * 86_400_000;
let root: string;
let cores: Core[];
const chatFile = (k: string) => join(root, 'data', 'threads', `${k}.json`);
/** how many times a chat's file was read since the last `mockClear` */
const reads = () => vi.mocked(readFileSync).mock.calls.filter(([p]) => /[\\/]threads[\\/][^\\/]+\.json$/.test(String(p))).length;

const msg = (threadId: string, id: string, o: Partial<Message> = {}): Message =>
  ({ id, threadId, role: 'agent', parts: [{ type: 'text', text: id }], status: 'complete', via: 'routine', createdAt: T, updatedAt: T, ...o });
const thread = (id: string) => ({
  id, botId: 'bot_x', title: id, providerId: 'claude-code', cwd: root, status: 'idle', modes: [], models: [], efforts: [],
  fastAvailable: false, fast: false, commands: [], source: 'routine', createdAt: T, updatedAt: T, lastActiveAt: T,
} as unknown as Thread);

/** The chats, and a run for each reply named, in a data folder Labib hasn't opened yet. */
function seed(chats: Record<string, Message[] | string>, runs: [chat: string, reply: string][]): void {
  for (const [k, m] of Object.entries(chats)) writeFileSync(chatFile(k), typeof m === 'string' ? m : JSON.stringify({ thread: thread(k), messages: m, archive: [] }));
  writeFileSync(join(root, 'data', 'threads.json'), JSON.stringify(Object.keys(chats).map(thread)));
  writeFileSync(join(root, 'data', 'routine-runs.json'), JSON.stringify(runs.map(([threadId, messageId], i): StoredRoutineRun => ({ routineId: 'rtn_x', botId: 'bot_x', at: T + i, threadId, messageId }))));
}

function open(): Core {
  const core = createCore({
    paths: { dataDir: join(root, 'data'), botsRoot: join(root, 'bots'), filesDir: join(root, 'data', 'files'), logsDir: join(root, 'logs'), bridgePath: '/nonexistent/bridge.mjs' },
    runtime: (hooks) => new FakeRuntime(hooks),
    openExternal: () => undefined, openTerminal: () => undefined, nativeNotify: async () => ({ shown: true }),
    version: '0.0.0-test', hostName: 'Test', log: silentLogger, validate: true, port: 0, quiet: true,
    computerBackends: () => [], helperTransport: () => null,
  });
  cores.push(core);
  vi.mocked(readFileSync).mockClear();
  return core;
}
const close = async (core: Core) => { await core.stop(); cores.splice(cores.indexOf(core), 1); };
const statuses = async (core: Core) => (await core.services.routines.runsSoon(0, Date.now() + 1)).map((r) => r.status);
/** the answer as it was made before: every chat loaded, the reply looked up in its messages */
const byLoading = (core: Core) => core.ctx.store.routineRuns.get().map((x) => runStatus(core.ctx.store.threads.getMessages(x.threadId!).filter((m) => m.role === 'agent' && m.id === x.messageId).at(-1), x.at));

beforeEach(() => { cores = []; root = mkdtempSync(join(tmpdir(), 'labib-run-replies-')); mkdirSync(join(root, 'data', 'threads'), { recursive: true }); });
afterEach(async () => {
  vi.restoreAllMocks();
  for (const c of [...cores]) await c.stop();
  rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

describe('the replies of routine runs', () => {
  it('reads each chat once, keeps none in memory, and not at all after a restart', async () => {
    const names = Array.from({ length: 12 }, (_, i) => `th_${i}`);
    seed(Object.fromEntries(names.map((k) => [k, [msg(k, `${k}_a`), msg(k, `${k}_b`, { status: 'error' })]])), names.flatMap((k): [string, string][] => [[k, `${k}_a`], [k, `${k}_b`]]));
    const core = open();
    // two windows at once share the reading
    const [one, two] = await Promise.all([statuses(core), statuses(core)]);
    expect(one).toEqual(names.flatMap(() => ['succeeded', 'failed']));
    expect(two).toEqual(one);
    expect(reads()).toBe(12);
    await statuses(core);
    await core.services.routines.runsSoon(T, T + 2);
    expect(reads()).toBe(12);
    expect(names.filter((k) => core.ctx.store.threads.loaded(k))).toEqual([]);
    await close(core);

    const next = open();
    expect(await statuses(next)).toEqual(one);
    expect(reads()).toBe(0);
  });

  it('says what loading every chat says, whatever the chat is like', async () => {
    const one = (k: string, o: Partial<Message> = {}): [string, Message[]] => [k, [msg(k, `${k}_u`, { role: 'user' }), msg(k, `${k}_r`, o)]];
    const chats: Record<string, Message[] | string> = Object.fromEntries([
      one('ok'), one('error', { status: 'error' }), one('said', { error: 'quota' }), one('stopped', { status: 'cancelled' }), one('cut', { status: 'streaming' }),
      one('user', { role: 'user' }), one('bad', { status: 'nonsense' as Message['status'] }),
    ]);
    chats.twice = [msg('twice', 'twice_r'), msg('twice', 'twice_r', { status: 'error' })];
    chats.deleted = [msg('deleted', 'other')];
    chats.torn = '{"thread":{'; chats.nothing = 'null'; chats.nolist = '{"messages":7}';
    seed(chats, [...Object.keys(chats), 'gone'].map((k) => [k, `${k}_r`]));
    writeFileSync(`${chatFile('torn')}.bak`, JSON.stringify({ thread: thread('torn'), messages: [msg('torn', 'torn_r')], archive: [] }));
    const core = open();
    const got = await statuses(core);
    expect(got).toEqual(['succeeded', 'failed', 'failed', 'cancelled', 'cancelled', 'failed', 'failed', 'failed', 'failed', 'succeeded', 'failed', 'failed', 'failed']);
    expect(byLoading(core)).toEqual(got);
  });

  it('follows the chat: a reply deleted, a chat deleted, and a file changed while this Labib was closed', async () => {
    seed({ a: [msg('a', 'a_r'), msg('a', 'a_2')], b: [msg('b', 'b_r')], c: [msg('c', 'c_r')] }, [['a', 'a_r'], ['a', 'a_2'], ['b', 'b_r'], ['c', 'c_r']]);
    const core = open();
    expect(await statuses(core)).toEqual(['succeeded', 'succeeded', 'succeeded', 'succeeded']);
    core.ctx.store.threads.removeMessage('a', 'a_r');
    core.ctx.store.threads.delete('b');
    expect(await statuses(core)).toEqual(['failed', 'succeeded', 'failed', 'succeeded']);
    // the chat leaves memory (nothing does that today): what was found before it changed doesn't come back
    core.ctx.store.threads.flush();
    core.ctx.store.threads.evict(new Set());
    expect(await statuses(core)).toEqual(['failed', 'succeeded', 'failed', 'succeeded']);
    await close(core);

    // an older Labib, which doesn't know the memo, went on with the chat
    writeFileSync(chatFile('c'), JSON.stringify({ thread: thread('c'), messages: [msg('c', 'c_r', { status: 'error', error: 'quota' }), msg('c', 'c_2')], archive: [] }));
    expect(await statuses(open())).toEqual(['failed', 'succeeded', 'failed', 'failed']);
  });

  it('starts over when its own file is damaged', async () => {
    seed({ a: [msg('a', 'a_r')] }, [['a', 'a_r']]);
    for (const text of ['{"a":{"mti', '[]', '{"a":{}}', '{"a":null}', '7']) {
      writeFileSync(join(root, 'data', 'routine-replies.json'), text);
      const core = open();
      expect(await statuses(core)).toEqual(['succeeded']);
      await close(core);
    }
  });

  it('lets other work go first between chats', async () => {
    const names = Array.from({ length: 10 }, (_, i) => `th_${i}`);
    seed(Object.fromEntries(names.map((k) => [k, [msg(k, `${k}_r`)]])), names.map((k) => [k, `${k}_r`]));
    const core = open();
    // a slow disk: each look at the clock finds the slice used up
    let clock = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => (clock += 100));
    const seen: number[] = [];
    const watch = () => { seen.push(reads()); if (reads() < 10) setImmediate(watch); };
    setImmediate(watch);
    await statuses(core);
    expect(new Set(seen).size).toBeGreaterThanOrEqual(9);
  });
});
