/**
 * Notes in a real AppuBot core (its gateway, its handlers, a fake agent runtime), with the host plugged in the way the
 * app does it (`CoreDeps.notes`): the roles `checkRole` lets in, the rules applied by who the gateway says calls (a team
 * member, a limited device, a bot's agent token and the turn its chat is in), the files in the data folder and the live
 * change event.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import WebSocket from 'ws';
import { GatewayClient } from '@appubot/client';
import type { Note } from '@appubot/protocol';
import { createCore, type Core } from '../../../../apps/desktop/src/main/core/app';
import { buildHandlers, checkRole, type CallCtx } from '../../../../apps/desktop/src/main/core/handlers';
import { FakeRuntime } from '../../../../apps/desktop/src/main/core/testing/fakeRuntime';
import { RpcError, silentLogger } from '../../../../apps/desktop/src/main/core/util';
import { createNotesHost, NOTES_DIR } from '../src/host';
import { runNoteTool } from '../src/bridge';

let root: string;
let core: Core;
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
const asAgent = (botId: string) => connect(core.ctx.auth.issueAgentToken(agentOf(botId)), `agent-${botId}-${clients.length}`);
const errCode = async (p: Promise<unknown>): Promise<string> => p.then(() => 'none', (e: { code?: string }) => e.code ?? 'error');
const notesDir = () => join(root, 'data', NOTES_DIR);

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'labib-notes-core-'));
  const dataDir = join(root, 'data');
  // a note the person dropped in the folder by hand, before the core started
  const dir = join(dataDir, NOTES_DIR);
  (await import('node:fs')).mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'dropped.md'), '# Dropped by hand\nIt reads as a note.');
  core = createCore({
    paths: { dataDir, botsRoot: join(root, 'bots'), filesDir: join(dataDir, 'files'), logsDir: join(root, 'logs'), bridgePath: '/nonexistent/bridge.mjs' },
    runtime: (hooks) => new FakeRuntime(hooks),
    openExternal: () => undefined, openTerminal: () => undefined, nativeNotify: () => undefined,
    version: '0.0.0-test', hostName: 'test-computer', log: silentLogger, validate: true, port: 0, quiet: true,
    computerBackends: () => [], helperTransport: () => null,
    notes: (ctx) => createNotesHost(ctx, { fail: (code, message) => new RpcError(code, message) }),
  });
  await core.start();
});
afterAll(async () => {
  for (const c of clients) c.close();
  await core.stop();
  rmSync(root, { recursive: true, force: true });
});

describe('roles (checkRole)', () => {
  const all = ['notes.list', 'notes.get', 'notes.add', 'notes.update', 'notes.remove'] as const;
  it('the owner, a full phone and a limited device reach all five; a bot every one but remove', () => {
    for (const m of all) {
      for (const role of ['owner', 'full', 'limited'] as const) expect(() => checkRole(m, {}, { role, deviceId: 'd' })).not.toThrow();
    }
    for (const m of ['notes.list', 'notes.get', 'notes.add', 'notes.update'] as const) expect(() => checkRole(m, {}, { role: 'agent', deviceId: 'a' })).not.toThrow();
    expect(() => checkRole('notes.remove', {}, { role: 'agent', deviceId: 'a' })).toThrow(/not allowed/);
  });

  it('a core without the host says so', async () => {
    const h = buildHandlers({ ...core.ctx, s: { ...core.ctx.s, notes: undefined } } as typeof core.ctx);
    expect(() => h['notes.list']({}, { role: 'owner', deviceId: 'o' })).toThrow(/aren’t on this computer/);
  });
});

describe('a team computer, through the handlers', () => {
  const h = () => buildHandlers(core.ctx);
  const limitedSara: CallCtx = { role: 'limited', deviceId: 'sara-tablet', member: 'm_sara' };
  const omar: CallCtx = { role: 'full', deviceId: 'omar-phone', member: 'm_omar' };
  const admin: CallCtx = { role: 'owner', deviceId: 'admin-laptop', member: 'm_admin' };

  it('a limited member cannot see or touch another member\'s private note; nor can an admin', async () => {
    const his = await h()['notes.add']({ title: 'Omar private', body: 'salary' }, omar) as Note;
    const shared = await h()['notes.add']({ title: 'Team shared', shared: true }, omar) as Note;
    const list = (cx: CallCtx) => (h()['notes.list']({}, cx) as { items: { id: string }[] }).items.map((t) => t.id);
    expect(list(limitedSara)).toContain(shared.id);
    expect(list(limitedSara)).not.toContain(his.id);
    expect(list(admin)).toContain(shared.id);
    expect(list(admin)).not.toContain(his.id);
    expect(() => h()['notes.get']({ id: his.id }, limitedSara)).toThrow(/No note/);
    expect(() => h()['notes.update']({ id: his.id, patch: { body: 'x' } }, limitedSara)).toThrow(/No note/);
    expect(() => h()['notes.remove']({ id: shared.id }, limitedSara)).toThrow(/Only the person/);
  });
});

describe('bots, by their agent token and their turn', () => {
  it('a bot reads and makes notes; changes one only in a turn the person started; never removes one', async () => {
    const writer = core.services.bots.create({ name: 'Writer' });
    const bot = await asAgent(writer.id);
    const call = (m: 'notes.list' | 'notes.get' | 'notes.add' | 'notes.update', p: Record<string, unknown>) => bot.call(m, p as never);
    const owner = await connect(core.ownerToken, 'owner-bots');
    const plan = await owner.call('notes.add', { title: 'Trip plan', body: 'Fly on Sunday' });

    // reading and making need no ask
    expect(await runNoteTool('note_list', { query: 'trip' }, call)).toContain(plan.id);
    expect(await runNoteTool('note_read', { id: plan.id }, call)).toContain('Fly on Sunday');
    const made = await runNoteTool('note_create', { title: 'Hotel options', body: '- A\n- B' }, call);
    const madeId = /\((note_\w+)\)/.exec(made)?.[1] ?? '';
    expect((await owner.call('notes.get', { id: madeId })).source).toEqual({ kind: 'bot', id: writer.id, threadId: agentOf(writer.id).threadId });

    // nobody has written in its chat yet: an existing note is refused, its own new one too
    expect(await errCode(bot.call('notes.update', { id: plan.id, patch: { body: 'x' } }))).toBe('forbidden');
    expect(await errCode(bot.call('notes.update', { id: madeId, patch: { body: 'x' } }))).toBe('forbidden');
    // never a removal, through the gateway (checkRole) or straight to the handler (the host)
    expect(await errCode(bot.call('notes.remove', { id: madeId } as never))).toBe('forbidden');
    expect(() => buildHandlers(core.ctx)['notes.remove']({ id: madeId }, { role: 'agent', deviceId: 'a', agent: agentOf(writer.id) })).toThrow(/Only the person removes/);

    // the person asks, in the bot's chat: now it may change the note
    core.services.chat.send({ threadId: agentOf(writer.id).threadId, text: 'Add the return flight to my trip plan' });
    expect(await runNoteTool('note_update', { id: plan.id, append: 'Back on Friday' }, call)).toMatch(/Updated/);
    expect((await owner.call('notes.get', { id: plan.id })).body).toBe('Fly on Sunday\n\nBack on Friday');
    // but never who sees it
    expect(await errCode(bot.call('notes.update', { id: plan.id, patch: { shared: true } }))).toBe('forbidden');
    expect((await owner.call('notes.get', { id: plan.id })).shared).toBe(false);
  });

  it('a turn that came from a routine or from another bot is refused', async () => {
    const owner = await connect(core.ownerToken, 'owner-turns');
    const target = await owner.call('notes.add', { title: 'Weekly review', body: 'one' });
    for (const via of ['routine', 'bot'] as const) {
      const b = core.services.bots.create({ name: `By ${via}` });
      const thread = agentOf(b.id).threadId;
      // the latest message on the user side of its chat came from a routine's run, or from another bot
      core.services.threads.addMessage({ id: `msg_${via}`, threadId: thread, role: 'user', via, status: 'complete', createdAt: Date.now(), updatedAt: Date.now(), parts: [{ type: 'text', text: 'Update the weekly review' }] } as never);
      const bot = await asAgent(b.id);
      expect(await errCode(bot.call('notes.update', { id: target.id, patch: { body: `by ${via}` } })), via).toBe('forbidden');
      // making a new note stays open to it
      expect((await bot.call('notes.add', { title: `From the ${via}` })).source.kind).toBe('bot');
    }
    expect((await owner.call('notes.get', { id: target.id })).body).toBe('one');
  });
});

describe('the window and the folder', () => {
  it('reads a dropped .md, hears notes.changed, keeps each note in its own private file, and moves a removed one to the trash', async () => {
    const owner = await connect(core.ownerToken, 'owner-window');
    expect((await owner.call('notes.list', { query: 'dropped' })).items.map((n) => n.id)).toEqual(['dropped']);
    const heard = new Promise<{ at: number; id?: string }>((resolve) => { const off = owner.onAny((e, p) => { if (e === 'notes.changed') { off(); resolve(p as { at: number; id?: string }); } }); });
    const n = await owner.call('notes.add', { title: 'اجتماع الفريق', body: '## البنود\n- الميزانية', tags: ['Meeting'] });
    expect((await heard).id).toBe(n.id);
    const file = join(notesDir(), `${n.id}.md`);
    expect(readFileSync(file, 'utf8')).toContain('## البنود');
    if (process.platform !== 'win32') expect(statSync(file).mode & 0o077).toBe(0);
    const listed = await owner.call('notes.list', { tag: 'meeting' });
    expect(listed.items[0]).toMatchObject({ id: n.id, preview: 'البنود الميزانية' });
    expect(listed.items[0]).not.toHaveProperty('body');
    // a stale write through the gateway answers `conflict`
    const fresh = await owner.call('notes.update', { id: n.id, patch: { body: 'v2' }, base: n.updatedAt });
    expect(await errCode(owner.call('notes.update', { id: n.id, patch: { body: 'stale' }, base: n.updatedAt }))).toBe('conflict');
    expect((await owner.call('notes.get', { id: n.id })).body).toBe('v2');
    expect(fresh.updatedAt).toBeGreaterThan(n.updatedAt);
    await owner.call('notes.remove', { id: n.id });
    expect(existsSync(file)).toBe(false);
    expect(readdirSync(join(notesDir(), '.trash')).some((f) => f.startsWith(n.id))).toBe(true);
    expect(await errCode(owner.call('notes.get', { id: n.id }))).toBe('not_found');
  });
});
