/**
 * LABIB: a bot's outward actions (sending, posting, paying, deleting in the person's accounts) wait a countdown with
 * Undo in the core (labib/packages/outward). Through the real gateway, as a bot's bridge calls it: the action runs
 * only after the countdown, never after Undo, and no bot can reach Undo, the list or the setting. The same for a shell
 * command that sends (the agent's permission request is answered only after the countdown) and for what a bot sends
 * into a Telegram group. (A web page's tools and buttons: labib/packages/webmcp/test/outward.test.ts.)
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import WebSocket from 'ws';
import { GatewayClient } from '@appubot/client';
import type { Bot, EventPayload, MethodParams } from '@appubot/protocol';
import { CLAUDE_ASK_RULES } from '@labib/outward';
import { createCore, type Core } from '../app';
import { checkRole } from '../handlers';
import { FakeRuntime } from '../testing/fakeRuntime';
import { silentLogger } from '../util';
import { outwardRecord } from './outwardRecord';

const WS = WebSocket as unknown as typeof globalThis.WebSocket;
const DELAY = 600;
/** the countdown now: a test that presses Undo gives itself time, or a busy machine is later than the countdown */
let delay = DELAY;
const TIME_TO_UNDO = 3_000;
/** a countdown no test outlives: what is done all the same did not wait for one, however slow the machine */
const NO_END = 600_000;
/** well past that countdown: what was undone would have gone by now */
const pastIt = () => new Promise((res) => setTimeout(res, TIME_TO_UNDO + DELAY));
afterEach(() => { delay = DELAY; });

let core: Core;
let runtime: FakeRuntime;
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
    runtime: (hooks) => (runtime = new FakeRuntime(hooks)),
    openExternal: () => undefined, openTerminal: () => undefined, nativeNotify: () => undefined,
    version: '0.0.0-test', hostName: 'test-mac', log: silentLogger, validate: true, port: 0, host: '127.0.0.1', quiet: true,
    computerBackends: () => [], helperTransport: () => null,
    get undoDelayMs() { return delay; },
  });
  await core.start();
  // the bot's apps, as Composio would run them: every tool allowed, each run recorded
  const apps = {
    checkTools: async (_bot: string, p: Pick<MethodParams<'agent.apps.execute'>, 'tools'>) => { if (p.tools.some((t) => t.tool_slug.startsWith('GITHUB_'))) throw Object.assign(new Error('GitHub isn\'t one of your apps'), { code: 'forbidden' }); },
    execute: async (_bot: string, p: MethodParams<'agent.apps.execute'>) => { ran.push(...p.tools.map((t) => t.tool_slug)); return { text: 'ok', isError: false }; },
    // a chat's session asks which apps its bot has (none here)
    botApps: () => [] as string[],
  };
  (core.services as unknown as { composioFor: () => typeof apps }).composioFor = () => apps;
  core.ctx.bus.on((e) => { if (e.event.startsWith('outward.')) events.push({ event: e.event, payload: e.payload }); });
  owner = await connectAs(core.ownerToken, 'desktop');
  // an agent on AppuBot's approvals (OpenCode, Cursor…): Full access answers its asks in the core
  await core.services.providers.upsert({ id: 'other', name: 'Other agent', command: 'fake-other', args: [], env: {} });
}, 30_000);

afterAll(async () => {
  owner?.close();
  await core?.stop();
  rmSync(root, { recursive: true, force: true });
});

