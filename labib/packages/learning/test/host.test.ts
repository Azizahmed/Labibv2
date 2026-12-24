/**
 * Learning in a real AppuBot core (its services, its gateway, a fake agent runtime), plugged in the way the app does
 * it (`CoreDeps.learning`): a chat with a correction goes quiet, a reflection runs on the bot's agent in a session of
 * its own, and what it finds is written into the memory with a line in the chat that Undo takes back, or waits there for
 * Keep, Edit or Discard.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import WebSocket from 'ws';
import { GatewayClient } from '@appubot/client';
import type { Bot, Message, Part } from '@appubot/protocol';
import { createCore, type Core } from '../../../../apps/desktop/src/main/core/app';
import { FakeRuntime } from '../../../../apps/desktop/src/main/core/testing/fakeRuntime';
import { RpcError, silentLogger } from '../../../../apps/desktop/src/main/core/util';
import { LearningStore, createLearningHost, learnedPart, type LearningHostApi } from '../src';

let core: Core;
let runtime: FakeRuntime;
let host: LearningHostApi;
/** the bots work on this computer */
let here = true;
let root: string;
let ada: Bot;
/** what the next reflection answers */
let answer = 'NONE';
const reflections: { text: string; sessionId: string }[] = [];
const REFLECTION = 'Review this conversation between the user and';

const until = async (ok: () => boolean, ms = 5000) => { const t0 = Date.now(); while (!ok()) { if (Date.now() - t0 > ms) throw new Error('timed out'); await new Promise((r) => setTimeout(r, 15)); } };
const turnEnds = (threadId: string) => new Promise<void>((resolve) => { const off = core.services.chat.onTurnCompleted((e) => { if (e.threadId === threadId) { off(); resolve(); } }); });
const messages = (threadId: string): Message[] => core.services.threads.messages(threadId, { limit: 500 });
const learnedParts = (threadId: string) => messages(threadId).flatMap((m) => m.parts.map((p, i) => ({ m, p, i }))).filter((x): x is { m: Message; p: Extract<Part, { type: 'system' }>; i: number } => x.p.type === 'system' && !!x.p.learned);
const memory = () => core.services.bots.getMemory(ada.id).memory;
const skillNames = () => core.services.skills.list(ada.id).map((s) => s.name);

async function say(threadId: string, text: string): Promise<void> {
  // nobody writes in the millisecond of the reply before: two messages of one moment are listed the person's first
  await new Promise((r) => setTimeout(r, 2));
  const done = turnEnds(threadId);
  core.services.chat.send({ threadId, text });
  await done;
}
/** a new chat with Ada (each test has its own: a chat reflects once per cool-down) */
const newChat = () => core.services.chat.startThread(ada.id).id;

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'labib-learning-'));
  core = createCore({
    paths: { dataDir: join(root, 'data'), botsRoot: join(root, 'bots'), filesDir: join(root, 'data', 'files'), logsDir: join(root, 'logs'), bridgePath: '/nonexistent/bridge.mjs' },
    runtime: (hooks) => (runtime = new FakeRuntime(hooks)),
    openExternal: () => undefined, openTerminal: () => undefined, nativeNotify: () => undefined,
    version: '0.0.0-test', hostName: 'test-mac', log: silentLogger, validate: true, port: 0, quiet: true,
    computerBackends: () => [], helperTransport: () => null,
    learning: (ctx) => (host = createLearningHost(ctx, { limits: { quietMs: 40, botPerDay: 100, perDay: 100 }, timeoutMs: 5_000, runs: () => here, fail: (code, message) => new RpcError(code, message) })),
  });
  await core.start();
  await core.services.providers.refresh();
  ada = core.services.bots.update(core.services.bots.list()[0]!.id, { name: 'Ada' });
  runtime.reply = (text, sessionId) => {
    if (text.includes(REFLECTION)) { reflections.push({ text, sessionId }); return answer; }
    return 'Sure, here it is.';
  };
});
afterAll(async () => {
  await core.stop();
  rmSync(root, { recursive: true, force: true });
});
beforeEach(() => {
  reflections.length = 0;
  answer = 'NONE';
  host.update({ enabled: true, botId: ada.id, learn: true });
});

