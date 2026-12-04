/**
 * LABIB: a bot's outward actions (sending, posting, paying, deleting in the person's accounts) wait a countdown with
 * Undo in the core (labib/packages/outward). Through the real gateway, as a bot's bridge calls it: the action runs
 * only after the countdown, never after Undo, and no bot can reach Undo, the list or the setting.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import WebSocket from 'ws';
import { GatewayClient } from '@appubot/client';
import type { EventPayload, MethodParams } from '@appubot/protocol';
import { createCore, type Core } from '../app';
import { checkRole } from '../handlers';
import { FakeRuntime } from '../testing/fakeRuntime';
import { silentLogger } from '../util';

const WS = WebSocket as unknown as typeof globalThis.WebSocket;
const DELAY = 600;

let core: Core;
let root: string;
let owner: GatewayClient;
/** what the fake apps ran, by tool */
const ran: string[] = [];
const events: { event: string; payload: unknown }[] = [];

async function connectAs(token: string, id: string): Promise<GatewayClient> {
  const c = new GatewayClient({ baseUrl: `http://127.0.0.1:${core.gateway.port}`, token, device: { id, name: 'outward-test', platform: 'cli' }, WebSocketImpl: WS, callTimeoutMs: 30_000 });
  await new Promise<void>((resolve, reject) => {
    const off = c.onState((s, err) => { if (s === 'connected') { off(); resolve(); } if (s === 'unauthorized') { off(); reject(new Error(err)); } });
    c.connect();
  });
  return c;
}

function agentFor(botId: string): Promise<GatewayClient> {
  const t = core.services.threads.chatFor(botId);
  return connectAs(core.ctx.auth.issueAgentToken({ threadId: t.id, botId }), `agent-${botId}`);
}

const pendingOf = (tool: string) => events.find((e) => e.event === 'outward.pending' && (e.payload as EventPayload<'outward.pending'>).tools.includes(tool))?.payload as EventPayload<'outward.pending'> | undefined;
const settledOf = (id: string) => events.find((e) => e.event === 'outward.settled' && (e.payload as EventPayload<'outward.settled'>).id === id)?.payload as EventPayload<'outward.settled'> | undefined;
async function until<T>(f: () => T | undefined, ms = 5000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = f();
    if (v !== undefined) return v;
    if (Date.now() > end) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 10));
  }
}

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'labib-outward-'));
  core = createCore({
    paths: { dataDir: join(root, 'data'), botsRoot: join(root, 'bots'), filesDir: join(root, 'data', 'files'), logsDir: join(root, 'logs'), bridgePath: '/nonexistent/bridge.mjs' },
    runtime: (hooks) => new FakeRuntime(hooks),
    openExternal: () => undefined, openTerminal: () => undefined, nativeNotify: () => undefined,
    version: '0.0.0-test', hostName: 'test-mac', log: silentLogger, validate: true, port: 0, host: '127.0.0.1', quiet: true,
    computerBackends: () => [], helperTransport: () => null,
    undoDelayMs: DELAY,
  });
  await core.start();
  // the bot's apps, as Composio would run them: every tool allowed, each run recorded
  const apps = {
    checkTools: async (_bot: string, p: Pick<MethodParams<'agent.apps.execute'>, 'tools'>) => { if (p.tools.some((t) => t.tool_slug.startsWith('GITHUB_'))) throw Object.assign(new Error('GitHub isn\'t one of your apps'), { code: 'forbidden' }); },
    execute: async (_bot: string, p: MethodParams<'agent.apps.execute'>) => { ran.push(...p.tools.map((t) => t.tool_slug)); return { text: 'ok', isError: false }; },
  };
  (core.services as unknown as { composioFor: () => typeof apps }).composioFor = () => apps;
  core.ctx.bus.on((e) => { if (e.event.startsWith('outward.')) events.push({ event: e.event, payload: e.payload }); });
  owner = await connectAs(core.ownerToken, 'desktop');
}, 30_000);

afterAll(async () => {
  owner?.close();
  await core?.stop();
  rmSync(root, { recursive: true, force: true });
});

