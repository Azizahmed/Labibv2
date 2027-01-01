/**
 * LABIB: the owner's choice of OpenCode's free model (`freeDefault.ts`) on a computer: read from the backend, kept for
 * when there is no internet, never a paid or unknown model; chats Labib picked for follow it at their next turn, in the
 * same conversation, and a person's own pick stays, Big Pickle included.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FREE_MODELS_PREFERRED, freeModelsPreferred, setFreeModelChoices } from '@appubot/protocol';
import { createCore, type Core } from '../app';
import type { CoreDeps } from '../context';
import { FakeRuntime } from '../testing/fakeRuntime';
import { silentLogger } from '../util';

const EMBER = 'opencode/muse-ember-1.1-free', DEEPSEEK = 'opencode/deepseek-v4.1-flash-free', PICKLE = 'opencode/big-pickle', HY4 = 'opencode/hy4-flash-free';

let core: Core | undefined;
let runtime: FakeRuntime;
let root: string | undefined;
/** what this computer's OpenCode takes (a session that lists only the person's own models tries the names unlisted) */
let has: Set<string>;
/** the backend: its answer, and what it was asked */
let answer: () => Response | Promise<Response>;
let asked: { url: string; init?: RequestInit }[];

const file = () => join(root!, 'data', 'free-models.json');
const kept = () => JSON.parse(readFileSync(file(), 'utf8')) as { first?: string | null; second?: string | null; notedAt?: number };

async function start(over: Partial<CoreDeps> = {}): Promise<Core> {
  root ??= mkdtempSync(join(tmpdir(), 'labib-free-'));
  core = createCore({
    paths: { dataDir: join(root, 'data'), botsRoot: join(root, 'bots'), filesDir: join(root, 'data', 'files'), logsDir: join(root, 'logs'), bridgePath: '/nonexistent/bridge.mjs' },
    runtime: (hooks) => {
      runtime = new FakeRuntime(hooks);
      const set = runtime.setModel.bind(runtime);
      runtime.setModel = async (sid, id) => { if (!has.has(id)) throw new Error(`model not found: ${id}`); return set(sid, id); };
      runtime.reply = () => 'Hi.';
      return runtime;
    },
    openExternal: () => undefined, openTerminal: () => undefined, nativeNotify: async () => ({ shown: true }),
    version: '0.0.0-test', hostName: 'Test Mac', log: silentLogger, validate: true, port: 0, quiet: true,
    computerBackends: () => [], helperTransport: () => null, cloudBackendUrl: 'https://cloud.test/',
    cloudFetch: (async (url: string, init?: RequestInit) => { asked.push({ url, init }); return answer(); }) as typeof fetch,
    ...over,
  });
  await core.start();
  return core;
}
async function again(over: Partial<CoreDeps> = {}): Promise<Core> { await core!.stop(); setFreeModelChoices([]); return start(over); }

const say = async (threadId: string, text = 'hi') => {
  const s = core!.services;
  const before = s.threads.messages(threadId).filter((m) => m.role === 'agent').length;
  s.chat.send({ threadId, text, attachments: [], images: [] }, 'desktop');
  const end = Date.now() + 4000;
  while (s.threads.messages(threadId).filter((m) => m.role === 'agent' && m.status === 'complete').length <= before) { if (Date.now() > end) throw new Error('timed out'); await new Promise((r) => setTimeout(r, 10)); }
  return s.threads.get(threadId)!;
};
const chatOn = (modelId?: string, freePick?: string) => {
  const s = core!.services;
  const t = s.threads.chatFor(s.bots.list()[0]!.id);
  s.bots.update(t.botId, { providerId: 'opencode', modelId: '' });
  return s.threads.update(t.id, { providerId: 'opencode', modelId, freePick });
};
const choose = async (first: string | null, second: string | null = null) => { answer = () => Response.json({ first, second }); return core!.services.freeDefault.refresh(); };

beforeEach(() => { asked = []; has = new Set([EMBER, DEEPSEEK, PICKLE, HY4]); answer = () => Response.json({ first: null, second: null }); setFreeModelChoices([]); });
afterEach(async () => {
  await core?.stop();
  core = undefined;
  if (root) rmSync(root, { recursive: true, force: true });
  root = undefined;
  setFreeModelChoices([]);
});