describe('a chat with a correction', () => {
  it('reflects once it goes quiet, in a session of its own, and writes the lesson into the memory', async () => {
    const chat = newChat();
    await say(chat, 'Write the update for the team');
    const chatSession = core.services.threads.get(chat)!.acpSessionId;
    const promptsBefore = runtime.prompts.filter((p) => p.sessionId === chatSession).length;
    const messagesBefore = messages(chat).length;
    answer = 'MEMORY: Prefers replies in Saudi Arabic';
    await say(chat, 'لا، قصدي اكتبها باللهجة السعودية. دايمًا رد علي بالسعودي');
    await until(() => reflections.length === 1);
    await until(() => memory().includes('Prefers replies in Saudi Arabic'));

    // the reflection: its own session, in an empty folder, no MCP servers, low effort; never the chat's
    const r = reflections[0]!;
    expect(r.sessionId).not.toBe(chatSession);
    const opened = runtime.created.at(-1)!;
    expect(opened.cwd.endsWith('learning-probe')).toBe(true);
    expect(opened.mcpServers ?? []).toEqual([]);
    expect(opened.effortId).toBe('low');
    // and closed once it answered, while the chat's own session stays up
    await until(() => !runtime.sessions.has(r.sessionId));
    expect(runtime.sessions.has(chatSession!)).toBe(true);
    // the prompt carries the correction and what it means
    expect(r.text).toContain('the user corrected you');
    expect(r.text).toContain('قصدي');
    // the chat's own agent got one prompt more (the user's message), and no turn was added to the chat
    expect(runtime.prompts.filter((p) => p.sessionId === chatSession).length).toBe(promptsBefore + 1);
    await until(() => learnedParts(chat).length === 1);
    const after = messages(chat);
    expect(after.length).toBe(messagesBefore + 2);
    expect(after.filter((m) => m.role === 'user').length).toBe(2);

    // the quiet line, under the reply, with what Undo needs
    const [line] = learnedParts(chat);
    expect(line!.p.text).toBe('Learned: Prefers replies in Saudi Arabic');
    expect(line!.m.role).toBe('agent');
    const state = host.get({ botId: ada.id });
    expect(state.bot).toEqual({ id: ada.id, learn: true });
    expect(state.items[0]).toMatchObject({ id: line!.p.learned!.id, kind: 'memory', text: 'Prefers replies in Saudi Arabic', signals: expect.arrayContaining(['correction']) });

    // Undo: the memory line goes, and the chat's line says so
    const undone = host.undo(line!.p.learned!.id);
    expect(undone.removed).toBe(true);
    expect(memory()).not.toContain('Prefers replies in Saudi Arabic');
    expect(learnedParts(chat)[0]!.p.learned!.undone).toBe(true);
    expect(host.undo(line!.p.learned!.id).removed).toBe(false);

    // the same chat doesn't reflect again within its cool-down
    answer = 'MEMORY: Likes short answers';
    await say(chat, 'No, I meant shorter than that');
    await host.flush();
    expect(reflections.length).toBe(1);
  });

  it('is not reflected on where the bots don’t work now (Labib moved)', async () => {
    const chat = newChat();
    await say(chat, 'Book the room');
    answer = 'MEMORY: Wants the big room';
    here = false;
    try {
      await say(chat, 'No, I meant the big room');
      await host.flush();
    } finally { here = true; }
    expect(reflections).toEqual([]);
    expect(host.activity()).toEqual({ running: false });
  });

  it('never learns again what the user undid', async () => {
    const chat = newChat();
    await say(chat, 'Book the room');
    answer = 'MEMORY: Prefers replies in Saudi Arabic';
    await say(chat, 'No, I meant the big room');
    await host.flush();
    expect(reflections.length).toBe(1);
    expect(reflections[0]!.text).toContain('never suggest them again');
    expect(memory()).not.toContain('Prefers replies in Saudi Arabic');
    expect(learnedParts(chat)).toEqual([]);
  });
});

