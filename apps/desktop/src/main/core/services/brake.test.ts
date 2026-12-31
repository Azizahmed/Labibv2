/**
 * LABIB: Stop all agents, and the day's limit on automatic work (labib/packages/outward `Brake`), through the real core:
 * what is running ends, nothing an agent starts by itself goes in, what the person writes or runs still does, and no
 * bot, limited phone or team member can press or lift it.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Bot, Thread } from '@appubot/protocol';
import { createCore, type Core } from '../app';
import { checkRole } from '../handlers';
import { FakeRuntime } from '../testing/fakeRuntime';
import { silentLogger } from '../util';

let core: Core;
let root: string;
let ada: Bot, bo: Bot;
const notices: string[] = [];

const until = async (ok: () => boolean, ms = 5000) => { const t0 = Date.now(); while (!ok()) { if (Date.now() - t0 > ms) throw new Error('timed out'); await new Promise((r) => setTimeout(r, 15)); } };
const chat = (b: Bot): Thread => core.services.threads.chatFor(b.id);
const quiet = () => until(() => core.services.chat.busyThreads() === 0);
const words = (b: Bot) => core.services.threads.messages(chat(b).id, { limit: 50 }).map((m) => m.parts.map((p) => (p.type === 'text' ? p.text : '')).join('')).join('\n');
const routine = (o: { prompt: string }) => core.services.routines.create({ botId: ada.id, name: o.prompt, prompt: o.prompt, schedule: '0 9 * * *', enabled: true } as never);
const set = (p: { agentsPaused?: boolean; dailyOwnRuns?: number }) => core.services.settings.update(p);

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'appubot-brake-'));
  core = createCore({
    paths: { dataDir: join(root, 'data'), botsRoot: join(root, 'bots'), filesDir: join(root, 'data', 'files'), logsDir: join(root, 'logs'), bridgePath: '/nonexistent/bridge.mjs' },
    runtime: (hooks) => { const r = new FakeRuntime(hooks); r.reply = (text) => (text.includes('slow') ? undefined : 'ok'); return r; },
    openExternal: () => undefined, openTerminal: () => undefined, nativeNotify: (title: string) => { notices.push(title); return undefined; },
    version: '0.0.0-test', hostName: 'test-mac', log: silentLogger, validate: true, port: 0, quiet: true,
    computerBackends: () => [], helperTransport: () => null,
  });
  await core.start();
  await core.services.providers.refresh();
  ada = core.services.bots.update(core.services.bots.list()[0]!.id, { name: 'Ada' });
  bo = core.services.bots.create({ name: 'Bo', providerId: ada.providerId, computerUse: false });
});
afterAll(async () => { await core.stop(); rmSync(root, { recursive: true, force: true }); });
beforeEach(async () => { set({ agentsPaused: false, dailyOwnRuns: 0 }); await quiet(); });

describe('stop all agents', () => {
  it('lets a due routine go and refuses one agent’s message to another, while the person’s own go through', async () => {
    const r = routine({ prompt: 'the morning report' });
    await core.services.brake.stopAll();
    expect(core.services.settings.get().agentsPaused).toBe(true);
    const before = core.services.routines.runs(0, Date.now() + 1000).length;
    await core.services.routines.run(r.id, { due: true });
    const runs = core.services.routines.runs(0, Date.now() + 1000);
    expect([runs.length, runs.at(-1)!.status]).toEqual([before + 1, 'skipped']);
    await expect(core.services.agentBridge.messageBot({ botId: ada.id, threadId: chat(ada).id }, { bot: bo.id, text: 'psst' } as never)).rejects.toThrow(/stopped all agents/);
    await expect(core.services.agentBridge.runRoutine({ botId: ada.id, threadId: chat(ada).id }, r.id)).rejects.toThrow(/stopped all agents/);
    expect(words(bo)).not.toContain('psst');
    // the person: a message, and Run now
    core.services.chat.send({ botId: bo.id, text: 'hello Bo' } as never);
    await core.services.routines.run(r.id);
    await quiet();
    expect(words(bo)).toContain('hello Bo');
    expect(words(ada)).toContain('the morning report');
  });

  it('ends what is running now', async () => {
    core.services.chat.send({ botId: ada.id, text: 'a slow job' } as never);
    core.services.chat.send({ botId: bo.id, text: 'another slow job' } as never);
    await until(() => core.services.chat.busyThreads() === 2 && [ada, bo].every((b) => chat(b).status === 'running'));
    expect(await core.services.brake.stopAll()).toEqual({ stopped: 2 });
    await quiet();
    for (const b of [ada, bo]) expect(core.services.threads.messages(chat(b).id, { limit: 5 }).at(-1)!.status).toBe('cancelled');
  });

  it('pauses every goal, and one started meanwhile doesn’t go on', async () => {
    core.services.goals.start(chat(ada).id, 'write the book', 50);
    await core.services.brake.stopAll();
    expect(core.services.threads.require(chat(ada).id).goal).toMatchObject({ status: 'paused', note: 'Stopped by you' });
    await quiet();
    core.services.goals.start(chat(bo).id, 'and another', 50);
    await until(() => core.services.threads.require(chat(bo).id).goal?.status === 'paused');
    expect(core.services.threads.require(chat(bo).id).goal!.note).toBe('was stopped by you');
    await core.services.goals.act(chat(ada).id, 'clear');
    await core.services.goals.act(chat(bo).id, 'clear');
  });

  it('is off again with one setting, and the schedule goes on', async () => {
    const r = routine({ prompt: 'back to work' });
    await core.services.brake.stopAll();
    set({ agentsPaused: false });
    await core.services.routines.run(r.id, { due: true });
    await quiet();
    expect(words(ada)).toContain('back to work');
  });
});

describe('the day’s limit on automatic work', () => {
  it('counts what agents start, not what the person does, says so once, and holds the rest', async () => {
    const start = core.services.brake.state().today;
    core.services.chat.send({ botId: bo.id, text: 'mine' } as never);
    await quiet();
    expect(core.services.brake.state().today).toBe(start);
    set({ dailyOwnRuns: start + 2 });
    const r = routine({ prompt: 'check the inbox' });
    for (let i = 0; i < 2; i += 1) { await core.services.routines.run(r.id, { due: true }); await quiet(); }
    expect(core.services.brake.state()).toEqual({ why: 'limit', today: start + 2, limit: start + 2 });
    expect(notices.filter((n) => n.includes('today’s limit'))).toHaveLength(1);
    await core.services.routines.run(r.id, { due: true });
    expect(core.services.routines.runs(0, Date.now() + 1000).at(-1)!.status).toBe('skipped');
    // Run now is the person's own
    await core.services.routines.run(r.id);
    await quiet();
    expect(core.services.brake.state().today).toBe(start + 2);
    // raised: it goes on at once
    set({ dailyOwnRuns: start + 5 });
    expect(core.services.brake.state().why).toBeNull();
  });
});

describe('whose it is', () => {
  it('is the owner’s and their full phone’s; never a bot’s, a limited phone’s or a team member’s', () => {
    const calls = [['agents.stopAll', {}], ['settings.update', { agentsPaused: false }], ['settings.update', { dailyOwnRuns: 0 }]] as const;
    for (const [m, p] of calls) {
      expect(() => checkRole(m, p, { role: 'owner', deviceId: 'desktop' }), m).not.toThrow();
      expect(() => checkRole(m, p, { role: 'full', deviceId: 'phone' }), m).not.toThrow();
      expect(() => checkRole(m, p, { role: 'full', deviceId: 'phone', member: 'mem_1' } as never), m).toThrow();
      expect(() => checkRole(m, p, { role: 'limited', deviceId: 'phone' }), m).toThrow();
      expect(() => checkRole(m, p, { role: 'agent', deviceId: 'agent' }), m).toThrow();
    }
    expect(() => checkRole('agents.brake', {}, { role: 'agent', deviceId: 'agent' })).toThrow();
  });
});
