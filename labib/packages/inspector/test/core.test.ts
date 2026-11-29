/**
 * The Inspector plugged into a real AppuBot core the way the app does it (`CoreDeps.inspector`): its hooks in the chat
 * service and the gateway record a chat's ACP traffic, its session's life and the bot's gateway calls, and the
 * `inspector.*` methods answer the computer's own window alone.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import WebSocket from 'ws';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AcpTrace, CreateSessionOptions, PromptBlock, PromptResult, SessionInfo } from '@appubot/agent-runtime';
import { GatewayClient } from '@appubot/client';
import type { MethodName } from '@appubot/protocol';
import { createCore, type Core } from '../../../../apps/desktop/src/main/core/app';
import { checkRole, type CallCtx } from '../../../../apps/desktop/src/main/core/handlers';
import { FakeRuntime } from '../../../../apps/desktop/src/main/core/testing/fakeRuntime';
import { silentLogger } from '../../../../apps/desktop/src/main/core/util';
import { createInspectorHost, type LabibInspector } from '../src';

/** the fake agent, speaking ACP on the session's tap as a real one would around each turn */
class TracingRuntime extends FakeRuntime {
  traces = new Map<string, AcpTrace>();
  private rpc = 100;
  override async createSession(opts: CreateSessionOptions): Promise<SessionInfo> {
    const info = await super.createSession(opts);
    if (opts.trace) {
      this.traces.set(info.id, opts.trace);
      opts.trace('send', { jsonrpc: '2.0', id: 1, method: 'session/new', params: { cwd: opts.cwd, mcpServers: (opts.mcpServers ?? []).map((s) => ({ name: s.name, env: Object.entries('env' in s ? s.env : {}).map(([name, value]) => ({ name, value })) })) } });
      opts.trace('recv', { jsonrpc: '2.0', id: 1, result: { sessionId: info.id } });
    }
    return info;
  }
  override async prompt(sessionId: string, blocks: PromptBlock[]): Promise<PromptResult> {
    const trace = this.traces.get(sessionId);
    const id = ++this.rpc;
    trace?.('send', { jsonrpc: '2.0', id, method: 'session/prompt', params: { sessionId, prompt: blocks } });
    trace?.('recv', { jsonrpc: '2.0', method: 'session/update', params: { sessionId, update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'Hi ' } } } });
    trace?.('recv', { jsonrpc: '2.0', method: 'session/update', params: { sessionId, update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'there' } } } });
    trace?.('recv', { jsonrpc: '2.0', method: 'session/update', params: { sessionId, update: { sessionUpdate: 'tool_call', toolCallId: 'c1', title: 'Read secrets', kind: 'read', status: 'completed', rawOutput: { text: 'ANTHROPIC_API_KEY=sk-ant-api03-SECRETSECRETSECRETSECRET' } } } });
    const res = await super.prompt(sessionId, blocks);
    trace?.('recv', { jsonrpc: '2.0', id, result: { stopReason: res.stopReason } });
    return res;
  }
}

const until = async (ok: () => boolean, ms = 5000): Promise<void> => {
  const t0 = Date.now();
  while (!ok()) {
    if (Date.now() - t0 > ms) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 20));
  }
};

