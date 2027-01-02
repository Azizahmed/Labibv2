/**
 * LABIB: a room's member (and a workflow's chat) keeps its agent between messages, whatever effort levels its model has.
 * A model with none used to be asked for one before every message, refused it, and its agent was started again each time.
 * The effort still reaches the agent everywhere it can: counted here in agent starts, never in time.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Bot, Group, Thread } from '@appubot/protocol';
import { createCore, type Core } from '../app';
import { FakeRuntime } from '../testing/fakeRuntime';
import { silentLogger } from '../util';

let core: Core;
let root: string;
let runtime: FakeRuntime;
let bots: Bot[];

const until = async (ok: () => boolean, ms = 10_000) => { const t0 = Date.now(); while (!ok()) { if (Date.now() - t0 > ms) throw new Error('timed out'); await new Promise((r) => setTimeout(r, 10)); } };

async function open(): Promise<void> {
  core = createCore({
    paths: { dataDir: join(root, 'data'), botsRoot: join(root, 'bots'), filesDir: join(root, 'data', 'files'), logsDir: join(root, 'logs'), bridgePath: '/nonexistent/bridge.mjs' },
    runtime: (hooks) => (runtime = new FakeRuntime(hooks)),
    openExternal: () => undefined, openTerminal: () => undefined, nativeNotify: () => undefined,
    version: '0.0.0-test', hostName: 'test-mac', log: silentLogger, validate: true, port: 0, quiet: true,
    computerBackends: () => [], helperTransport: () => null,
  });
  await core.start();
  await core.services.providers.refresh();
  runtime.reply = () => 'NO_REPLY';
  runtime.levels.set('plain', []).set('deep', ['low', 'medium', 'high']).set('two', ['low', 'high']);
}

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'labib-room-starts-'));
  await open();
  bots = Array.from({ length: 6 }, (_, i) => core.services.bots.create({ name: `Member${i}`, providerId: 'claude-code', computerUse: false }));
});
afterAll(async () => {
  await core.stop();
  rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

const threadOf = (g: Group, b: Bot): Thread => core.services.threads.list({ limit: 1000 }).find((t) => t.groupId === g.id && t.botId === b.id)!;
const sessionOf = (t: Thread) => runtime.sessions.get(core.services.threads.require(t.id).acpSessionId!)!;
/** One message to the room, answered: how many agents it started. */
async function say(g: Group, text = 'hello'): Promise<number> {
  const starts = runtime.created.length, asked = runtime.prompts.length;
  core.services.groups.send({ id: g.id, text });
  await until(() => runtime.prompts.length > asked && !core.services.groups.require(g.id).working.length);
  return runtime.created.length - starts;
}
const room = (n: number, patch: Partial<Group> = {}): Group => {
  const g = core.services.groups.create({ name: `Room of ${n}`, botIds: bots.slice(0, n).map((b) => b.id), leadId: bots[0]!.id });
  return Object.keys(patch).length ? core.services.groups.update(g.id, patch) : g;
};

describe('agent starts in a room', () => {
  for (const n of [1, 3, 6]) {
    it(`starts a member's agent once, not per message, on a model without effort levels (${n} in the room)`, async () => {
      const g = room(n, { providerId: 'claude-code', modelId: 'plain' });
      expect(await say(g)).toBe(1);
      for (let i = 0; i < 3; i++) expect(await say(g)).toBe(0);
      expect(threadOf(g, bots[0]!).efforts).toEqual([]);
    });
  }

  it('keeps two members\' agents when both are asked in each message', async () => {
    const g = room(3, { providerId: 'claude-code', modelId: 'plain' });
    const both = '@Member1 @Member2 hello';
    const one = async () => { const asked = runtime.prompts.length, starts = runtime.created.length; core.services.groups.send({ id: g.id, text: both }); await until(() => runtime.prompts.length === asked + 2 && !core.services.groups.require(g.id).working.length); return runtime.created.length - starts; };
    expect(await one()).toBe(2);
    expect(await one()).toBe(0);
    expect(await one()).toBe(0);
  });

  it('keeps the agent when its model has levels, but not the one asked for', async () => {
    const g = room(1, { providerId: 'claude-code', modelId: 'two', effort: 'medium' });
    expect(await say(g)).toBe(1);
    expect(await say(g)).toBe(0);
  });
});

