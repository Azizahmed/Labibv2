/**
 * Reference files in a real AppuBot core (its gateway, its handlers, a fake agent runtime), with the host plugged in the
 * way the app does it (`CoreDeps.knowledge`): who may call what (`checkRole`), a bot reaching only its own files by its
 * agent token, the list at the start of a new chat (names only, no words from inside a file), a chat attachment that is
 * searchable but not listed, the tools offered only to a bot with reference files, and a bot's removal dropping its index.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import WebSocket from 'ws';
import { GatewayClient } from '@appubot/client';
import type { KnowledgeFile } from '@appubot/protocol';
import { createCore, type Core } from '../../../../apps/desktop/src/main/core/app';
import { buildHandlers, checkRole, type CallCtx } from '../../../../apps/desktop/src/main/core/handlers';
import { FakeRuntime } from '../../../../apps/desktop/src/main/core/testing/fakeRuntime';
import { renderAgentInstructions } from '../../../../apps/desktop/src/main/core/services/bots';
import { RpcError, silentLogger } from '../../../../apps/desktop/src/main/core/util';
import { createKnowledgeHost } from '../src/host';
import { runKnowledgeTool } from '../src/bridge';

let root: string;
let core: Core;
let runtime: FakeRuntime;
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
const upload = (name: string, text: string) => core.services.files.upload(new TextEncoder().encode(text), name, undefined);

async function until<T>(f: () => Promise<T> | T, ok: (v: T) => boolean, ms = 10_000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = await f();
    if (ok(v)) return v;
    if (Date.now() > end) throw new Error(`timed out; last: ${JSON.stringify(v)}`);
    await new Promise((r) => setTimeout(r, 25));
  }
}

const POLICY = `# Leave policy

## Sick leave
An employee on sick leave gets full pay for the first 30 days, then three quarters of pay for 60 days.

## Annual leave
Annual leave is 30 days a year, booked two weeks ahead.

# سياسة السفر
## بدل السفر
يصرف بدل السفر للموظف بمبلغ 500 ريال لكل يوم داخل المملكة.
`;

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'labib-knowledge-core-'));
  const dataDir = join(root, 'data');
  core = createCore({
    paths: { dataDir, botsRoot: join(root, 'bots'), filesDir: join(dataDir, 'files'), logsDir: join(root, 'logs'), bridgePath: '/nonexistent/bridge.mjs' },
    runtime: (hooks) => (runtime = new FakeRuntime(hooks)),
    openExternal: () => undefined, openTerminal: () => undefined, nativeNotify: () => undefined,
    version: '0.0.0-test', hostName: 'test-computer', log: silentLogger, validate: true, port: 0, quiet: true,
    computerBackends: () => [], helperTransport: () => null,
    knowledge: (ctx) => createKnowledgeHost(ctx, { fail: (code, message) => new RpcError(code, message), extractor: 'desktop' }),
  });
  await core.start();
  await core.services.providers.refresh();
  // the agent answers at once (no tool, no permission to ask)
  runtime.reply = () => 'Noted.';
});
afterAll(async () => {
  for (const c of clients) c.close();
  await core.stop();
  rmSync(root, { recursive: true, force: true });
});

describe('roles (checkRole)', () => {
  const owner = ['knowledge.list', 'knowledge.add', 'knowledge.pin', 'knowledge.remove', 'knowledge.reindex'] as const;
  const agent = ['agent.knowledge.search', 'agent.knowledge.outline', 'agent.knowledge.read'] as const;
  it('the owner and a full phone manage reference files; a limited device and a bot do not', () => {
    for (const m of owner) {
      for (const role of ['owner', 'full'] as const) expect(() => checkRole(m, {}, { role, deviceId: 'd' })).not.toThrow();
      for (const role of ['limited', 'agent'] as const) expect(() => checkRole(m, {}, { role, deviceId: 'd' })).toThrow(/not allowed/);
    }
  });
  it('only a bot searches, by its own token: nobody else reaches the agent methods', () => {
    for (const m of agent) {
      expect(() => checkRole(m, {}, { role: 'agent', deviceId: 'a' })).not.toThrow();
      for (const role of ['owner', 'full', 'limited'] as const) expect(() => checkRole(m, {}, { role, deviceId: 'd' })).toThrow(/not allowed/);
    }
  });
  it('a core without the host says so', async () => {
    const h = buildHandlers({ ...core.ctx, s: { ...core.ctx.s, knowledge: undefined } } as typeof core.ctx);
    const bot = core.services.bots.list()[0]!;
    await expect(Promise.resolve().then(() => h['knowledge.list']({ botId: bot.id }, { role: 'owner', deviceId: 'o' }))).rejects.toThrow(/aren’t on this computer/);
  });
});

describe('a bot and its reference files', () => {
  it('searches, outlines and reads only its own; the list at a new chat has names, never text', async () => {
    const hr = core.services.bots.create({ name: 'HR' });
    const other = core.services.bots.create({ name: 'Other' });
    const owner = await connect(core.ownerToken, 'owner');
    const doc = upload('Leave policy.md', POLICY);

    // no reference files yet: no tools and no list in its instructions
    const instr = () => renderAgentInstructions(core.services.bots.require(hr.id), core.services.bots.instructionsOptions(core.services.bots.require(hr.id)));
    expect(instr()).not.toContain('file_search');

    const added = await owner.call('knowledge.add', { botId: hr.id, fileIds: [doc.id] });
    expect(added.items.map((x: KnowledgeFile) => x.fileId)).toEqual([doc.id]);
    await until(() => owner.call('knowledge.list', { botId: hr.id }), (r) => r.items[0]?.status === 'ready');
    // its instructions now tell it of the tools (written again when it got its first file)
    expect(instr()).toContain('file_search');

    const bot = await asAgent(hr.id);
    const call = (m: string, p: Record<string, unknown>) => bot.call(m as never, p as never);
    const found = await runKnowledgeTool('file_search', { query: 'sick leave pay' }, call);
    expect(found).toContain(doc.id);
    expect(found).toContain('Sick leave');
    // Arabic, with the article and a joined preposition the text doesn't have
    expect(await runKnowledgeTool('file_search', { query: 'والسفر' }, call)).toContain('بدل السفر');
    expect(await runKnowledgeTool('file_outline', { file_id: doc.id }, call)).toContain('Annual leave');
    const read = await runKnowledgeTool('file_read_section', { file_id: doc.id, start_line: 3, end_line: 5 }, call);
    expect(read).toContain('full pay for the first 30 days');

    // another bot: nothing of HR's, by search or by id
    const stranger = await asAgent(other.id);
    const scall = (m: string, p: Record<string, unknown>) => stranger.call(m as never, p as never);
    expect(await runKnowledgeTool('file_search', { query: 'sick leave' }, scall)).not.toContain(doc.id);
    expect(await errCode(stranger.call('agent.knowledge.read', { fileId: doc.id, startLine: 1, endLine: 5 }))).toBe('not_found');

    // a new chat: the list is the first thing it reads, with the file's name and no words from inside it
    const threadId = core.services.threads.chatFor(hr.id).id;
    const done = new Promise<void>((resolve) => {
      const off = core.ctx.bus.on((e) => { if (e.event === 'message.completed' && (e.payload as { threadId: string }).threadId === threadId) { off(); resolve(); } });
    });
    await owner.call('chat.send', { threadId, text: 'How long is sick leave on full pay?' });
    await done;
    const prompt = runtime.prompts.at(-1)!.blocks.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('\n');
    expect(prompt).toContain('your reference files');
    expect(prompt).toContain('Leave policy.md');
    expect(prompt).not.toContain('full pay for the first');
    // and its session has the tools (the bridge's switch)
    const env = JSON.stringify(runtime.created.at(-1)?.mcpServers ?? []);
    expect(env).toContain('APPUBOT_KNOWLEDGE');
  });

  it('a chat attachment is searchable by the bot it was sent to, and not one of its reference files', async () => {
    const sales = core.services.bots.create({ name: 'Sales' });
    const owner = await connect(core.ownerToken, 'owner-2');
    const att = upload('price list.txt', 'Price list\n\nThe premium plan costs 900 riyals a month.');
    const threadId = core.services.threads.chatFor(sales.id).id;
    const done = new Promise<void>((resolve) => {
      const off = core.ctx.bus.on((e) => { if (e.event === 'message.completed' && (e.payload as { threadId: string }).threadId === threadId) { off(); resolve(); } });
    });
    await owner.call('chat.send', { threadId, text: 'Here is the price list', attachments: [{ id: att.id }] } as never);
    await done;
    const bot = await asAgent(sales.id);
    const call = (m: string, p: Record<string, unknown>) => bot.call(m as never, p as never);
    await until(() => runKnowledgeTool('file_search', { query: 'premium plan' }, call), (s) => s.includes(att.id));
    expect((await owner.call('knowledge.list', { botId: sales.id })).items).toEqual([]);
    // no reference files: its new chats carry no list
    const prompt = runtime.prompts.at(-1)!.blocks.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('\n');
    expect(prompt).not.toContain('your reference files');
  });

  it('a team member reaches only their own bots\' files; a removed bot\'s index goes with it', async () => {
    const mine = core.services.bots.create({ name: 'Mine' });
    const owner = await connect(core.ownerToken, 'owner-3');
    const doc = upload('notes.md', '# Notes\nThe office opens at 8.');
    await owner.call('knowledge.add', { botId: mine.id, fileIds: [doc.id] });
    const sara: CallCtx = { role: 'full', deviceId: 'sara-phone', member: 'm_sara' };
    const omar: CallCtx = { role: 'full', deviceId: 'omar-phone', member: 'm_omar' };
    // the bot is Omar's, not Sara's
    core.ctx.store.bots.update((l) => l.map((b) => (b.id === mine.id ? { ...b, memberId: 'm_omar' } : b)));
    await expect(Promise.resolve().then(() => buildHandlers(core.ctx)['knowledge.list']({ botId: mine.id }, sara))).rejects.toThrow(/not found/i);
    await expect(Promise.resolve().then(() => buildHandlers(core.ctx)['knowledge.pin']({ botId: mine.id, fileId: doc.id, pinned: true }, sara))).rejects.toThrow(/not found/i);
    expect((await buildHandlers(core.ctx)['knowledge.list']({ botId: mine.id }, omar)).items).toHaveLength(1);
    // pin and remove go through; removing the bot drops its rows
    await owner.call('knowledge.pin', { botId: mine.id, fileId: doc.id, pinned: true });
    expect((await owner.call('knowledge.list', { botId: mine.id })).items[0]?.pinned).toBe(true);
    await core.services.bots.delete(mine.id);
    expect(core.services.knowledge?.hasReferences(mine.id)).toBe(false);
  });
});