describe('reading the choice', () => {
  it('asks its backend and says nothing of the person or the computer', async () => {
    await start();
    expect(await choose(HY4, DEEPSEEK)).toBe(true);
    expect(asked).toHaveLength(1);
    expect(asked[0]!.url).toBe('https://cloud.test/v1/free-models');
    expect(asked[0]!.init?.method ?? 'GET').toBe('GET');
    expect(asked[0]!.init?.body).toBeUndefined();
    expect(asked[0]!.init?.headers).toEqual({ accept: 'application/json' });
    expect(freeModelsPreferred().slice(0, 3)).toEqual([HY4, DEEPSEEK, EMBER]);
    expect(kept()).toMatchObject({ first: HY4, second: DEEPSEEK });
  });

  it('keeps the last answer for a start without internet; with none ever read, the built-in list holds', async () => {
    await start();
    expect(freeModelsPreferred()).toEqual([...FREE_MODELS_PREFERRED]);
    await choose(HY4);
    await again();
    expect(freeModelsPreferred()[0]).toBe(HY4);
    answer = () => { throw new Error('offline'); };
    expect(await core!.services.freeDefault.refresh()).toBe(false);
    expect(freeModelsPreferred()[0]).toBe(HY4);
    // the owner's choice taken back: the built-in list again
    await choose(null);
    expect(freeModelsPreferred()).toEqual([...FREE_MODELS_PREFERRED]);
  });

  it('a bad answer changes nothing and is never kept, and a spoiled file is no choice', async () => {
    await start();
    await choose(HY4, DEEPSEEK);
    const bad: (() => Response)[] = [
      () => Response.json({ first: 'opencode/muse-ember-1.1', second: null }), () => Response.json({ first: EMBER, second: 'opencode/claude-opus-5-6' }),
      () => Response.json({ first: 'github-copilot/x-free' }), () => Response.json([]), () => new Response('<html>'), () => new Response('{}', { status: 404 }),
      () => Response.json({ first: EMBER, second: null, more: 'x'.repeat(5000) }),
    ];
    for (const b of bad) { answer = b; expect(await core!.services.freeDefault.refresh()).toBe(false); }
    expect(freeModelsPreferred().slice(0, 2)).toEqual([HY4, DEEPSEEK]);
    expect(kept()).toMatchObject({ first: HY4, second: DEEPSEEK });
    for (const text of ['null', 'x', '{"first":"opencode/muse-ember-1.1"}']) {
      writeFileSync(file(), text);
      await again();
      expect(freeModelsPreferred(), text).toEqual([...FREE_MODELS_PREFERRED]);
    }
  });
});