describe('what is learned', () => {
  it('is nothing the memory already says', async () => {
    core.services.bots.remember(ada.id, 'Their week starts on Sunday');
    const chat = newChat();
    await say(chat, 'Plan my week');
    answer = 'MEMORY: Week starts on Sunday.\nMEMORY: Wants the plan as a table';
    await say(chat, 'Always put it in a table');
    await host.flush();
    expect(reflections.length).toBe(1);
    const lines = memory().split('\n');
    expect(lines.filter((l) => /week starts on sunday/i.test(l))).toHaveLength(1);
    expect(memory()).toContain('Wants the plan as a table');
    expect(learnedParts(chat).map((x) => x.p.text)).toEqual(['Learned: Wants the plan as a table']);
  });

  it('is never a secret: the Vault\'s values and passwords are hidden from the reflection and never written', async () => {
    core.services.vault.save({ kind: 'login', name: 'Wifi', site: 'home', username: 'me', secrets: { password: 'BlueFalcon77' } });
    const chat = newChat();
    await say(chat, 'Connect to the wifi, the password is BlueFalcon77');
    answer = 'MEMORY: Their wifi password is BlueFalcon77\nMEMORY: Their card is 4111 1111 1111 1111';
    await say(chat, 'Next time just do it without asking');
    await host.flush();
    expect(reflections.length).toBe(1);
    expect(reflections[0]!.text).not.toContain('BlueFalcon77');
    expect(memory()).not.toContain('BlueFalcon77');
    expect(memory()).not.toContain('4111');
    expect(learnedParts(chat)).toEqual([]);
  });

  it('may be a skill, which waits, and once kept Undo deletes', async () => {
    const chat = newChat();
    await say(chat, 'Close the month');
    answer = 'SKILL: Monthly close | Closes the month in the ledger | Open the ledger; Export the trial balance; Email it to finance';
    await say(chat, 'From now on do it this way: open the ledger, export the trial balance, email it to finance');
    await host.flush();
    await until(() => learnedParts(chat).length === 1);
    expect(skillNames()).not.toContain('monthly-close');
    let [line] = learnedParts(chat);
    expect(line!.p.text).toBe('Suggested skill: monthly-close: Closes the month in the ledger');
    expect(line!.p.learned).toMatchObject({ status: 'waiting', skill: 'monthly-close' });
    host.keep(line!.p.learned!.id);
    expect(skillNames()).toContain('monthly-close');
    [line] = learnedParts(chat);
    expect(line!.p.text).toBe('Learned a skill: monthly-close: Closes the month in the ledger');
    expect(line!.p.learned!.status).toBeUndefined();
    expect(host.undo(line!.p.learned!.id).removed).toBe(true);
    expect(skillNames()).not.toContain('monthly-close');
  });
});