describe('outward actions wait with Undo', () => {
  it('runs a tool that only reads at once', async () => {
    delay = NO_END;
    const bot = core.services.bots.list()[0]!;
    const agent = await agentFor(bot.id);
    try {
      expect(await agent.call('agent.apps.execute', { tools: [{ tool_slug: 'GMAIL_FETCH_EMAILS', arguments: {} }] })).toEqual({ text: 'ok', isError: false });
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
      // and it is on the record, which a restart reads back (never for a bot or a limited device)
      expect((await owner.call('outward.history')).items[0]).toMatchObject({ id: hold.id, botId: bot.id, bot: bot.name, kind: 'send', labels: ['Gmail · send email'], outcome: 'done' });
      expect(outwardRecord(core.ctx).list()).toEqual(core.services.outwardRecord.list());
      await expect((agent.call as (m: string) => Promise<unknown>)('outward.history')).rejects.toThrow(/not allowed/);
      expect(() => checkRole('outward.history', {}, { role: 'limited', deviceId: 'phone' })).toThrow();
      // gone: too late for Undo
      expect(await owner.call('outward.undo', { id: hold.id })).toEqual({ undone: false });
    } finally { agent.close(); }
  });

  it('never runs it after Undo, and the bot hears why', async () => {
    delay = TIME_TO_UNDO;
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
      await pastIt();
      expect(ran).not.toContain('SLACK_CHAT_POST_MESSAGE');
      expect(settledOf(hold.id)).toMatchObject({ outcome: 'undone', by: 'desktop' });
      expect((await owner.call('outward.list')).items).toEqual([]);
      // this computer has no network hold (only a cloud computer whose egress passed its self-test says so)
      expect((await owner.call('outward.list')).netHold).toBeUndefined();
    } finally { agent.close(); }
  });

  it('drops it when the person stops the turn', async () => {
    delay = TIME_TO_UNDO;
    const bot = core.services.bots.list()[0]!;
    const threadId = core.services.threads.chatFor(bot.id).id;
    const agent = await agentFor(bot.id);
    try {
      const call = agent.call('agent.apps.execute', { tools: [{ tool_slug: 'GOOGLEDRIVE_DELETE_FILE', arguments: { id: 'f1' } }] });
      const hold = await until(() => pendingOf('GOOGLEDRIVE_DELETE_FILE'));
      await owner.call('chat.cancel', { threadId });
      expect((await call).text).toMatch(/turn was stopped/);
      await pastIt();
      expect(ran).not.toContain('GOOGLEDRIVE_DELETE_FILE');
      expect(settledOf(hold.id)).toMatchObject({ outcome: 'stopped' });
    } finally { agent.close(); }
  });

  it('refuses a tool the bot may not use at once, before any countdown', async () => {
    delay = NO_END;
    const bot = core.services.bots.list()[0]!;
    const agent = await agentFor(bot.id);
    try {
      await expect(agent.call('agent.apps.execute', { tools: [{ tool_slug: 'GITHUB_CREATE_AN_ISSUE_COMMENT', arguments: {} }] })).rejects.toThrow(/isn't one of your apps/);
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

describe('a shell command that sends waits with Undo', () => {
  const botOn = (modeId: string, providerId = 'other'): Bot => core.services.bots.create({ name: `Shell ${modeId} ${Math.random()}`, providerId, modeId } as Parameters<typeof core.services.bots.create>[0]);
  const SEND = 'cd out && curl -X POST https://hooks.example.com/services/T0/B0/x -d \'{"text":"hi all"}\'';
  const idle = (bot: Bot) => vi.waitFor(() => { const th = core.services.threads.chatFor(bot.id); if (th.status === 'error') throw new Error(JSON.stringify(core.services.threads.history(bot.id, { limit: 3 }).messages.map((m) => m.error ?? m.parts.map((p) => p.type)))); expect(th.status).toBe('idle'); }, { timeout: 5000 });

  it('answers the agent only after the countdown on Full access, and Reject after Undo', async () => {
    delay = TIME_TO_UNDO;
    runtime.askKind = 'execute';
    runtime.askCommand = SEND;
    const bot = botOn('bypassPermissions');
    core.services.chat.send({ botId: bot.id, text: 'post it', attachments: [], images: [] });
    const hold = await until(() => pendingOf(SEND));
    expect(hold).toMatchObject({ botId: bot.id, kind: 'send', labels: ['curl · send request (hooks.example.com)'], actions: [{ app: 'curl', verb: 'send', object: 'request', to: 'hooks.example.com' }] });
    // not asked of the person: the countdown stands in for Full access's silent yes
    expect(core.services.chat.listPermissions().some((p) => p.botId === bot.id)).toBe(false);
    expect(await owner.call('outward.undo', { id: hold.id })).toEqual({ undone: true });
    await idle(bot);
    expect(runtime.lastChoice).toBe('reject');
    expect(settledOf(hold.id)).toMatchObject({ outcome: 'undone' });

    // the same, left to count down: allowed once the time is up
    runtime.lastChoice = undefined;
    delay = DELAY;
    const at = Date.now();
    const before = events.length;
    core.services.chat.send({ botId: bot.id, text: 'post it again', attachments: [], images: [] });
    const again = await until(() => events.slice(before).find((e) => e.event === 'outward.pending')?.payload as EventPayload<'outward.pending'> | undefined);
    expect(runtime.lastChoice).toBeUndefined();
    await idle(bot);
    expect(runtime.lastChoice).toBe('allow');
    expect(Date.now() - at).toBeGreaterThanOrEqual(DELAY - 20);
    expect(settledOf(again.id)).toMatchObject({ outcome: 'done' });
  });

  // LABIB: the network hold (apps/headless netHold.ts): a command that waited its countdown makes no second card there
  it('tells the network hold a command went once it was counted down, and not after Undo', async () => {
    const went: [string, string][] = [];
    delay = TIME_TO_UNDO;
    core.services.netHold = { commandWent: (threadId, command) => { went.push([threadId, command]); }, stop: async () => undefined };
    try {
      runtime.askKind = 'execute';
      runtime.askCommand = SEND;
      const bot = botOn('bypassPermissions');
      const threadId = core.services.threads.chatFor(bot.id).id;
      let before = events.length;
      core.services.chat.send({ botId: bot.id, text: 'post it', attachments: [], images: [] });
      const undone = await until(() => events.slice(before).find((e) => e.event === 'outward.pending')?.payload as EventPayload<'outward.pending'> | undefined);
      expect(await owner.call('outward.undo', { id: undone.id })).toEqual({ undone: true });
      delay = DELAY;
      await idle(bot);
      expect(went).toEqual([]);
      before = events.length;
      core.services.chat.send({ botId: bot.id, text: 'post it again', attachments: [], images: [] });
      await until(() => events.slice(before).find((e) => e.event === 'outward.pending'));
      await idle(bot);
      expect(runtime.lastChoice).toBe('allow');
      expect(went).toEqual([[threadId, SEND]]);
    } finally {
      core.services.netHold = undefined;
    }
  });

  it('asks the person on Approve for me, with no countdown', async () => {
    runtime.askCommand = SEND;
    const bot = botOn('auto');
    const before = events.length;
    core.services.chat.send({ botId: bot.id, text: 'post it', attachments: [], images: [] });
    const asked = await until(() => core.services.chat.listPermissions().find((p) => p.botId === bot.id));
    expect(events.slice(before).some((e) => e.event === 'outward.pending')).toBe(false);
    core.services.chat.respondPermission(asked.id, 'reject');
    await idle(bot);
    expect(runtime.lastChoice).toBe('reject');
  });

  it('lets a command that only reads through at once on Full access', async () => {
    delay = NO_END;
    runtime.lastChoice = undefined;
    runtime.askCommand = 'curl -sSfL https://api.example.com/v1/items | jq .';
    const bot = botOn('bypassPermissions');
    const before = events.length;
    core.services.chat.send({ botId: bot.id, text: 'look', attachments: [], images: [] });
    await idle(bot);
    expect(runtime.lastChoice).toBe('allow');
    expect(events.slice(before).some((e) => e.event === 'outward.pending')).toBe(false);
  });

  it('starts Claude Code with ask rules for those commands, so it asks even on Full access', async () => {
    runtime.reply = () => 'ok';
    try {
      const bot = botOn('bypassPermissions', 'claude-code');
      core.services.chat.send({ botId: bot.id, text: 'hello', attachments: [], images: [] });
      await idle(bot);
      expect(runtime.created.at(-1)?.claudeAsk).toEqual(CLAUDE_ASK_RULES);
    } finally { runtime.reply = null; runtime.askCommand = 'ls'; }
  });
});

describe('what a bot sends into a Telegram group waits with Undo', () => {
  const sent: [string, string][] = [];
  const api = {
    sendMessage: async (chat: string, text: string) => { sent.push([chat, text]); return { message_id: 1 }; },
    sendChatAction: async () => true,
  };
  let channelId: string;
  let threadId: string;
  const runner = () => (core.services.channels as unknown as { runner(id: string): Record<string, unknown> }).runner(channelId) as unknown as { onCompleted(t: unknown, e: unknown): Promise<void> };
  beforeAll(() => {
    const bot = core.services.bots.list()[0]!;
    threadId = core.services.threads.chatFor(bot.id).id;
    channelId = core.services.channels.add({ botId: bot.id }).id;
    Object.assign(runner(), { tg: { api }, tgId: 7 });
  });
  afterAll(() => { Object.assign(runner(), { tg: null, tgId: null }); });
  const reply = (text: string) => ({ status: 'complete', message: { id: 'm', parts: [{ type: 'text', text }] } });

  it('holds the reply to a group, sends nothing after Undo, and sends it once counted down', async () => {
    delay = TIME_TO_UNDO;
    const t = { runnerId: channelId, chatId: '-1001', threadId, room: 'Sales team' };
    const undone = runner().onCompleted(t, reply('Quarter closed at 1.2M'));
    const hold = await until(() => pendingOf('telegram:send_message'));
    expect(hold).toMatchObject({ kind: 'send', threadId, labels: ['Telegram · send message (Sales team)'] });
    expect(sent).toEqual([]);
    expect(await owner.call('outward.undo', { id: hold.id })).toEqual({ undone: true });
    await undone;
    await pastIt();
    expect(sent).toEqual([]);
    delay = DELAY;

    const before = events.length;
    const at = Date.now();
    await runner().onCompleted(t, reply('Quarter closed at 1.3M'));
    expect(Date.now() - at).toBeGreaterThanOrEqual(DELAY - 20);
    expect(sent).toEqual([['-1001', 'Quarter closed at 1.3M']]);
    expect(events.slice(before).map((e) => e.event)).toEqual(['outward.pending', 'outward.settled']);
    sent.length = 0;
  });

  it('holds a message the bot sends mid-turn too, and drops it when the turn is stopped', async () => {
    delay = TIME_TO_UNDO;
    core.services.channels.trackTurn('msg_room', { runnerId: channelId, chatId: '-1002', threadId, room: '' });
    const before = events.length;
    core.services.channels.said('msg_room', 'Heads up, all');
    const hold = await until(() => events.slice(before).find((e) => e.event === 'outward.pending')?.payload as EventPayload<'outward.pending'> | undefined);
    expect(hold.labels).toEqual(['Telegram · send message']);
    await owner.call('chat.cancel', { threadId });
    await pastIt();
    expect(sent).toEqual([]);
    expect(settledOf(hold.id)).toMatchObject({ outcome: 'stopped' });
  });

  it('answers the person in their own chat at once', async () => {
    const before = events.length;
    await runner().onCompleted({ runnerId: channelId, chatId: '5', threadId }, reply('Done'));
    expect(sent).toEqual([['5', 'Done']]);
    expect(events.slice(before).some((e) => e.event === 'outward.pending')).toBe(false);
  });
});