describe('who follows it', () => {
  it('a new chat starts on the first choice, else the second, else the best free one left', async () => {
    await start();
    await choose(HY4, DEEPSEEK);
    expect(await say(chatOn().id)).toMatchObject({ modelId: HY4, freePick: HY4 });
    has.delete(HY4);
    await again();
    expect((await say(chatOn().id)).modelId).toBe(DEEPSEEK);
    has.delete(DEEPSEEK);
    await again();
    expect((await say(chatOn().id)).modelId).toBe(EMBER);
  });

  it('a model a person chose that is gone is said once in the reply, with the one that answered', async () => {
    await start();
    await choose(HY4);
    const GONE = 'opencode/minimax-m3.1-flash-free'; // among the retired ones
    const notes = (id: string) => core!.services.threads.messages(id).flatMap((m) => m.parts).filter((p) => p.type === 'system');
    const t = chatOn(GONE);
    expect((await say(t.id)).modelId).toBe(HY4);
    expect(notes(t.id)).toEqual([expect.objectContaining({ level: 'info', model: expect.objectContaining({ modelId: HY4, gone: expect.stringMatching(/minimax/i) }) })]);
    await say(t.id, 'and again');
    expect(notes(t.id)).toHaveLength(1);
    // Labib's own pick moving is no news to anyone
    await again();
    const own = chatOn(GONE, GONE);
    const before = notes(own.id).length;
    await say(own.id);
    expect(notes(own.id)).toHaveLength(before);
  });

  it('a chat Labib picked for moves at its next turn, in the same conversation, whether its agent is up or not', async () => {
    await start();
    const t = chatOn();
    const first = await say(t.id);
    expect(first).toMatchObject({ modelId: EMBER, freePick: EMBER });
    await choose(HY4);
    expect(core!.services.threads.get(t.id)!.modelId).toBe(EMBER); // nothing moves on its own
    const moved = await say(t.id, 'and now');
    expect(moved).toMatchObject({ modelId: HY4, freePick: HY4, acpSessionId: first.acpSessionId });
    expect(runtime.created).toHaveLength(1);
    // and after a restart: the session is resumed, then put on the new choice
    await choose(DEEPSEEK);
    await again();
    expect(await say(t.id, 'after')).toMatchObject({ modelId: DEEPSEEK, freePick: DEEPSEEK });
    expect(runtime.created[0]!.resumeSessionId).toBe(first.acpSessionId);
  });

  it('a person’s own pick stays, Big Pickle and Labib’s own choice included', async () => {
    await start();
    const s = core!.services;
    const t = chatOn();
    await say(t.id);
    for (const own of [PICKLE, EMBER]) {
      expect(await s.chat.setModel(t.id, own)).toMatchObject({ modelId: own });
      expect(s.threads.get(t.id)!.freePick).toBeUndefined();
      await choose(HY4);
      expect((await say(t.id, own)).modelId).toBe(own);
      await choose(DEEPSEEK);
      expect((await say(t.id, `${own} still`)).modelId).toBe(own);
    }
    await again();
    expect((await say(t.id, 'after a restart')).modelId).toBe(EMBER);
    // a new chat of the bot borrows the pick with whose it was
    expect(core!.services.threads.create({ botId: t.botId })).toMatchObject({ modelId: EMBER });
    expect(core!.services.threads.create({ botId: t.botId }).freePick).toBeUndefined();
  });

  it('a model picked for the agent itself is its person’s, though Labib had put the chat on the same one', async () => {
    await start();
    const t = chatOn();
    await say(t.id);
    core!.services.bots.update(t.botId, { modelId: EMBER });
    await choose(HY4);
    expect((await say(t.id, 'x')).modelId).toBe(EMBER);
  });

  it('a model picked while the agent is starting is the person’s', async () => {
    await start();
    const t = chatOn();
    let go!: () => void;
    runtime.gate = new Promise<void>((r) => { go = r; });
    const said = say(t.id);
    await new Promise((r) => setTimeout(r, 50));
    await core!.services.chat.setModel(t.id, PICKLE);
    go();
    expect(await said).toMatchObject({ modelId: PICKLE });
    expect(core!.services.threads.get(t.id)!.freePick).toBeUndefined();
  });
});

describe('chats from before Labib noted its picks', () => {
  it('Big Pickle moves where the agent has no model of its own; anything else stays; looked at once', async () => {
    await start();
    const s = core!.services;
    const own = s.bots.create({ name: 'Own', providerId: 'opencode', modelId: PICKLE });
    const theirs = s.threads.chatFor(own.id);
    const old = chatOn(PICKLE);
    const other = s.threads.create({ botId: old.botId });
    s.threads.update(other.id, { modelId: DEEPSEEK, freePick: undefined });
    expect(theirs.modelId).toBe(PICKLE);
    writeFileSync(file(), '{}');
    await again();
    const get = (id: string) => core!.services.threads.get(id)!;
    expect([get(old.id).freePick, get(theirs.id).freePick, get(other.id).freePick]).toEqual([PICKLE, undefined, undefined]);
    expect((await say(old.id)).modelId).toBe(EMBER);
    expect((await say(theirs.id)).modelId).toBe(PICKLE);
    expect((await say(other.id)).modelId).toBe(DEEPSEEK);
    // from now on a pick is noted as it is made: a second start marks nothing
    expect(existsSync(file()) && kept().notedAt).toBeGreaterThan(0);
    await core!.services.chat.setModel(old.id, PICKLE);
    await again();
    expect(get(old.id).freePick).toBeUndefined();
    expect((await say(old.id, 'mine')).modelId).toBe(PICKLE);
  });
});