describe('a lesson the bot worked out itself', () => {
  /** a chat whose reflection found this, waiting; its line's id */
  async function suggested(reply: string, correction: string): Promise<{ chat: string; id: string }> {
    const chat = newChat();
    await say(chat, 'Write the weekly report');
    answer = reply;
    await say(chat, correction);
    await host.flush();
    await until(() => learnedParts(chat).length === 1);
    return { chat, id: learnedParts(chat)[0]!.p.learned!.id };
  }

  it('waits with the user\'s own words, and is written only once kept', async () => {
    const { chat, id } = await suggested('LESSON: Checks the totals against the ledger before sending | "you forgot the ledger totals"', 'You forgot the ledger totals');
    expect(memory()).not.toContain('Checks the totals');
    const line = learnedParts(chat)[0]!.p;
    expect(line.text).toBe('Suggested lesson: Checks the totals against the ledger before sending');
    expect(line.learned).toEqual({ id, status: 'waiting', quote: 'you forgot the ledger totals' });
    expect(host.get({ id }).items).toHaveLength(1);
    expect(host.keep(id).item.status).toBeUndefined();
    expect(memory()).toContain('Checks the totals against the ledger before sending');
    expect(learnedParts(chat)[0]!.p).toEqual({ type: 'system', level: 'info', text: 'Learned: Checks the totals against the ledger before sending', learned: { id } });
    // and Undo takes it back as any other
    expect(host.undo(id).removed).toBe(true);
    expect(memory()).not.toContain('Checks the totals');
  });

  it('is kept in the user\'s own wording, never with a secret or empty', async () => {
    const { chat, id } = await suggested('LESSON: Uses the finance template for reports', 'No, I meant the finance template');
    expect(() => host.keep(id, '   ')).toThrow(/empty/);
    expect(() => host.keep(id, 'The password is hunter2222')).toThrow(/secret/);
    expect(memory()).not.toContain('hunter2222');
    host.keep(id, 'Uses the 2026 finance template for monthly reports');
    expect(memory()).toContain('Uses the 2026 finance template for monthly reports');
    expect(learnedParts(chat)[0]!.p.text).toBe('Learned: Uses the 2026 finance template for monthly reports');
    // a second window's late answer changes nothing
    expect(host.discard(id).item.status).toBeUndefined();
    expect(memory()).toContain('Uses the 2026 finance template for monthly reports');
  });

  it('is never suggested again once discarded, with Discard or an older app\'s Undo', async () => {
    const a = await suggested('LESSON: Puts charts before tables', 'No, I meant charts first');
    host.discard(a.id);
    expect(learnedParts(a.chat)[0]!.p).toMatchObject({ text: 'Suggested lesson: Puts charts before tables (discarded)', learned: { undone: true, status: 'discarded' } });
    expect(host.keep(a.id).item.status).toBe('discarded');
    const b = await suggested('LESSON: Signs reports with the team name', 'You forgot the team name');
    expect(host.undo(b.id)).toMatchObject({ removed: false, item: { status: 'discarded' } });
    expect(memory()).not.toMatch(/charts before tables|team name/);
    const chat = newChat();
    await say(chat, 'Write the weekly report');
    answer = 'LESSON: Puts charts before tables';
    reflections.length = 0;
    await say(chat, 'No, I meant charts first');
    await host.flush();
    expect(reflections[0]!.text).toContain('Puts charts before tables');
    expect(learnedParts(chat)).toEqual([]);
  });

  it('waits though the bot says the user stated it, when no preference was heard', async () => {
    const { id } = await suggested('MEMORY: Likes reports in blue', 'No, I meant the other one');
    expect(host.get({ id }).items[0]!.status).toBe('waiting');
    expect(memory()).not.toContain('blue');
    host.discard(id);
  });

  it('is dropped with a secret in its quote, and loses a quote nobody said', async () => {
    const { id } = await suggested('LESSON: Opens the vault first | "the code is 482913"\nLESSON: Opens the archive first | "please open the archive"', 'You forgot the archive');
    const item = host.get({ id }).items[0]!;
    expect(item).toMatchObject({ text: 'Opens the archive first', status: 'waiting' });
    expect(item.quote).toBeUndefined();
    expect(readFileSync(join(root, 'data', 'learning.json'), 'utf8')).not.toContain('482913');
    host.discard(id);
  });

  it('leaves alone what the memory said before it was kept', async () => {
    const { id } = await suggested('LESSON: Names files by date', 'You forgot the file names');
    core.services.bots.remember(ada.id, 'Names files by date');
    host.keep(id);
    expect(host.undo(id).removed).toBe(false);
    expect(memory()).toContain('Names files by date');
  });
});