describe('the Inspector in the core', () => {
  const root = mkdtempSync(join(tmpdir(), 'labib-inspector-core-'));
  let core: Core;
  let runtime!: TracingRuntime;
  let host!: LabibInspector;
  const clients: GatewayClient[] = [];

  const connect = async (token: string, id: string): Promise<GatewayClient> => {
    const c = new GatewayClient({
      baseUrl: `http://127.0.0.1:${core.gateway.port}`, token, device: { id, name: id, platform: 'cli' },
      WebSocketImpl: WebSocket as unknown as typeof globalThis.WebSocket, callTimeoutMs: 15_000,
    });
    clients.push(c);
    await new Promise<void>((resolve, reject) => {
      const off = c.onState((s, err) => { if (s === 'connected') { off(); resolve(); } if (s === 'unauthorized') { off(); reject(new Error(`unauthorized: ${err}`)); } });
      c.connect();
    });
    return c;
  };

  beforeAll(async () => {
    const dataDir = join(root, 'data');
    core = createCore({
      paths: { dataDir, botsRoot: join(root, 'bots'), filesDir: join(dataDir, 'files'), logsDir: join(root, 'logs'), bridgePath: '/nonexistent/bridge.mjs' },
      runtime: (hooks) => (runtime = new TracingRuntime(hooks)),
      openExternal: () => undefined, openTerminal: () => undefined, nativeNotify: () => undefined,
      version: '0.0.0-test', hostName: 'test-mac', log: silentLogger, validate: true, port: 0, quiet: true,
      computerBackends: () => [], helperTransport: () => null,
      inspector: (ctx) => (host = createInspectorHost({ dataDir: ctx.paths.dataDir })),
    });
    await core.start();
    await core.services.providers.refresh();
  });
  afterAll(async () => {
    for (const c of clients) c.close();
    await core.stop();
    rmSync(root, { recursive: true, force: true });
  });

  it('records nothing while off, then a chat’s ACP traffic, its session’s life and the bot’s gateway calls once on', async () => {
    const owner = await connect(core.ownerToken, 'window');
    expect(await owner.call('inspector.set', {})).toEqual({ enabled: false, events: 0, threads: 0 });
    const bot = core.services.bots.list()[0]!;
    const thread = core.services.threads.chatFor(bot.id);
    runtime.reply = () => 'Hi there';

    // off: a turn leaves nothing behind
    core.services.chat.send({ botId: bot.id, text: 'first' });
    await until(() => runtime.prompts.length === 1 && !core.services.chat.isBusy(thread.id));
    expect((await owner.call('inspector.read', { threadId: thread.id })).events).toEqual([]);

    expect(await owner.call('inspector.set', { enabled: true })).toMatchObject({ enabled: true });
    // the window waits for the next entry while the bot works (the live view)
    const live = owner.call('inspector.read', { threadId: thread.id, waitMs: 5000 }, { timeoutMs: 10_000 });
    core.services.chat.send({ botId: bot.id, text: 'second, with the key sk-ant-api03-PROMPTPROMPTPROMPTPROMPT' });
    expect((await live).events.length).toBeGreaterThan(0);
    await until(() => runtime.prompts.length === 2 && !core.services.chat.isBusy(thread.id));

    // the bot's own calls, through its token as the MCP bridge makes them
    const agent = await connect(core.ctx.auth.issueAgentToken({ threadId: thread.id, botId: bot.id }), 'bridge');
    await agent.call('agent.memory.read', {});
    await expect(agent.call('agent.bots.get', { id: 'nope' } as never)).rejects.toThrow();

    const { events } = await owner.call('inspector.read', { threadId: thread.id });
    const rows = events.map((e) => `${e.source}:${e.kind}:${e.method ?? ''}`);
    expect(rows).toEqual(expect.arrayContaining([
      'acp:prompt:session/prompt', 'acp:message:session/update', 'acp:tool:session/update', 'acp:result:session/prompt',
      'gateway:gateway:agent.memory.read', 'gateway:error:agent.bots.get',
    ]));
    const message = events.find((e) => e.kind === 'message')!;
    expect(message).toMatchObject({ label: 'Hi there', count: 2, threadId: thread.id, botId: bot.id });
    const result = events.find((e) => e.kind === 'result')!;
    expect(result.label).toBe('stop: end_turn');
    expect(result.durationMs).toBeTypeOf('number');
    expect(events.find((e) => e.method === 'agent.memory.read' && e.dir === 'recv')!.durationMs).toBeTypeOf('number');
    // no secret got in: the key in the prompt and in the tool's output
    const all = JSON.stringify(events);
    expect(all).not.toContain('PROMPTPROMPTPROMPT');
    expect(all).not.toContain('SECRETSECRETSECRET');
    // the bot's calls never show to the bot: none of the window's own
    expect(events.some((e) => e.method?.startsWith('inspector.'))).toBe(false);

    // the session's life: closed once idle, then started again for the next message, with its MCP servers (the
    // bridge's token redacted)
    core.services.chat.sessionIdleMs = 50;
    core.services.chat.send({ botId: bot.id, text: 'third' });
    await until(() => runtime.prompts.length === 3 && !core.services.chat.isBusy(thread.id));
    const lifeOf = async () => (await owner.call('inspector.read', { threadId: thread.id })).events.filter((e) => e.source === 'life').map((e) => e.method);
    let life: (string | undefined)[] = [];
    for (let i = 0; i < 100 && !life.includes('closed'); i++) { await new Promise((r) => setTimeout(r, 20)); life = await lifeOf(); }
    expect(life).toEqual(['idle', 'closed']);
    core.services.chat.sessionIdleMs = null;
    core.services.chat.send({ botId: bot.id, text: 'fourth' });
    await until(() => runtime.prompts.length === 4 && !core.services.chat.isBusy(thread.id));
    const fresh = (await owner.call('inspector.read', { threadId: thread.id })).events;
    expect(fresh.filter((e) => e.source === 'life').map((e) => e.method)).toEqual(['idle', 'closed', 'started']);
    const started = fresh.find((e) => e.method === 'started')!;
    expect(started.label).toMatch(/^session (started|resumed) · claude-code · .*MCP: appubot/);
    expect(JSON.stringify(started.data)).toContain('"APPUBOT_TOKEN":"[redacted]"');
    const newSession = fresh.find((e) => e.method === 'session/new' && e.dir === 'send')!;
    const env = (newSession.data as { params: { mcpServers: { env: { name: string; value: string }[] }[] } }).params.mcpServers[0]!.env;
    expect(env.find((v) => v.name === 'APPUBOT_TOKEN')!.value).toBe('[redacted]');
    // the session's token, wherever it is
    const token = runtime.created.at(-1)!.mcpServers!.map((m) => ('env' in m ? m.env.APPUBOT_TOKEN : undefined)).find(Boolean)!;
    expect(token.length).toBeGreaterThan(10);
    expect(JSON.stringify(fresh)).not.toContain(token);
    // every chat
    const everything = await owner.call('inspector.read', {});
    expect(everything.events.length).toBe(fresh.length);

    // clear the chat; off forgets the rest
    expect((await owner.call('inspector.set', { clear: true, threadId: thread.id })).threads).toBe(0);
    expect(await owner.call('inspector.set', { enabled: false })).toEqual({ enabled: false, events: 0, threads: 0 });
    expect(host.recorder.enabled).toBe(false);
  });

  it('answers the computer’s own window alone: not a bot, nor a phone, nor an owner phone of a cloud computer', async () => {
    const bot = core.services.bots.list()[0]!;
    const agent = await connect(core.ctx.auth.issueAgentToken({ threadId: core.services.threads.chatFor(bot.id).id, botId: bot.id }), 'bridge-2');
    await expect(agent.call('inspector.read', {})).rejects.toMatchObject({ code: 'forbidden' });
    await expect(agent.call('inspector.set', { enabled: true })).rejects.toMatchObject({ code: 'forbidden' });

    const role = (r: CallCtx['role'], deviceId: string) => (m: MethodName) => checkRole(m, {}, { role: r, deviceId });
    for (const m of ['inspector.read', 'inspector.set'] as const) {
      expect(() => role('full', 'phone-1')(m)).toThrow(/not allowed/);
      expect(() => role('limited', 'phone-2')(m)).toThrow(/not allowed/);
      expect(() => role('agent', 'agent')(m)).toThrow(/not allowed/);
      // a cloud computer's paired owner phone has everything else the window has, but not this
      expect(() => role('owner', 'phone-3')(m)).toThrow(/not allowed/);
      expect(() => role('owner', 'desktop')(m)).not.toThrow();
    }
  });
});
