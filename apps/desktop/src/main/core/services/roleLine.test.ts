/**
 * LABIB: a role line (wave 2 item 3): what an agent or a team does, in at most five words, shown under its name in the
 * agents list. A bot writes its own through `agent.setRole` (set_role), a team's lead writes the team's, the person
 * changes either through `bots.update` / `groups.update`; nobody else's, and never longer than five words.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import WebSocket from 'ws';
import { GatewayClient } from '@appubot/client';
import { BotSchema, GroupSchema, Methods, ROLE_LIMITS, roleProblem } from '@appubot/protocol';
import { createCore, type Core } from '../app';
import { checkRole } from '../handlers';
import { FakeRuntime } from '../testing/fakeRuntime';
import { RpcError, silentLogger } from '../util';
import { renderAgentInstructions, renderIntroPrompt } from './bots';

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
const asAgent = (botId: string) => connect(core.ctx.auth.issueAgentToken({ botId, threadId: core.services.threads.chatFor(botId).id }), `agent-${botId}`);
/** a bot on the core's own agent */
const make = (name: string, chief = false) => core.services.bots.create({ name, providerId: core.services.bots.list()[0]!.providerId, chief });
const errCode = async (p: Promise<unknown>): Promise<string> => p.then(() => 'none', (e: { code?: string }) => e.code ?? 'error');

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'labib-role-'));
  const dataDir = join(root, 'data');
  core = createCore({
    paths: { dataDir, botsRoot: join(root, 'bots'), filesDir: join(dataDir, 'files'), logsDir: join(root, 'logs'), bridgePath: '/nonexistent/bridge.mjs' },
    runtime: (hooks) => new FakeRuntime(hooks),
    openExternal: () => undefined, openTerminal: () => undefined, nativeNotify: () => undefined,
    version: '0.0.0-test', hostName: 'test-computer', log: silentLogger, validate: true, port: 0, quiet: true,
    computerBackends: () => [], helperTransport: () => null,
  });
  await core.start();
});
afterAll(async () => {
  for (const c of clients) c.close();
  await core.stop();
  rmSync(root, { recursive: true, force: true });
});

describe('the rule', () => {
  it('is at most five words and a short length, with spaces tidied; a saved one that breaks it reads as none', () => {
    expect(ROLE_LIMITS).toEqual({ words: 5, chars: 40 });
    for (const ok of ['Writer', 'SEO writer', 'NDI document collector', 'جامع وثائق المؤشر الوطني', '']) expect(roleProblem(ok), ok).toBeNull();
    expect(roleProblem('one two three four five six')).toMatch(/5 words/);
    expect(roleProblem('x'.repeat(41))).toMatch(/40 characters/);
    const now = Date.now();
    const bot = (role: unknown) => BotSchema.parse({ id: 'bot_r', slug: 'r', name: 'R', workspace: '/w', providerId: 'p', createdAt: now, updatedAt: now, role });
    expect(bot('  SEO   writer ').role).toBe('SEO writer');
    expect(bot('one two three four five six').role).toBeUndefined();
    expect(bot(7).role).toBeUndefined();
    expect(GroupSchema.parse({ id: 'grp_r', name: 'G', createdAt: now, updatedAt: now, role: 'Customer care' }).role).toBe('Customer care');
  });
});