describe('a skill the bot saves itself', () => {
  const ctx = (threadId: string) => ({ botId: ada.id, threadId }) as Parameters<Core['services']['agentBridge']['saveSkill']>[0];
  const save = (threadId: string, body: string, name = 'make-invoice') => core.services.agentBridge.saveSkill(ctx(threadId), name, 'Makes an invoice', body);

  it('waits for the user, and the newest text waits in its place', async () => {
    const chat = newChat();
    await say(chat, 'Make an invoice');
    expect(save(chat, '1. Open Numbers')).toMatchObject({ name: 'make-invoice', waiting: true, path: '' });
    expect(save(chat, '1. Open Excel')).toMatchObject({ waiting: true });
    expect(skillNames()).not.toContain('make-invoice');
    expect(learnedParts(chat)).toHaveLength(1);
    const id = learnedParts(chat)[0]!.p.learned!.id;
    expect(host.get({ id }).items[0]!.proposal).toEqual({ description: 'Makes an invoice', body: '1. Open Excel' });
    host.keep(id, '1. Open Excel\n2. Fill in the template');
    expect(core.services.skills.get(ada.id, 'make-invoice').body).toBe('1. Open Excel\n2. Fill in the template');
    // the same text again is there already
    expect(save(chat, '1. Open Excel\n2. Fill in the template').waiting).toBeUndefined();
  });

  it('shows the old text beside a change, and Undo puts it back', async () => {
    const chat = newChat();
    await say(chat, 'Make an invoice');
    save(chat, '1. Open the portal');
    const id = learnedParts(chat)[0]!.p.learned!.id;
    expect(host.get({ id }).items[0]!.proposal!.before).toEqual({ description: 'Makes an invoice', body: '1. Open Excel\n2. Fill in the template' });
    host.keep(id);
    expect(core.services.skills.get(ada.id, 'make-invoice').body).toBe('1. Open the portal');
    host.undo(id);
    expect(core.services.skills.get(ada.id, 'make-invoice').body).toBe('1. Open Excel\n2. Fill in the template');
  });

  it('waits the same way in a routine, with its line under the finished reply, whatever the switch says', async () => {
    host.update({ botId: ada.id, learn: false });
    const chat = core.services.threads.create({ botId: ada.id, source: 'routine' }).id;
    let waiting: boolean | undefined;
    const reply = runtime.reply;
    runtime.reply = (text, sessionId) => { if (text.includes('every morning')) waiting = save(chat, '1. Read the inbox', 'inbox-check').waiting; return reply!(text, sessionId); };
    await say(chat, 'Do this every morning');
    runtime.reply = reply;
    expect(waiting).toBe(true);
    await until(() => learnedParts(chat).length === 1);
    expect(learnedParts(chat)[0]!.m.role).toBe('agent');
    expect(messages(chat).filter((m) => m.role === 'agent')).toHaveLength(1);
    expect(skillNames()).not.toContain('inbox-check');
    host.discard(learnedParts(chat)[0]!.p.learned!.id);
  });

  it('is saved at once when the user recorded it with Teach', () => {
    const chat = newChat();
    const teach = core.services.teach;
    const was = { is: teach.isTeachThread, saved: teach.onSkillSaved };
    let told = '';
    teach.isTeachThread = (id) => id === chat;
    teach.onSkillSaved = (_id, name) => { told = name; };
    try {
      expect(save(chat, '1. Open the bank', 'pay-bills')).toMatchObject({ source: 'taught' });
      expect(skillNames()).toContain('pay-bills');
      expect(told).toBe('pay-bills');
      expect(learnedParts(chat)).toEqual([]);
    } finally { teach.isTeachThread = was.is; teach.onSkillSaved = was.saved; }
  });

  it('is refused with a key in it, not for a date or a long number', async () => {
    const chat = newChat();
    await say(chat, 'Save it');
    expect(() => save(chat, 'Use sk-test-0000000000000000000000000000', 'call-api')).toThrow(/key or token/);
    expect(save(chat, 'Reports since 2026-01-01 2026-02-01 go under account 1234567890', 'old-reports').waiting).toBe(true);
    host.discard(learnedParts(chat)[0]!.p.learned!.id);
  });
});

describe('the corrections counter', () => {
  it('reads the chats that are there, once each request, and keeps nothing of it', async () => {
    const bot = core.services.bots.create({ name: 'Counted', job: 'Counts', providerId: ada.providerId });
    const chat = core.services.chat.startThread(bot.id).id;
    await say(chat, 'Send the numbers for March');
    await say(chat, 'No, I meant April');
    await say(chat, 'Thanks');
    const last = () => host.get({ botId: bot.id }).corrections!.at(-1);
    expect(host.get({ botId: bot.id }).corrections).toHaveLength(8);
    expect(last()).toMatchObject({ requests: 3, corrected: 1 });
    const reply = messages(chat).filter((m) => m.role === 'agent').at(-1)!;
    core.services.chat.react(chat, reply.id, 'user', '👎');
    expect(last()).toMatchObject({ requests: 3, corrected: 2 });
    host.flush();
    expect(readFileSync(join(root, 'data', 'learning.json'), 'utf8')).not.toContain('corrected');
    expect(host.get({}).corrections).toBeUndefined();
  });
});