describe('outward actions wait with Undo', () => {
  it('runs a tool that only reads at once', async () => {
    const bot = core.services.bots.list()[0]!;
    const agent = await agentFor(bot.id);
    try {
      const at = Date.now();
      expect(await agent.call('agent.apps.execute', { tools: [{ tool_slug: 'GMAIL_FETCH_EMAILS', arguments: {} }] })).toEqual({ text: 'ok', isError: false });
      expect(Date.now() - at).toBeLessThan(DELAY);
      expect(ran).toContain('GMAIL_FETCH_EMAILS');
      expect(pendingOf('GMAIL_FETCH_EMAILS')).toBeUndefined();
    } finally { agent.close(); }
  });

  it('runs an email only once the countdown has ended', async () => {
    const bot = core.services.bots.list()[0]!;
    const agent = await agentFor(bot.id);
    try {
      const at = Date.now();
      const call = agent.call('agent.apps.execute', { tools: [{ tool_slug: 'GMAIL_SEND_EMAIL', arguments: { to: 'someone@example.com' } }] });
      const hold = await until(() => pendingOf('GMAIL_SEND_EMAIL'));
      expect(hold).toMatchObject({ botId: bot.id, kind: 'send', labels: ['Gmail · send email'], delayMs: DELAY });
      // counting down: listed for a phone that connects now, and not run yet
      expect((await owner.call('outward.list')).items.map((h) => h.id)).toEqual([hold.id]);
      expect(ran).not.toContain('GMAIL_SEND_EMAIL');
      expect(await call).toEqual({ text: 'ok', isError: false });
      expect(Date.now() - at).toBeGreaterThanOrEqual(DELAY - 20);
      expect(ran.filter((t) => t === 'GMAIL_SEND_EMAIL')).toHaveLength(1);
      expect(settledOf(hold.id)).toMatchObject({ outcome: 'done' });
      // gone: too late for Undo
      expect(await owner.call('outward.undo', { id: hold.id })).toEqual({ undone: false });
    } finally { agent.close(); }
  });

  it('never runs it after Undo, and the bot hears why', async () => {
    const bot = core.services.bots.list()[0]!;
    const agent = await agentFor(bot.id);
    try {
      const call = agent.call('agent.apps.execute', { tools: [{ tool_slug: 'SLACK_CHAT_POST_MESSAGE', arguments: { text: 'hi all' } }] });
      const hold = await until(() => pendingOf('SLACK_CHAT_POST_MESSAGE'));
      expect(await owner.call('outward.undo', { id: hold.id })).toEqual({ undone: true });
      const r = await call;
      expect(r.isError).toBe(true);
      expect(r.text).toMatch(/pressed Undo/);
      // well past the countdown: still never ran
      await new Promise((res) => setTimeout(res, DELAY * 2));
      expect(ran).not.toContain('SLACK_CHAT_POST_MESSAGE');
      expect(settledOf(hold.id)).toMatchObject({ outcome: 'undone', by: 'desktop' });
      expect((await owner.call('outward.list')).items).toEqual([]);
    } finally { agent.close(); }
  });

  it('drops it when the person stops the turn', async () => {
    const bot = core.services.bots.list()[0]!;
    const threadId = core.services.threads.chatFor(bot.id).id;
    const agent = await agentFor(bot.id);
    try {
      const call = agent.call('agent.apps.execute', { tools: [{ tool_slug: 'GOOGLEDRIVE_DELETE_FILE', arguments: { id: 'f1' } }] });
      const hold = await until(() => pendingOf('GOOGLEDRIVE_DELETE_FILE'));
      await owner.call('chat.cancel', { threadId });
      expect((await call).text).toMatch(/turn was stopped/);
      await new Promise((res) => setTimeout(res, DELAY * 2));
      expect(ran).not.toContain('GOOGLEDRIVE_DELETE_FILE');
      expect(settledOf(hold.id)).toMatchObject({ outcome: 'stopped' });
    } finally { agent.close(); }
  });

  it('refuses a tool the bot may not use at once, before any countdown', async () => {
    const bot = core.services.bots.list()[0]!;
    const agent = await agentFor(bot.id);
    try {
      const at = Date.now();
      await expect(agent.call('agent.apps.execute', { tools: [{ tool_slug: 'GITHUB_CREATE_AN_ISSUE_COMMENT', arguments: {} }] })).rejects.toThrow(/isn't one of your apps/);
      expect(Date.now() - at).toBeLessThan(DELAY);
      expect(pendingOf('GITHUB_CREATE_AN_ISSUE_COMMENT')).toBeUndefined();
    } finally { agent.close(); }
  });

  it('lets no bot undo, list or shorten its own countdown', async () => {
    const bot = core.services.bots.list()[0]!;
    const agent = await agentFor(bot.id);
    try {
      const call = agent.call('agent.apps.execute', { tools: [{ tool_slug: 'STRIPE_CREATE_REFUND', arguments: {} }] });
      const hold = await until(() => pendingOf('STRIPE_CREATE_REFUND'));
      await expect(agent.call('outward.undo', { id: hold.id })).rejects.toThrow(/not allowed/);
      await expect(agent.call('outward.list')).rejects.toThrow(/not allowed/);
      await expect(agent.call('settings.update', { undoSeconds: 3 })).rejects.toThrow(/not allowed/);
      expect(await call).toEqual({ text: 'ok', isError: false });
      expect(ran).toContain('STRIPE_CREATE_REFUND');
    } finally { agent.close(); }
    for (const m of ['outward.undo', 'outward.list'] as const) {
      expect(() => checkRole(m, { id: 'x' }, { role: 'agent', deviceId: 'agent' })).toThrow();
      expect(() => checkRole(m, { id: 'x' }, { role: 'owner', deviceId: 'desktop' })).not.toThrow();
      expect(() => checkRole(m, { id: 'x' }, { role: 'full', deviceId: 'phone' })).not.toThrow();
      expect(() => checkRole(m, { id: 'x' }, { role: 'limited', deviceId: 'phone' })).not.toThrow();
    }
    expect(() => checkRole('settings.update', { undoSeconds: 3 }, { role: 'agent', deviceId: 'agent' })).toThrow();
  });

  it('keeps the setting within its range, 8 seconds unless chosen', async () => {
    expect(core.services.settings.get().undoSeconds).toBe(8);
    await expect(owner.call('settings.update', { undoSeconds: 0 })).rejects.toThrow();
    await expect(owner.call('settings.update', { undoSeconds: 31 })).rejects.toThrow();
    expect((await owner.call('settings.update', { undoSeconds: 15 })).undoSeconds).toBe(15);
  });
});