describe('an agent writes its own role line', () => {
  it('sets it through set_role, and the window hears of it', async () => {
    const bot = make('Sara');
    expect(bot.role).toBeUndefined();
    const seen: string[] = [];
    const off = core.ctx.bus.on((e) => { const b = e.payload as { id?: string; role?: string }; if (e.event === 'bot.updated' && b.id === bot.id && b.role) seen.push(b.role); });
    const agent = await asAgent(bot.id);
    expect(await agent.call('agent.setRole', { role: '  SEO   writer ' })).toEqual({ ok: true, role: 'SEO writer' });
    expect(core.services.bots.require(bot.id).role).toBe('SEO writer');
    expect(seen).toContain('SEO writer');
    off();
    // its own id is fine too
    expect(await agent.call('agent.setRole', { role: 'Writer', botId: bot.id })).toEqual({ ok: true, role: 'Writer' });
  });

  it('is refused longer than five words, empty, or for another bot', async () => {
    const bot = make('Omar');
    const other = make('Huda');
    const agent = await asAgent(bot.id);
    expect(await errCode(agent.call('agent.setRole', { role: 'one two three four five six' }))).toBe('invalid_params');
    expect(await errCode(agent.call('agent.setRole', { role: '   ' }))).toBe('invalid_params');
    expect(await errCode(agent.call('agent.setRole', { role: 'Writer', botId: other.id }))).toBe('forbidden');
    expect(core.services.bots.require(other.id).role).toBeUndefined();
    expect(core.services.bots.require(bot.id).role).toBeUndefined();
  });

  it('is an agent\'s call only: not the owner\'s, a phone\'s or a limited device\'s', () => {
    const params = { role: 'Writer' };
    for (const role of ['owner', 'full', 'limited'] as const) {
      expect(() => checkRole('agent.setRole', params, { role, deviceId: 'd' }), role).toThrow(RpcError);
    }
    expect(() => checkRole('agent.setRole', params, { role: 'agent', deviceId: 'd' })).not.toThrow();
  });
});

describe('a team\'s role line', () => {
  it('is written by its lead alone', async () => {
    const lead = make('Nora', true);
    const member = make('Fahad');
    const g = core.services.groups.create({ name: 'Customer care', botIds: [lead.id, member.id], leadId: lead.id });
    expect(await errCode((await asAgent(member.id)).call('agent.setRole', { role: 'Answers customers', group: g.name }))).toBe('forbidden');
    expect(await (await asAgent(lead.id)).call('agent.setRole', { role: 'Answers customers', group: g.name })).toEqual({ ok: true, role: 'Answers customers', group: g.id });
    expect(core.services.groups.require(g.id).role).toBe('Answers customers');
    // the lead's own line is untouched
    expect(core.services.bots.require(lead.id).role).toBeUndefined();
  });
});

describe('the person', () => {
  const botPatch = (patch: unknown) => Methods['bots.update'].params.parse({ id: 'x', patch }).patch;
  const groupPatch = (patch: unknown) => Methods['groups.update'].params.parse({ id: 'x', patch }).patch;

  it('changes or takes off a bot\'s and a team\'s, within five words', () => {
    const bot = make('Layla');
    expect(core.services.bots.update(bot.id, botPatch({ role: 'Marketing' })).role).toBe('Marketing');
    expect('role' in core.services.bots.update(bot.id, botPatch({ role: '' }))).toBe(false);
    expect(() => botPatch({ role: 'one two three four five six' })).toThrow();
    const g = core.services.groups.create({ name: 'Studio', botIds: [bot.id] });
    expect(core.services.groups.update(g.id, groupPatch({ role: 'Design studio' })).role).toBe('Design studio');
    expect('role' in core.services.groups.update(g.id, groupPatch({ role: '' }))).toBe(false);
    expect(() => groupPatch({ role: 'one two three four five six' })).toThrow();
  });

  it('may give one when the bot is made (a catalogue agent ships with one)', () => {
    const made = core.services.bots.create(Methods['bots.create'].params.parse({ name: 'Saad', providerId: core.services.bots.list()[0]!.providerId, role: 'Post writer' }));
    expect(made.role).toBe('Post writer');
  });
});

describe('what the agent is told', () => {
  it('to write its role line when it has none, and to keep the one it has', () => {
    const bot = make('Ali');
    const none = renderAgentInstructions(bot);
    expect(none).toContain('`set_role`');
    expect(none).toContain('You have none yet');
    const set = renderAgentInstructions({ ...bot, role: 'SEO writer' });
    expect(set).toContain('Yours is "SEO writer"');
    expect(renderIntroPrompt(bot)).toContain('`set_role` with your role line');
  });
});
