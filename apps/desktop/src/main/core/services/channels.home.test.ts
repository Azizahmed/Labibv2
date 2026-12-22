/**
 * The chat channels as the home moves (docs/HOME-DESIGN.md). A cloud computer told it no longer runs things (its plan
 * ended, and it finishes its last task) still delivers the reply under way and takes nothing new; a computer's channels
 * stop while Labib works elsewhere and start again after.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createCore, type Core } from '../app';
import type { CoreDeps } from '../context';
import { FakeRuntime } from '../testing/fakeRuntime';
import { silentLogger } from '../util';

const roots: string[] = [];
const cores: Core[] = [];
const tg: { method: string; params: Record<string, unknown> }[] = [];
let webhookUrl = '';

const telegramFetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const url = String(input instanceof Request ? input.url : input);
  const method = /api\.telegram\.org\/bot[^/]+\/(\w+)/.exec(url)?.[1];
  if (!method) throw new Error(`unexpected fetch ${url}`);
  let params: Record<string, unknown> = {};
  try { params = init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : {}; } catch { /* multipart */ }
  tg.push({ method, params });
  const result = method === 'getMe' ? { id: 7, is_bot: true, first_name: 'Ledger', username: 'ledger_bot' }
    : method === 'getWebhookInfo' ? { url: webhookUrl, has_custom_certificate: false, pending_update_count: 0 }
      : method === 'setWebhook' ? (webhookUrl = String(params.url), true)
        : method === 'deleteWebhook' ? (webhookUrl = '', true)
          : method === 'sendMessage' ? { message_id: 1, date: 0, chat: { id: 100, type: 'private' }, text: '' }
            : true;
  return new Response(JSON.stringify({ ok: true, result }), { status: 200, headers: { 'content-type': 'application/json' } });
}) as typeof fetch;

afterAll(async () => {
  for (const c of cores) await c.stop();
  for (const r of roots) rmSync(r, { recursive: true, force: true });
});

async function cloudCore() {
  const root = mkdtempSync(join(tmpdir(), 'labib-chanhome-'));
  roots.push(root);
  let runtime!: FakeRuntime;
  const cloud: CoreDeps['cloud'] = { publicUrl: 'https://ab12cd34ef.agent37.app', controlToken: 'ctl', backendUrl: 'https://cloud.test', backendToken: 'bk', maxLiveSessions: 3 };
  const core = createCore({
    paths: { dataDir: join(root, 'data'), botsRoot: join(root, 'bots'), filesDir: join(root, 'data', 'files'), logsDir: join(root, 'logs'), bridgePath: '/nonexistent/bridge.mjs' },
    runtime: (hooks) => (runtime = new FakeRuntime(hooks)),
    openExternal: () => undefined, openTerminal: () => undefined, nativeNotify: () => undefined,
    version: '0.0.0-test', hostName: 'Labib Cloud', log: silentLogger, validate: true, port: 0, quiet: true,
    computerBackends: () => [], helperTransport: () => null, fetch: telegramFetch, cloud,
  });
  cores.push(core);
  await core.start();
  const bot = core.services.bots.list()[0]!;
  const ch = core.services.channels.add({ botId: bot.id });
  await core.services.channels.configure({ id: ch.id, token: '123:abc', enabled: true, allowedUsers: ['100'] });
  await core.services.channels.start();
  return { core, runtime, id: ch.id };
}

const calls = (method: string) => tg.filter((c) => c.method === method);
const until = async (test: () => boolean, ms = 5000) => {
  const end = Date.now() + ms;
  while (!test()) { if (Date.now() > end) throw new Error('timed out'); await new Promise((r) => setTimeout(r, 10)); }
};

