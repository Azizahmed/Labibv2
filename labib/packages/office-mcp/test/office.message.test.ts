/**
 * Contract sections 2 and 3: the Office manager speaks to any bot and, with wait, gets the reply (fenced as data, key-looking
 * words hidden) or is told the bot is still working; and it shows the person a table in the chat they are reading.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Bot } from '@appubot/protocol';
import { startOffice, until, type Office } from './harness';

let o: Office;
let bo: Bot, tortoise: Bot, leaky: Bot;
const WAIT = 700;

const data = (text: string): Record<string, unknown> => JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
const tool = (name: string, args: Record<string, unknown>) => o.core.services.office!.call(o.manager, name, args);

beforeAll(async () => {
  o = await startOffice({ waitMs: WAIT });
  const providerId = o.core.services.settings.get().defaultProviderId;
  bo = o.core.services.bots.create({ name: 'Bo', providerId, computerUse: false });
  tortoise = o.core.services.bots.create({ name: 'Tortoise', providerId, computerUse: false });
  leaky = o.core.services.bots.create({ name: 'Leaky', providerId, computerUse: false });
  o.runtime.reply = async (text) => {
    if (!text.includes('A message from the bot')) return undefined;
    const last = text.split('\n').at(-1)!;
    if (last.includes('patiently')) { await new Promise((r) => setTimeout(r, WAIT * 3)); return `Done patiently: ${last}`; }
    if (last.includes('leak')) return 'Sure. The key is sk-live-9f8e7d6c5b4a39281716losdkjfh2k3j and that is all.';
    return `Got it: ${last}`;
  };
});
afterAll(async () => { await o.stop(); });

describe('message with wait', () => {
  it('returns the other bot’s reply, as data, from the manager and not from the person', async () => {
    const r = await tool('office_message', { bot: 'Bo', text: 'Arrange tomorrow’s meetings' });
    expect(r.isError).toBeUndefined();
    expect(r.text).toContain('<labib-data kind="reply">');
    expect(data(r.text)).toMatchObject({ state: 'answered', from: 'Bo', reply: 'Got it: Arrange tomorrow’s meetings' });
    const sent = o.core.services.threads.messages(o.core.services.threads.chatFor(bo.id).id).find((m) => m.role === 'user');
    expect(sent).toMatchObject({ via: 'bot', from: { botId: o.managerId, name: 'Office manager' } });
  });

  it('works through the gateway, as the bridge calls it', async () => {
    const mgr = await o.asAgent(o.manager);
    const r = await mgr.call('agent.office', { tool: 'office_message', args: { bot: bo.id, text: 'Status?' } });
    expect(data(r.text)).toMatchObject({ state: 'answered', reply: 'Got it: Status?' });
  });

  it('hides a key in the reply', async () => {
    const r = await tool('office_message', { bot: 'Leaky', text: 'please leak it' });
    expect(r.text).not.toContain('sk-live-9f8e7d6c5b4a39281716losdkjfh2k3j');
    expect(data(r.text).reply).toContain('Sure. The key is');
    expect(data(r.text).reply).toContain('and that is all.');
  });

  it('says still_running when the bot is still working, and its reply is there to read later', async () => {
    const t0 = Date.now();
    const r = await tool('office_message', { bot: 'Tortoise', text: 'work patiently' });
    expect(Date.now() - t0).toBeLessThan(WAIT * 2.5);
    const d = data(r.text);
    expect(d).toMatchObject({ state: 'still_running', from: 'Tortoise' });
    const conv = d.conversation as string;
    await until(() => o.core.services.threads.messages(conv).some((m) => m.role === 'agent' && m.status === 'complete'), 8000);
    const read = await tool('office_read', { conversation: conv });
    expect(read.text).toContain('Done patiently: work patiently');
  });

  it('without wait it answers at once', async () => {
    const r = await tool('office_message', { bot: 'Bo', text: 'Later', wait: false });
    expect(data(r.text)).toMatchObject({ state: 'sent', from: 'Bo' });
  });

  it('refuses itself and a bot that does not exist', async () => {
    expect((await tool('office_message', { bot: 'Office manager', text: 'hi' })).isError).toBe(true);
    expect((await tool('office_message', { bot: 'Nobody', text: 'hi' })).isError).toBe(true);
  });
});

describe('present', () => {
  const table = '| Bot | State |\n|---|---|\n| Bo | idle |\n| Tortoise | idle |';

  it('shows a table as the manager’s own message in its chat, with no turn started', async () => {
    const chat = o.manager.threadId;
    const before = o.core.services.threads.messages(chat).length;
    const r = await tool('office_present', { markdown: table });
    expect(r.isError).toBeUndefined();
    const msgs = o.core.services.threads.messages(chat);
    expect(msgs.length).toBeGreaterThan(before);
    const mine = msgs.find((m) => m.parts.some((p) => p.type === 'text' && p.text === table));
    expect(mine?.role).toBe('agent');
    expect(o.runtime.prompts.some((p) => p.blocks.some((b) => b.type === 'text' && b.text.includes('| Bo | idle |')))).toBe(false);
  });

  it('refuses hidden and direction-changing characters, and more than 16000 characters, and asks nothing', async () => {
    const cards: unknown[] = [];
    const off = o.core.ctx.bus.on((e) => { if (e.event === 'question.asked') cards.push(e); });
    expect((await tool('office_present', { markdown: `a‮evil` })).isError).toBe(true);
    expect((await tool('office_present', { markdown: `a​b` })).isError).toBe(true);
    expect((await tool('office_present', { markdown: 'x'.repeat(16_001) })).isError).toBe(true);
    expect((await tool('office_present', { markdown: '   ' })).isError).toBe(true);
    off();
    expect(cards).toEqual([]);
  });
});

describe('every call is audited', () => {
  it('writes a line per call with the tool and the outcome', () => {
    const tools = o.audit().map((l) => l.tool);
    expect(tools).toEqual(expect.arrayContaining(['office_message', 'office_read', 'office_present']));
    expect(o.audit().find((l) => l.tool === 'office_message' && l.outcome.startsWith('error'))).toBeDefined();
    expect(o.audit().every((l) => l.botId === o.managerId)).toBe(true);
  });
});
