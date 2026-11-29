/**
 * The cards end to end, through a real AppuBot core (its gateway, chat and threads, a fake agent runtime) with the host
 * plugged in the way the app does it (`CoreDeps.genui`): the bot shows a card from inside its turn over the gateway as
 * the MCP bridge would, the owner ticks and presses on it with `chat.ui`, and the bot hears of both.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import WebSocket from 'ws';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { GatewayClient } from '@appubot/client';
import type { Message } from '@appubot/protocol';
import { createCore, type Core } from '../../../../apps/desktop/src/main/core/app';
import { FakeRuntime } from '../../../../apps/desktop/src/main/core/testing/fakeRuntime';
import { silentLogger } from '../../../../apps/desktop/src/main/core/util';
import { genuiFromCore } from '../src/host';
import type { ComponentPart } from '../src/schema';

let root: string;
let core: Core;
let runtime: FakeRuntime;
let owner: GatewayClient;
let agent: GatewayClient;
let threadId: string;
const clients: GatewayClient[] = [];

async function connect(token: string, id: string): Promise<GatewayClient> {
  const c = new GatewayClient({ baseUrl: `http://127.0.0.1:${core.gateway.port}`, token, device: { id, name: id, platform: 'cli' }, WebSocketImpl: WebSocket as unknown as typeof globalThis.WebSocket, callTimeoutMs: 15_000 });
  clients.push(c);
  await new Promise<void>((resolve, reject) => {
    const off = c.onState((s, err) => { if (s === 'connected') { off(); resolve(); } if (s === 'unauthorized') { off(); reject(new Error(`unauthorized: ${err}`)); } });
    c.connect();
  });
  return c;
}

/** the owner's message, and the bot's whole reply to it */
async function turn(text: string): Promise<void> {
  const done = new Promise<void>((resolve) => {
    const off = core.ctx.bus.on((e) => { if (e.event === 'message.completed' && (e.payload as { threadId: string }).threadId === threadId) { off(); resolve(); } });
  });
  await owner.call('chat.send', { threadId, text });
  await done;
}

const cardsIn = (): { msg: Message; part: ComponentPart }[] => core.services.threads.messages(threadId, { limit: 100 }).flatMap((m) => m.parts.flatMap((p) => (p.type === 'component' ? [{ msg: m, part: p as unknown as ComponentPart }] : [])));
const lastPromptText = () => runtime.prompts.at(-1)!.blocks.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('\n');

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'labib-genui-'));
  const dataDir = join(root, 'data');
  core = createCore({
    paths: { dataDir, botsRoot: join(root, 'bots'), filesDir: join(dataDir, 'files'), logsDir: join(root, 'logs'), bridgePath: '/nonexistent/bridge.mjs' },
    runtime: (hooks) => (runtime = new FakeRuntime(hooks)),
    openExternal: () => undefined, openTerminal: () => undefined, nativeNotify: () => undefined,
    version: '0.0.0-test', hostName: 'test-mac', log: silentLogger, validate: true, port: 0, quiet: true,
    computerBackends: () => [], helperTransport: () => null,
    genui: (ctx) => genuiFromCore(ctx),
  });
  await core.start();
  await core.services.providers.refresh();
  const bot = core.services.bots.list()[0]!;
  threadId = core.services.threads.chatFor(bot.id).id;
  owner = await connect(core.ownerToken, 'owner-window');
  agent = await connect(core.ctx.auth.issueAgentToken({ botId: bot.id, threadId }), 'agent');
  // the bot's side: what the MCP bridge sends for show_component, from inside the turn
  runtime.reply = async (text) => {
    if (text.includes('groceries')) {
      const r = await agent.call('agent.ui', { op: 'show', args: { component: 'tasks', props: { title: 'Groceries', items: [{ id: 'milk', text: 'Milk' }, { id: 'eggs', text: 'Eggs' }] } } });
      return r.isError ? `failed: ${r.text}` : 'Here is your list.';
    }
    if (text.includes('hotels')) {
      await agent.call('agent.ui', { op: 'show', args: { component: 'cards', props: { title: 'Hotels', items: [{ id: 'h1', title: 'Hilton Riyadh', price: '850 SAR', actions: [{ id: 'book', label: 'Book', style: 'primary' }] }] } } });
      return 'Two options.';
    }
    return 'OK.';
  };
}, 30_000);