describe('the cloud computer finishing its last task after the plan ended', () => {
  it('delivers the reply to the chat channel, and takes no new message', async () => {
    const { core, runtime, id } = await cloudCore();
    // the lease as the backend answers it (sync/runner.ts)
    const lease = { mine: true, alone: false, unsure: false, home: { where: 'cloud', since: 1 }, onChange: () => () => undefined, tick: async () => undefined };
    (core.services as { runner: unknown }).runner = lease;
    let finish = () => {};
    const held = new Promise<void>((r) => { finish = r; });
    let asked = 0;
    runtime.reply = async () => { asked++; await held; return 'the report is ready'; };

    const secret = calls('setWebhook').at(-1)!.params.secret_token as string;
    const deliver = (update: number) => fetch(`http://127.0.0.1:${core.gateway.port}/telegram/${id}`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-telegram-bot-api-secret-token': secret },
      body: JSON.stringify({ update_id: update, message: { message_id: update, date: 1, chat: { id: 100, type: 'private' }, from: { id: 100, is_bot: false, first_name: 'Sam' }, text: 'the report, please' } }),
    });
    expect((await deliver(1)).status).toBeLessThan(300);
    await until(() => asked === 1);

    // the plan ended: told the lease is no longer its own
    lease.mine = false;
    await core.services.channels.follow();
    expect(core.services.channels.listening()).toEqual([]);
    expect(calls('deleteWebhook').at(-1)!.params).toMatchObject({ drop_pending_updates: false }); // Telegram keeps what comes
    expect((await deliver(2)).status).toBe(404);

    finish();
    await until(() => calls('sendMessage').some((c) => String(c.params.text).includes('the report is ready')));
    expect(asked).toBe(1);
  });

  it('starts nothing new: a typed message is kept and answered with a note, goals wait, and a run is refused', async () => {
    const { core, runtime } = await cloudCore();
    const lease = { mine: true, alone: false, unsure: false, home: { where: 'cloud', since: 1 }, onChange: () => () => undefined, tick: async () => undefined, mayStep: async () => 'yes' };
    (core.services as { runner: unknown }).runner = lease;
    let finish = () => {};
    const held = new Promise<void>((r) => { finish = r; });
    let asked = 0;
    runtime.reply = async () => { asked++; await held; return 'the report is ready'; };
    const { chat, goals, routines, groups, workflows, threads, bots } = core.services;
    const botId = bots.list()[0]!.id;
    const threadId = threads.chatFor(botId).id;
    const routine = routines.create({ botId, name: 'Brief', prompt: 'brief me', schedule: '0 9 * * *' });
    const group = groups.create({ name: 'Room', botIds: [botId] });

    chat.send({ threadId, text: 'the report, please' });
    await until(() => asked === 1);
    goals.start(threadId, 'keep the books');
    lease.mine = false; // the plan ended

    const sent = chat.send({ threadId, text: 'and one more thing' });
    const said = core.ctx.store.threads.getMessages(threadId).find((m) => m.id === sent.agentMessageId)!;
    expect(said.parts).toEqual([{ type: 'text', text: expect.stringContaining('Your plan has ended') }]);
    expect(threads.require(threadId).status).toBe('running'); // the turn under way is still under way
    await expect(routines.run(routine.id)).rejects.toThrow(/plan has ended/);
    expect(() => goals.start(threads.create({ botId }).id, 'another')).toThrow(/plan has ended/);
    expect(() => groups.send({ id: group.id, text: 'hello all' })).toThrow(/plan has ended/);
    const flow = workflows.create({ name: 'Flow' });
    expect(() => workflows.run(flow.id)).toThrow(/plan has ended/);

    finish();
    await until(() => chat.busyThreads() === 0);
    // the goal stays on (it goes on on the computer), and takes no step here
    await new Promise((r) => setTimeout(r, 2_000));
    expect(threads.require(threadId).goal?.status).toBe('active');
    expect(asked).toBe(1);
  });

  it('a channel reached by a webhook alone listens only where Labib works', async () => {
    const { core } = await cloudCore();
    const lease = { mine: false, alone: false, unsure: false, home: { where: 'cloud', since: 1 } as object | undefined, onChange: () => () => undefined };
    (core.services as { runner: unknown }).runner = lease;
    expect(core.services.channels.mayListen('webhook')).toBe(false);
    lease.mine = true;
    expect(core.services.channels.mayListen('webhook')).toBe(true);
    // never moved: as before, the cloud computer's whoever holds the lease
    lease.home = undefined;
    lease.mine = false;
    expect(core.services.channels.mayListen('webhook')).toBe(true);
  });
});

describe('a WhatsApp linked to the cloud computer', () => {
  it('is quiet there while Labib works on the person’s computer, whichever holds the lease; one linked to a computer isn’t', async () => {
    const { core } = await cloudCore();
    const lease = { mine: false, alone: false, unsure: false, home: undefined as object | undefined, onChange: () => () => undefined };
    (core.services as { runner: unknown }).runner = lease;
    const may = () => (core.services.messengers as unknown as { may(m: unknown): boolean }).may({ kind: 'whatsapp', id: 'wa' });
    expect(may()).toBe(true);
    lease.home = { where: 'cloud', since: 1 };
    expect(may()).toBe(true);
    lease.home = { where: 'computer', copy: 'c', since: 2 };
    expect(may()).toBe(false);
    const { cloud } = core.ctx.deps;
    core.ctx.deps.cloud = undefined;
    try { expect(may()).toBe(true); } finally { core.ctx.deps.cloud = cloud; }
  });
});

describe('a computer’s chat channels', () => {
  it('stop while Labib works elsewhere, and start again as they were', async () => {
    const { core, id } = await cloudCore();
    const home = { quiet: false, away: false, onChange: () => () => undefined };
    (core.services as { home: unknown }).home = home;
    expect(core.services.channels.listening()).toEqual([id]);
    home.quiet = home.away = true;
    await core.services.channels.homeMoved();
    expect(core.services.channels.listening()).toEqual([]);
    expect(core.services.channels.list().find((c) => c.id === id)).toMatchObject({ enabled: true });
    home.quiet = home.away = false;
    await core.services.channels.homeMoved();
    expect(core.services.channels.listening()).toEqual([id]);
    delete (core.services as { home?: unknown }).home;
  });
});
