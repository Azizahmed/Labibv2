/**
 * LABIB: `run_routine` (item 75): an agent runs a routine now through the gateway as role `agent`. The routine's prompt
 * lands in its agent's chat as a routine's run; the owner can't call the agent's method; a routine can't start itself
 * from its own run, nor run twice within a minute.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import WebSocket from 'ws';
import { GatewayClient } from '@appubot/client';
import type { Bot } from '@appubot/protocol';
import { createCore, type Core } from '../app';
import { FakeRuntime } from '../testing/fakeRuntime';
import { silentLogger } from '../util';
import { ROUTINE_RUN_GAP_MS } from './agentBridge';

const WS = WebSocket as unknown as typeof globalThis.WebSocket;
let core: Core;
let runtime: FakeRuntime;
let root: string;
let bot: Bot;
const clients: GatewayClient[] = [];

const until = async (test: () => boolean, ms = 4000) => {
  const end = Date.now() + ms;
  while (!test()) { if (Date.now() > end) throw new Error('timed out'); await new Promise((r) => setTimeout(r, 10)); }
};

function connect(token: string, id: string): Promise<GatewayClient> {
  const c = new GatewayClient({ baseUrl: `http://127.0.0.1:${core.gateway.port}`, token, device: { id, name: id, platform: 'cli' }, WebSocketImpl: WS, callTimeoutMs: 10_000 });
  clients.push(c);
  return new Promise((resolve, reject) => {
    const off = c.onState((s, err) => {
      if (s === 'connected') { off(); resolve(c); }
      if (s === 'unauthorized') { off(); reject(new Error(`unauthorized: ${err}`)); }
    });
    c.connect();
  });
}

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'labib-routines-run-'));
  core = createCore({
    paths: { dataDir: join(root, 'data'), botsRoot: join(root, 'bots'), filesDir: join(root, 'data', 'files'), logsDir: join(root, 'logs'), bridgePath: '/nonexistent/bridge.mjs' },
    runtime: (hooks) => (runtime = new FakeRuntime(hooks)),
    openExternal: () => undefined, openTerminal: () => undefined, nativeNotify: async () => ({ shown: true }),
    version: '0.0.0-test', hostName: 'Test Mac', log: silentLogger, validate: true, port: 0, host: '127.0.0.1', quiet: true,
    computerBackends: () => [], helperTransport: () => null,
  });
  await core.start();
  bot = core.services.bots.list()[0]!;
});

afterAll(async () => {
  for (const c of clients) c.close();
  await core.stop();
  rmSync(root, { recursive: true, force: true });
});

describe('run_routine: an agent runs a routine now', () => {
  it('sends the routine’s prompt to its chat as a run, for the agent and never for the owner’s token', async () => {
    const thread = core.services.threads.chatFor(bot.id);
    const r = core.services.routines.create({ botId: bot.id, name: 'Al-Hilal news', prompt: 'Today’s club news, each item with its source and date', schedule: '0 9 * * *', enabled: true, deliverTo: 'thread' });
    const agent = await connect(core.ctx.auth.issueAgentToken({ threadId: thread.id, botId: bot.id }), 'agent-run');
    const owner = await connect(core.ownerToken, 'owner-run');

    await expect(owner.call('agent.routines.run', { id: r.id })).rejects.toMatchObject({ code: 'forbidden' });
    expect(core.services.routines.list().find((x) => x.id === r.id)!.lastRunAt).toBeUndefined();

    runtime.reply = () => 'Three items today.';
    const ran = await agent.call('agent.routines.run', { id: r.id });
    expect(ran).toMatchObject({ id: r.id, when: expect.any(String), lastThreadId: thread.id });
    expect(ran.lastRunAt).toBeGreaterThan(Date.now() - 5000);
    // its schedule stays as it was
    expect(ran.schedule).toBe('0 9 * * *');
    await until(() => core.services.threads.messages(thread.id).some((m) => m.role === 'agent' && m.status === 'complete'));
    expect(core.services.threads.messages(thread.id).find((m) => m.role === 'user')).toMatchObject({ via: 'routine', routine: { id: r.id, name: 'Al-Hilal news' } });

    // again at once, asked from another agent's chat: refused, and nothing more is sent
    const other = core.services.bots.create({ name: 'Other', providerId: bot.providerId });
    const otherAgent = await connect(core.ctx.auth.issueAgentToken({ threadId: core.services.threads.chatFor(other.id).id, botId: other.id }), 'agent-other');
    const sent = core.services.threads.messages(thread.id).filter((m) => m.role === 'user').length;
    await expect(otherAgent.call('agent.routines.run', { id: r.id })).rejects.toMatchObject({ code: 'busy' });
    expect(core.services.threads.messages(thread.id).filter((m) => m.role === 'user').length).toBe(sent);
  });

  it('refuses a routine starting itself from its own run, however long ago it ran', async () => {
    const thread = core.services.threads.chatFor(bot.id);
    const r = core.services.routines.list()[0]!;
    // the chat's latest message from the person's side is this routine's own run, a long while ago
    core.services.routines.update(r.id, { lastRunAt: Date.now() - 10 * ROUTINE_RUN_GAP_MS });
    const agent = await connect(core.ctx.auth.issueAgentToken({ threadId: thread.id, botId: bot.id }), 'agent-self');
    await expect(agent.call('agent.routines.run', { id: r.id })).rejects.toMatchObject({ code: 'forbidden', message: expect.stringContaining('own run') });

    // once the person has written since, running it is theirs to ask for
    runtime.reply = () => 'ok';
    core.services.chat.send({ threadId: thread.id, text: 'Run the news routine now', attachments: [], images: [] }, 'desktop');
    await until(() => core.services.threads.messages(thread.id).at(-1)?.status === 'complete');
    await expect(agent.call('agent.routines.run', { id: r.id })).resolves.toMatchObject({ id: r.id });
    await expect(agent.call('agent.routines.run', { id: 'rtn_none' })).rejects.toMatchObject({ code: 'not_found' });
  });
});