afterAll(async () => {
  for (const c of clients) c.close();
  await core?.stop();
  rmSync(root, { recursive: true, force: true });
});

describe('cards through the core', () => {
  it('a card the bot shows in its turn lands in its reply, for every device', async () => {
    await turn('make my groceries list');
    const [card] = cardsIn();
    expect(card?.part).toMatchObject({ type: 'component', kind: 'tasks', title: 'Groceries', status: 'ready', rev: 1 });
    expect(card?.msg.role).toBe('agent');
    expect(card?.part.text).toBe('**Groceries**\n- [ ] Milk\n- [ ] Eggs');
  });

  it('the owner ticks it; the bot reads it and hears of it with the next message', async () => {
    const { msg, part } = cardsIn()[0]!;
    const r = await owner.call('chat.ui', { threadId, messageId: msg.id, componentId: part.id, event: { type: 'toggle', item: 'milk', done: true } });
    expect(r.rev).toBe(2);
    expect(cardsIn()[0]!.part.props.items).toEqual([{ id: 'milk', text: 'Milk', done: true }, { id: 'eggs', text: 'Eggs', done: false }]);
    const read = await agent.call('agent.ui', { op: 'read', args: { id: part.id } });
    expect(read.text).toContain('"done":true');
    await turn('thanks');
    expect(lastPromptText()).toContain('the user changed your cards on “Groceries”');
    expect(lastPromptText()).toContain('ticked “Milk”');
  });

  it('a card the user can\'t change that way is refused with the reason', async () => {
    const { msg, part } = cardsIn()[0]!;
    await expect(owner.call('chat.ui', { threadId, messageId: msg.id, componentId: part.id, event: { type: 'toggle', item: 'bread', done: true } })).rejects.toThrow('No item');
  });

  it('a button press is the owner\'s next message, and the bot is told what was pressed', async () => {
    await turn('find hotels');
    const { msg, part } = cardsIn().find((c) => c.part.kind === 'cards')!;
    const done = new Promise<void>((resolve) => {
      const off = core.ctx.bus.on((e) => { if (e.event === 'message.completed' && (e.payload as { threadId: string }).threadId === threadId) { off(); resolve(); } });
    });
    await owner.call('chat.ui', { threadId, messageId: msg.id, componentId: part.id, event: { type: 'action', action: 'book', item: 'h1' } });
    await done;
    const users = core.services.threads.messages(threadId, { limit: 100 }).filter((m) => m.role === 'user');
    expect(users.at(-1)!.parts[0]).toEqual({ type: 'text', text: 'Book · Hilton Riyadh' });
    expect(lastPromptText()).toContain('the user pressed “Book” (action "book") on “Hilton Riyadh” (item h1)');
    expect(cardsIn().find((c) => c.part.kind === 'cards')!.part.picks).toEqual([{ action: 'book', item: 'h1', at: expect.any(Number) }]);
  });

  it('a bot can only reach the cards of its own chat', async () => {
    const other = core.services.bots.create({ name: 'Other', providerId: core.services.bots.list()[0]!.providerId });
    const otherThread = core.services.threads.chatFor(other.id).id;
    const stranger = await connect(core.ctx.auth.issueAgentToken({ botId: other.id, threadId: otherThread }), 'agent-other');
    const { part } = cardsIn()[0]!;
    const r = await stranger.call('agent.ui', { op: 'update', args: { id: part.id, ops: [{ op: 'set', path: '/items/@milk/done', value: false }] } });
    expect(r.isError).toBe(true);
    expect(cardsIn()[0]!.part.props.items).toEqual(expect.arrayContaining([{ id: 'milk', text: 'Milk', done: true }]));
  });
});
