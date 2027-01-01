/**
 * My tasks in a real AppuBot core (its gateway, its handlers, a fake agent runtime), with the host plugged in the way
 * the app does it (`CoreDeps.tasks`): the roles `checkRole` lets in, the rules applied by who the gateway says calls
 * (a team member, a limited device, a bot's agent token), the file in the data folder and the live change event.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import WebSocket from 'ws';
import { GatewayClient } from '@appubot/client';
import type { Task } from '@appubot/protocol';
import { createCore, type Core } from '../../../../apps/desktop/src/main/core/app';
import { buildHandlers, checkRole, type CallCtx } from '../../../../apps/desktop/src/main/core/handlers';
import { FakeRuntime } from '../../../../apps/desktop/src/main/core/testing/fakeRuntime';
import { RpcError, silentLogger } from '../../../../apps/desktop/src/main/core/util';
import { createTasksHost, TASKS_FILE } from '../src/host';
import { runTaskTool } from '../src/bridge';

let root: string;
let core: Core;
let managerId = '';
const clients: GatewayClient[] = [];

async function connect(token: string, id: string): Promise<GatewayClient> {
  const c = new GatewayClient({
    baseUrl: `http://127.0.0.1:${core.gateway.port}`, token, device: { id, name: id, platform: 'cli' },
    WebSocketImpl: WebSocket as unknown as typeof globalThis.WebSocket, callTimeoutMs: 10_000,
  });
  clients.push(c);
  await new Promise<void>((resolve, reject) => {
    const off = c.onState((s, err) => { if (s === 'connected') { off(); resolve(); } if (s === 'unauthorized') { off(); reject(new Error(String(err))); } });
    c.connect();
  });
  return c;
}
const agentOf = (botId: string) => ({ botId, threadId: core.services.threads.chatFor(botId).id });
const asAgent = (botId: string) => connect(core.ctx.auth.issueAgentToken(agentOf(botId)), `agent-${botId}`);
const errCode = async (p: Promise<unknown>): Promise<string> => p.then(() => 'none', (e: { code?: string }) => e.code ?? 'error');

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'labib-tasks-core-'));
  const dataDir = join(root, 'data');
  core = createCore({
    paths: { dataDir, botsRoot: join(root, 'bots'), filesDir: join(dataDir, 'files'), logsDir: join(root, 'logs'), bridgePath: '/nonexistent/bridge.mjs' },
    runtime: (hooks) => new FakeRuntime(hooks),
    openExternal: () => undefined, openTerminal: () => undefined, nativeNotify: () => undefined,
    version: '0.0.0-test', hostName: 'test-computer', log: silentLogger, validate: true, port: 0, quiet: true,
    computerBackends: () => [], helperTransport: () => null,
    // the manager is whoever the core's own record says; a stand-in for the Office manager's host
    office: () => ({ isManager: (id: string) => id === managerId, refused: () => undefined, call: async () => ({ text: '' }), mcpServers: () => [] }),
    tasks: (ctx) => createTasksHost(ctx, { fail: (code, message) => new RpcError(code, message) }),
  });
  await core.start();
  managerId = core.services.bots.create({ name: 'Office manager' }).id;
});
afterAll(async () => {
  for (const c of clients) c.close();
  await core.stop();
  rmSync(root, { recursive: true, force: true });
});

describe('roles (checkRole)', () => {
  const all = ['tasks.list', 'tasks.add', 'tasks.update', 'tasks.remove'] as const;
  it('the owner, a full phone and a limited device reach all four; a bot every one but remove', () => {
    for (const m of all) {
      for (const role of ['owner', 'full', 'limited'] as const) expect(() => checkRole(m, {}, { role, deviceId: 'd' })).not.toThrow();
    }
    expect(() => checkRole('tasks.list', {}, { role: 'agent', deviceId: 'a' })).not.toThrow();
    expect(() => checkRole('tasks.add', {}, { role: 'agent', deviceId: 'a' })).not.toThrow();
    expect(() => checkRole('tasks.update', {}, { role: 'agent', deviceId: 'a' })).not.toThrow();
    expect(() => checkRole('tasks.remove', {}, { role: 'agent', deviceId: 'a' })).toThrow(/not allowed/);
  });

  it('calendar sync is never a bot\'s nor a limited device\'s; the window reaches it', async () => {
    for (const m of ['tasks.sync.get', 'tasks.sync.set'] as const) {
      expect(() => checkRole(m, {}, { role: 'agent', deviceId: 'a' })).toThrow(/not allowed/);
      expect(() => checkRole(m, {}, { role: 'limited', deviceId: 'l' })).toThrow(/not allowed/);
      expect(() => checkRole(m, {}, { role: 'owner', deviceId: 'o' })).not.toThrow();
    }
    const bot = await asAgent(core.services.bots.create({ name: 'Scheduler' }).id);
    expect(await errCode(bot.call('tasks.sync.set', { app: 'googlecalendar' }))).toBe('forbidden');
    const owner = await connect(core.ownerToken, 'owner-sync');
    // no Apps sign-in in a test core: no calendar to sync to, and sync stays off
    expect(await owner.call('tasks.sync.get', {})).toEqual({ app: null, apps: [] });
    expect(await errCode(owner.call('tasks.sync.set', { app: 'googlecalendar' }))).toBe('invalid_params');
  });
});

describe('a team computer, through the handlers (decision 1)', () => {
  const h = () => buildHandlers(core.ctx);
  const sara: CallCtx = { role: 'full', deviceId: 'sara-phone', member: 'm_sara' };
  const limitedSara: CallCtx = { role: 'limited', deviceId: 'sara-tablet', member: 'm_sara' };
  const omar: CallCtx = { role: 'full', deviceId: 'omar-phone', member: 'm_omar' };
  const admin: CallCtx = { role: 'owner', deviceId: 'admin-laptop', member: 'm_admin' };

  it('a limited member cannot see or touch another member\'s private task; nor can an admin', async () => {
    const his = await h()['tasks.add']({ title: 'Omar private' }, omar) as Task;
    const shared = await h()['tasks.add']({ title: 'Team shared', shared: true }, omar) as Task;
    const list = (cx: CallCtx) => (h()['tasks.list']({ dismissed: false }, cx) as { items: Task[] }).items.map((t) => t.id);
    expect(list(limitedSara)).toContain(shared.id);
    expect(list(limitedSara)).not.toContain(his.id);
    expect(list(sara)).not.toContain(his.id);
    expect(list(admin)).toContain(shared.id);
    expect(list(admin)).not.toContain(his.id);
    expect(() => h()['tasks.update']({ id: his.id, patch: { status: 'done' } }, limitedSara)).toThrow(RpcError);
    expect(() => h()['tasks.remove']({ id: his.id }, limitedSara)).toThrow(/No task/);
  });
});

describe('bots, by their agent token', () => {
  it('a bot captures for the person, cannot complete it, and completes its own', async () => {
    const writer = core.services.bots.create({ name: 'Writer' });
    const bot = await asAgent(writer.id);
    const call = (m: 'tasks.list' | 'tasks.add' | 'tasks.update', p: Record<string, unknown>) => bot.call(m, p as never);
    const captured = await bot.call('tasks.add', { title: 'Sign the lease', due: '2026-12-04' });
    expect(captured).toMatchObject({ review: 'pending', assignee: { kind: 'person' }, source: { kind: 'bot', id: writer.id, threadId: agentOf(writer.id).threadId } });
    expect(await errCode(bot.call('tasks.update', { id: captured.id, patch: { status: 'done' } }))).toBe('forbidden');
    expect(await errCode(bot.call('tasks.remove', { id: captured.id }))).toBe('forbidden');
    // its own work needs the person to have asked in this chat: none has yet, so it is refused
    expect(await runTaskTool('task_capture', { title: 'Draft the reply', for: 'me' }, call).catch((e: Error) => e.message)).toMatch(/person asked/);
    // the person asks, in the bot's chat
    core.services.chat.send({ threadId: agentOf(writer.id).threadId, text: 'Please draft the reply to the landlord' });
    const own = await runTaskTool('task_capture', { title: 'Draft the reply', for: 'me', status: 'in_progress' }, call);
    expect(own).toMatch(/assigned to you/);
    const id = /: (task_\w+)/.exec(own)?.[1] ?? '';
    expect(await runTaskTool('task_update', { id, status: 'todo' }, call)).toMatch(/\(todo, for you/);
    expect(await runTaskTool('task_update', { id, status: 'in_progress' }, call)).toMatch(/\(in_progress, for you/);
    expect((await bot.call('tasks.list', {})).items.find((x) => x.id === id)?.status).toBe('in_progress');
    // the person's task stays theirs to start
    expect(await errCode(bot.call('tasks.update', { id: captured.id, patch: { status: 'in_progress' } }))).toBe('forbidden');
    expect(await runTaskTool('task_update', { id, status: 'done' }, call)).toMatch(/done/);
    const listed = await runTaskTool('task_list', {}, call);
    expect(listed).toContain('Sign the lease');
    expect(listed).toContain('Draft the reply');
  });

  it('another of the person\'s bots reads the same list; the Office manager too, and suggests', async () => {
    const other = await asAgent(core.services.bots.create({ name: 'Other' }).id);
    expect((await other.call('tasks.list', {})).items.map((t) => t.title)).toContain('Sign the lease');
    const manager = await asAgent(managerId);
    const t = await manager.call('tasks.add', { title: 'Send the contract', priority: 'high', due: '2026-12-03' });
    expect(t.suggested).toEqual(['priority', 'due']);
    expect((await manager.call('tasks.list', {})).items.length).toBeGreaterThan(2);
  });
});

describe('the window', () => {
  it('hears tasks.changed, and the list is kept in the data folder, private to the computer', async () => {
    const owner = await connect(core.ownerToken, 'owner-window');
    const heard = new Promise<number>((resolve) => { const off = owner.onAny((e, p) => { if (e === 'tasks.changed') { off(); resolve((p as { at: number }).at); } }); });
    const t = await owner.call('tasks.add', { title: 'Call the bank', priority: 'urgent' });
    expect(await heard).toBeGreaterThan(0);
    const started = await owner.call('tasks.update', { id: t.id, patch: { status: 'in_progress' } });
    expect(started.status).toBe('in_progress');
    expect(JSON.parse(readFileSync(join(root, 'data', TASKS_FILE), 'utf8')).items.find((x: Task) => x.id === t.id).status).toBe('in_progress');
    const kept = await owner.call('tasks.update', { id: t.id, patch: { status: 'done' } });
    expect(kept.status).toBe('done');
    const file = join(root, 'data', TASKS_FILE);
    expect(readFileSync(file, 'utf8')).toContain('Call the bank');
    if (process.platform !== 'win32') expect(statSync(file).mode & 0o077).toBe(0);
  });

  it('a task sent from a note keeps the note it opens, through the gateway and in the file; a bot\'s link is dropped', async () => {
    const owner = await connect(core.ownerToken, 'owner-window-note');
    const t = await owner.call('tasks.add', { title: 'Buy milk', note: 'note_shop' });
    expect(t.note).toBe('note_shop');
    expect((await owner.call('tasks.list', {})).items.find((x) => x.id === t.id)?.note).toBe('note_shop');
    expect(JSON.parse(readFileSync(join(root, 'data', TASKS_FILE), 'utf8')).items.find((x: Task) => x.id === t.id).note).toBe('note_shop');
    const bot = await asAgent(core.services.bots.create({ name: 'Linker' }).id);
    expect((await bot.call('tasks.add', { title: 'Captured', note: 'note_shop' })).note).toBeUndefined();
  });
});