describe('the effort still applies in a room', () => {
  it('on the first message of a new room, and when the room\'s effort changes', async () => {
    const g = room(1, { providerId: 'claude-code', modelId: 'deep', effort: 'low' });
    expect(await say(g)).toBe(1);
    expect(runtime.created.at(-1)).toMatchObject({ modelId: 'deep', effortId: 'low' });
    expect(sessionOf(threadOf(g, bots[0]!)).currentEffortId).toBe('low');
    core.services.groups.update(g.id, { effort: 'high' });
    expect(await say(g)).toBe(0);
    expect(sessionOf(threadOf(g, bots[0]!)).currentEffortId).toBe('high');
  });

  it('when a model with levels is swapped for one with none, and back', async () => {
    const g = room(1, { providerId: 'claude-code', modelId: 'deep', effort: 'high' });
    await say(g);
    core.services.groups.update(g.id, { modelId: 'plain' });
    expect(await say(g)).toBe(0);
    expect(sessionOf(threadOf(g, bots[0]!))).toMatchObject({ currentModelId: 'plain', efforts: [] });
    expect(await say(g)).toBe(0);
    core.services.groups.update(g.id, { modelId: 'deep' });
    expect(await say(g)).toBe(0);
    expect(sessionOf(threadOf(g, bots[0]!))).toMatchObject({ currentModelId: 'deep', currentEffortId: 'high' });
  });

  it('when that swap is made while its agent is closed', async () => {
    const g = room(1, { providerId: 'claude-code', modelId: 'plain', effort: 'high' });
    await say(g);
    sessionOf(threadOf(g, bots[0]!)).state = 'closed';
    core.services.groups.update(g.id, { modelId: 'deep' });
    expect(await say(g)).toBe(1);
    expect(runtime.created.at(-1)).toMatchObject({ modelId: 'deep', effortId: 'high' });
    expect(sessionOf(threadOf(g, bots[0]!)).currentEffortId).toBe('high');
  });

  it('when the room moves to another engine, and back', async () => {
    const g = room(1, { providerId: 'claude-code', modelId: 'plain', effort: 'low' });
    await say(g);
    core.services.groups.update(g.id, { providerId: 'codex', modelId: 'deep', effort: 'low' });
    expect(await say(g)).toBe(1);
    expect(runtime.created.at(-1)).toMatchObject({ providerId: 'codex', modelId: 'deep', effortId: 'low' });
    expect(sessionOf(threadOf(g, bots[0]!)).currentEffortId).toBe('low');
    core.services.groups.update(g.id, { providerId: 'claude-code', modelId: 'plain', effort: 'low' });
    expect(await say(g)).toBe(1);
    expect(await say(g)).toBe(0);
  });

  it('on the next message, when an agent reports its new model\'s levels late', async () => {
    const g = room(1, { providerId: 'claude-code', modelId: 'plain', effort: 'high' });
    await say(g);
    const s = sessionOf(threadOf(g, bots[0]!));
    runtime.levels.set('plain', ['low', 'high']);
    s.efforts = [{ id: 'low', name: 'Low' }, { id: 'high', name: 'High' }];
    runtime.hooks.onTurnOp(s.id, { op: 'efforts', efforts: s.efforts, currentEffortId: 'low' });
    expect(await say(g)).toBe(0);
    expect(s.currentEffortId).toBe('high');
    runtime.levels.set('plain', []);
  });
});

describe('a workflow\'s chat', () => {
  for (const [modelId, what] of [['plain', 'has no levels'], ['two', 'lacks the level asked for']] as const) {
    it(`keeps its agent between messages when its model ${what}`, async () => {
      const w = core.services.workflows.create({ name: `Flow ${modelId}`, nodes: [], edges: [] });
      const chats = core.services.workflowChat;
      const ask = async () => { const starts = runtime.created.length; await chats.send({ id: w.id, text: 'hi', steps: [], attachments: [] }); await until(() => !chats.get(w.id).working); return runtime.created.length - starts; };
      chats.pick(w.id, { providerId: 'claude-code', modelId, effort: 'medium' });
      expect(await ask()).toBe(1);
      expect(await ask()).toBe(0);
      expect(await ask()).toBe(0);
      // a model that has it gets it, on the running agent
      chats.pick(w.id, { providerId: 'claude-code', modelId: 'deep', effort: 'high' });
      expect(await ask()).toBe(0);
      expect(sessionOf(core.services.threads.require(chats.get(w.id).threadId!)).currentEffortId).toBe('high');
    });
  }
});

describe('after Labib starts again', () => {
  it('starts each member once, with the room\'s effort', async () => {
    const deep = room(1, { name: 'Deep', providerId: 'claude-code', modelId: 'deep', effort: 'low' });
    const plain = room(1, { name: 'Plain', providerId: 'claude-code', modelId: 'plain', effort: 'low' });
    await say(deep);
    await say(plain);
    await core.stop();
    await open();
    expect(await say(deep)).toBe(1);
    expect(runtime.created.at(-1)).toMatchObject({ modelId: 'deep', effortId: 'low' });
    expect(sessionOf(threadOf(deep, bots[0]!)).currentEffortId).toBe('low');
    expect(await say(plain)).toBe(1);
    expect(await say(plain)).toBe(0);
    // and a model with levels that replaces the one with none gets the effort
    core.services.groups.update(plain.id, { modelId: 'deep' });
    expect(await say(plain)).toBe(0);
    expect(sessionOf(threadOf(plain, bots[0]!)).currentEffortId).toBe('low');
  });
});