describe('what is kept on disk', () => {
  it('reads a file from before suggestions as it was: kept and undone', () => {
    const dir = mkdtempSync(join(tmpdir(), 'labib-learning-old-'));
    try {
      writeFileSync(join(dir, 'learning.json'), JSON.stringify({
        version: 1, enabled: true, bots: {}, budget: { threads: {}, day: { day: '', total: 0, bots: {} } },
        items: [{ id: 'a', botId: 'b', kind: 'memory', text: 'Kept', signals: ['correction'], createdAt: 1 }, { id: 'c', botId: 'b', kind: 'memory', text: 'Gone', signals: [], createdAt: 2, undoneAt: 3 }],
      }));
      const [kept, gone] = new LearningStore(dir).data.items;
      expect(learnedPart(kept!)).toEqual({ type: 'system', level: 'info', text: 'Learned: Kept', learned: { id: 'a' } });
      expect(learnedPart(gone!)).toEqual({ type: 'system', level: 'info', text: 'Learned: Gone (undone)', learned: { id: 'c', undone: true } });
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it('goes to another copy whole: a suggestion kept there is kept here', async () => {
    const chat = newChat();
    await say(chat, 'Write the weekly report');
    answer = 'LESSON: Sends drafts before noon';
    await say(chat, 'You forgot the draft');
    await host.flush();
    await until(() => learnedParts(chat).length === 1);
    const id = learnedParts(chat)[0]!.p.learned!.id;
    const record = host.synced.get(`item:${id}`)!;
    expect(record).toMatchObject({ status: 'waiting', text: 'Sends drafts before noon' });
    // the other copy kept it: the record without its status
    const { status: _s, ...kept } = record;
    host.synced.write(new Map([[`item:${id}`, { ...kept, entry: '- Sends drafts before noon' }]]));
    expect(host.get({ id }).items[0]!.status).toBeUndefined();
    expect(host.discard(id).item.undoneAt).toBeUndefined();
  });
});

describe('what starts a reflection', () => {
  it('a thumbs down on a reply', async () => {
    const chat = newChat();
    await say(chat, 'Summarise the meeting');
    const reply = messages(chat).filter((m) => m.role === 'agent').at(-1)!;
    answer = 'LESSON: Wants meeting summaries as action items';
    core.services.chat.react(chat, reply.id, 'user', '👎');
    await until(() => reflections.length === 1);
    expect(reflections[0]!.text).toContain('the user reacted unhappily to a reply');
    expect(reflections[0]!.text).toContain('[the user reacted 👎]');
    await until(() => learnedParts(chat).length === 1);
    expect(learnedParts(chat)[0]!.p.learned!.status).toBe('waiting');
  });

  it('nothing at all in a chat without a signal', async () => {
    const chat = newChat();
    await say(chat, 'Summarise the meeting');
    await say(chat, 'Thanks, that is great');
    await host.flush();
    expect(reflections).toEqual([]);
  });

  it('nothing for a bot whose switch is off, nor for any bot with the global switch off', async () => {
    host.update({ botId: ada.id, learn: false });
    let chat = newChat();
    await say(chat, 'Draft the email');
    await say(chat, 'No, I meant a formal one');
    await host.flush();
    expect(reflections).toEqual([]);
    host.update({ botId: ada.id, learn: true, enabled: false });
    chat = newChat();
    await say(chat, 'Draft the email');
    await say(chat, 'No, I meant a formal one');
    await host.flush();
    expect(reflections).toEqual([]);
    expect(host.get({ botId: ada.id })).toMatchObject({ enabled: false, bot: { learn: true } });
  });
});

describe('the window\'s calls', () => {
  it('learning.get, learning.update and learning.undo answer the owner, checked against the protocol', async () => {
    const c = new GatewayClient({
      baseUrl: `http://127.0.0.1:${core.gateway.port}`, token: core.ownerToken, device: { id: 'owner-window', name: 'window', platform: 'cli' },
      WebSocketImpl: WebSocket as unknown as typeof globalThis.WebSocket, callTimeoutMs: 10_000,
    });
    await new Promise<void>((resolve, reject) => {
      const off = c.onState((s, err) => { if (s === 'connected') { off(); resolve(); } if (s === 'unauthorized') { off(); reject(new Error(String(err))); } });
      c.connect();
    });
    try {
      const got = await c.call('learning.get', { botId: ada.id });
      expect(got.enabled).toBe(true);
      expect(got.items.length).toBeGreaterThan(0);
      const off = await c.call('learning.update', { botId: ada.id, learn: false });
      expect(off.bot).toEqual({ id: ada.id, learn: false });
      expect(got.corrections).toHaveLength(8);
      const waits = got.items.find((i) => i.status === 'waiting')!;
      expect((await c.call('learning.get', { id: waits.id })).items).toHaveLength(1);
      expect((await c.call('learning.discard', { id: waits.id })).item.status).toBe('discarded');
      await expect(c.call('learning.keep', { id: 'nope' })).rejects.toMatchObject({ code: 'not_found' });
      const kept = got.items.find((i) => !i.undoneAt && !i.status)!;
      const r = await c.call('learning.undo', { id: kept.id });
      expect(r.item.undoneAt).toBeTypeOf('number');
      await expect(c.call('learning.undo', { id: 'nope' })).rejects.toMatchObject({ code: 'not_found' });
    } finally {
      c.close();
    }
  });
});
