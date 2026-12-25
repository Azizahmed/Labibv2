/**
 * LABIB: a message waits for a free place when as many agents run on the cloud computer as the plan allows: in order, one
 * line for every chat, started by itself when a place is free. It can be taken back, a restart loses none and runs none
 * twice, a larger plan makes room, and a Telegram chat, a team, a hand-off, a routine and an agent that asks another one
 * all get their answer. The limit holds the whole time.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Bot, Message, Thread } from '@appubot/protocol';
import { unreadStop } from '@appubot/protocol';
import type { PromptBlock } from '@appubot/agent-runtime';
import { createCore, type Core } from '../app';
import type { CoreDeps } from '../context';
import { FakeRuntime } from '../testing/fakeRuntime';
import { silentLogger } from '../util';
import { PLACE_KEPT_MS } from './places';

const roots: string[] = [];
const cores: Core[] = [];
afterEach(async () => {
  for (const c of cores.splice(0)) await c.stop();
  for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true });
});

const until = async (ok: () => boolean, what = 'it', ms = 5000) => {
  const end = Date.now() + ms;
  while (!ok()) { if (Date.now() > end) throw new Error(`timed out waiting for ${what}`); await new Promise((r) => setTimeout(r, 5)); }
};
const rest = (ms = 40) => new Promise((r) => setTimeout(r, ms));

/**
 * One cloud computer of `atOnce` agents. A prompt with `#word` in it answers "word done" once `end('word')` is called;
 * `asks` scripts an agent that does something in the middle of its turn. `most` is the most turns at work at once.
 */
async function computer(atOnce: number, o: { root?: string; bots?: string[] } = {}) {
  const root = o.root ?? mkdtempSync(join(tmpdir(), 'labib-places-'));
  if (!o.root) roots.push(root);
  let runtime!: FakeRuntime;
  const cloud: NonNullable<CoreDeps['cloud']> = { publicUrl: 'https://ab12cd34ef.c.labib.bot', controlToken: 'ctl', backendUrl: 'https://cloud.test', backendToken: 'bk', maxLiveSessions: atOnce };
  const core = createCore({
    paths: { dataDir: join(root, 'data'), botsRoot: join(root, 'bots'), filesDir: join(root, 'data', 'files'), logsDir: join(root, 'logs'), bridgePath: '/nonexistent/bridge.mjs' },
    runtime: (hooks) => (runtime = new FakeRuntime(hooks)),
    openExternal: () => undefined, openTerminal: () => undefined, nativeNotify: () => undefined,
    version: '0.0.0-test', hostName: 'Labib Cloud', log: silentLogger, validate: true, port: 0, quiet: true,
    computerBackends: () => [], helperTransport: () => null, cloud,
  });
  cores.push(core);
  const began: string[] = [];
  const gates = new Map<string, () => void>();
  const asks = new Map<string, () => Promise<string>>();
  let now = 0;
  const seen = { most: 0, sessions: 0 };
  const own = FakeRuntime.prototype.prompt;
  runtime.prompt = async function prompt(this: FakeRuntime, sid: string, blocks: PromptBlock[]) {
    now++;
    seen.most = Math.max(seen.most, now);
    seen.sessions = Math.max(seen.sessions, this.sessions.size);
    try { return await own.call(this, sid, blocks); } finally { now--; }
  } as FakeRuntime['prompt'];
  runtime.reply = async (text) => {
    // the last word asked for: a prompt may open with the chat before it
    const word = [...text.matchAll(/#(\w+)/g)].pop()?.[1];
    if (/answered the message you sent it with message_bot/.test(text)) { began.push('late'); return `carried on: ${/Its whole answer:\n(.*)/.exec(text)?.[1]}`; }
    if (!word) return 'ok';
    began.push(word);
    const ask = asks.get(word);
    if (ask) return ask();
    await new Promise<void>((r) => gates.set(word, r));
    return `${word} done`;
  };
  await core.start();
  const s = core.services;
  const bot = (name: string): Bot => s.bots.list().find((b) => b.name === name) ?? s.bots.create({ name, providerId: s.bots.list()[0]!.providerId, computerUse: false });
  const chatOf = (name: string): string => s.threads.chatFor(bot(name).id).id;
  const say = (name: string, text: string, via: Message['via'] = 'desktop', opts: Parameters<typeof s.chat.send>[2] = {}, clientId?: string) =>
    s.chat.send({ threadId: chatOf(name), text, attachments: [], images: [], ...(clientId ? { clientId } : {}) }, via, opts);
  const end = async (word: string) => { await until(() => gates.has(word), `#${word} to run`); gates.get(word)!(); gates.delete(word); };
  const replyOf = (r: { userMessage: Message; agentMessageId: string }) => s.threads.findMessage(r.userMessage.threadId, r.agentMessageId);
  const textOf = (m?: Message) => (m?.parts ?? []).flatMap((p) => (p.type === 'text' ? [p.text] : [])).join('');
  const done = (r: { userMessage: Message; agentMessageId: string }) => until(() => replyOf(r)?.status === 'complete', `the answer to ${textOf(r.userMessage)}`);
  const thread = (name: string): Thread => s.threads.require(chatOf(name));
  const file = join(root, 'data', 'waiting-places.json');
  return { core, s, root, runtime, cloud, began, gates, asks, seen, bot, chatOf, say, end, replyOf, textOf, done, thread, file, saved: () => (existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as { chats: { threadId: string; jobs: { replyId: string }[] }[] }).chats : []) };
}

/** The computer goes away and comes back on the same disk: `crash`: with no goodbye (what is on the disk then is all there is). */
async function again(c: Awaited<ReturnType<typeof computer>>, atOnce = c.cloud.maxLiveSessions, crash = false) {
  if (crash) {
    const kept = readFileSync(c.file, 'utf8');
    await c.core.stop();
    writeFileSync(c.file, kept);
  } else await c.core.stop();
  cores.splice(cores.indexOf(c.core), 1);
  for (const g of c.gates.values()) g();
  return computer(atOnce, { root: c.root });
}

describe('a full cloud computer', () => {
  it('keeps a message waiting, says so on its chat, and starts it by itself when a place is free', async () => {
    const c = await computer(1);
    const a = c.say('Ada', '#a');
    await until(() => c.began.includes('a'));
    const b = c.say('Ben', '#b');
    expect(c.thread('Ben').place).toMatchObject({ atOnce: 1, ahead: 0, messages: [b.userMessage.id] });
    await rest();
    expect(c.replyOf(b)).toBeUndefined();
    expect(c.thread('Ben').status).toBe('idle');
    expect(c.s.chat.busyThreads()).toBe(2);
    await c.end('a');
    await until(() => c.began.includes('b'));
    expect(c.thread('Ben').place).toBeUndefined();
    expect(c.saved()).toEqual([]);
    await c.end('b');
    await c.done(b);
    await c.done(a);
    expect(c.textOf(c.replyOf(b))).toBe('b done');
    expect(c.seen).toEqual({ most: 1, sessions: 1 });
  });

  it('takes them in the order they came, over every chat, and in each chat too', async () => {
    const c = await computer(2);
    c.say('Ada', '#a1'); c.say('Ben', '#b1');
    await until(() => c.began.length === 2);
    const c1 = c.say('Cy', '#c1'); const d1 = c.say('Dee', '#d1'); const c2 = c.say('Cy', '#c2');
    // one behind Ada's running turn, sent last: Ada finishes first, and still doesn't go before those that wait
    const a2 = c.say('Ada', '#a2');
    expect(c.thread('Cy').place).toMatchObject({ ahead: 0, messages: [c1.userMessage.id, c2.userMessage.id] });
    expect(c.thread('Dee').place).toMatchObject({ ahead: 1 });
    for (const w of ['a1', 'b1', 'c1', 'd1', 'a2', 'c2']) { await until(() => c.began.length >= Math.min(6, c.began.indexOf(w) + 2)); await c.end(w); }
    for (const r of [c1, c2, d1, a2]) await c.done(r);
    expect(c.began).toEqual(['a1', 'b1', 'c1', 'd1', 'a2', 'c2']);
    expect(c.seen.most).toBe(2);
    expect(c.seen.sessions).toBeLessThanOrEqual(2);
  });

  it('takes one back while it waits, and the next in line goes on', async () => {
    const c = await computer(1);
    c.say('Ada', '#a');
    await until(() => c.began.length === 1);
    const b1 = c.say('Ben', '#b1'); const b2 = c.say('Ben', '#b2'); const d = c.say('Dee', '#d');
    expect(await c.s.chat.cancel(c.chatOf('Ben'), { messageId: b1.userMessage.id })).toEqual({ ok: true, removed: true });
    expect(c.replyOf(b1)).toMatchObject({ status: 'cancelled', stopReason: unreadStop(b1.userMessage.id), parts: [] });
    expect(c.thread('Ben').place!.messages).toEqual([b2.userMessage.id]);
    // Stop in the chat takes back all of it
    await c.s.chat.cancel(c.chatOf('Ben'));
    expect(c.thread('Ben').place).toBeUndefined();
    expect(c.thread('Dee').place).toMatchObject({ ahead: 0 });
    await c.end('a'); await c.end('d'); await c.done(d);
    expect(c.began).toEqual(['a', 'd']);
    expect(c.replyOf(b2)!.stopReason).toBe(unreadStop(b2.userMessage.id));
  });

  it('starts what waits when the plan allows more, and a smaller plan lets the agents at work finish first', async () => {
    const c = await computer(1);
    c.say('Ada', '#a');
    await until(() => c.began.length === 1);
    c.say('Ben', '#b'); c.say('Cy', '#c'); c.say('Dee', '#d');
    c.cloud.maxLiveSessions = 3;
    c.s.chat.fillPlaces();
    await until(() => c.began.length === 3);
    expect(c.began).toEqual(['a', 'b', 'c']);
    expect(c.thread('Dee').place).toMatchObject({ ahead: 0, atOnce: 3 });
    c.cloud.maxLiveSessions = 1;
    await c.end('a'); await c.end('b');
    await rest();
    expect(c.began).toEqual(['a', 'b', 'c']);
    await c.end('c'); await c.end('d');
    expect(c.seen.most).toBe(3);
  });

  it('gives the same device the same message when it sends it again, waiting or not', async () => {
    const c = await computer(1);
    c.say('Ada', '#a');
    await until(() => c.began.length === 1);
    const one = c.say('Ben', '#b', 'mobile', { device: 'phone' }, 'k1');
    const two = c.say('Ben', '#b', 'mobile', { device: 'phone' }, 'k1');
    expect(two.agentMessageId).toBe(one.agentMessageId);
    expect(c.thread('Ben').place!.messages).toEqual([one.userMessage.id]);
    const next = await again(c);
    await until(() => next.began.length === 1);
    expect(next.say('Ben', '#b', 'mobile', { device: 'phone' }, 'k1').agentMessageId).toBe(one.agentMessageId);
    await next.end('b');
    await until(() => next.replyOf(one)?.status === 'complete');
    await rest();
    expect(next.began).toEqual(['b']);
  });

  it('lets an idle agent of a chat that waits go too, and a warm-up never takes the place of what waits', async () => {
    const c = await computer(1);
    const first = c.say('Ben', 'hello');
    await c.done(first);
    c.say('Ada', '#a');
    await until(() => c.began.length === 1);
    const b = c.say('Ben', '#b');
    c.s.chat.warm(c.bot('Cy').id, undefined, { session: true });
    await rest();
    expect(c.s.chat.liveSessionCount()).toBe(1);
    await c.end('a'); await c.end('b'); await c.done(b);
    expect(c.seen).toEqual({ most: 1, sessions: 1 });
  });

  it('has no line at all on a person’s own computer', async () => {
    const c = await computer(0);
    for (const n of ['Ada', 'Ben', 'Cy', 'Dee']) c.say(n, `#${n}`);
    await until(() => c.began.length === 4);
    for (const n of ['Ada', 'Ben', 'Cy', 'Dee']) { expect(c.thread(n).place).toBeUndefined(); await c.end(n); }
    expect(existsSync(c.file)).toBe(false);
  });
});

describe('a restart while messages wait', () => {
  for (const crash of [false, true]) {
    it(`goes on with the line as it was, once each${crash ? ', after a crash too' : ''}`, async () => {
      const c = await computer(1);
      const a = c.say('Ada', '#a');
      await until(() => c.began.length === 1);
      const b1 = c.say('Ben', '#b1'); const d = c.say('Dee', '#d', 'mobile'); const b2 = c.say('Ben', '#b2');
      const n = await again(c, 1, crash);
      await until(() => n.began.length === 1);
      expect(n.thread('Dee').place).toMatchObject({ messages: [d.userMessage.id] });
      for (const w of ['b1', 'd', 'b2']) await n.end(w);
      for (const r of [b1, d, b2]) await until(() => n.replyOf(r)?.status === 'complete');
      expect(n.began).toEqual(['b1', 'd', 'b2']);
      // the turn the restart cut isn't started again by the line
      expect(n.replyOf(a)?.status).not.toBe('complete');
      expect(n.saved()).toEqual([]);
    });
  }

  it('never runs one again whose turn had begun, whatever the file says', async () => {
    const c = await computer(1);
    c.say('Ada', '#a');
    await until(() => c.began.length === 1);
    const b = c.say('Ben', '#b');
    const old = readFileSync(c.file, 'utf8');
    await c.end('a'); await c.end('b'); await c.done(b);
    await c.core.stop();
    cores.splice(cores.indexOf(c.core), 1);
    writeFileSync(c.file, old);
    const n = await computer(1, { root: c.root });
    await rest(80);
    expect(n.began).toEqual([]);
    expect(n.thread('Ben').place).toBeUndefined();
  });

  it('says it wasn’t read when the computer was off for more than a day', async () => {
    const c = await computer(1);
    c.say('Ada', '#a');
    await until(() => c.began.length === 1);
    const b = c.say('Ben', '#b');
    await c.core.stop();
    cores.splice(cores.indexOf(c.core), 1);
    const f = JSON.parse(readFileSync(c.file, 'utf8'));
    f.chats[0].since -= PLACE_KEPT_MS + 1000;
    writeFileSync(c.file, JSON.stringify(f));
    const n = await computer(1, { root: c.root });
    expect(n.replyOf(b)).toMatchObject({ status: 'cancelled', stopReason: unreadStop(b.userMessage.id) });
    await rest();
    expect(n.began).toEqual([]);
  });

  it('keeps waiting while the computer stops for a moment, and goes on when the stop is called off', async () => {
    const c = await computer(1);
    c.say('Ada', '#a');
    await until(() => c.began.length === 1);
    const b = c.say('Ben', '#b');
    const drained = c.s.chat.drainForStop(3000);
    await c.end('a');
    expect(await drained).toEqual({ finished: true, cancelled: 0 });
    await rest();
    expect(c.began).toEqual(['a']);
    expect(c.replyOf(b)).toBeUndefined();
    expect(c.s.chat.busyThreads() - c.s.chat.waitingForPlace()).toBe(0);
    c.s.chat.resumeAfterDrain();
    await c.end('b'); await c.done(b);
  });
});

describe('what isn’t a person’s message in the window', () => {
  /** a running Telegram bot without the network */
  const telegram = (c: Awaited<ReturnType<typeof computer>>, id: string) => {
    const out: string[] = [];
    const runner = (c.s.channels as unknown as { runner(id: string): Record<string, unknown> }).runner(id);
    Object.assign(runner, { tg: { api: { sendMessage: async (_c: string, t: string) => { out.push(t); return { message_id: out.length }; }, sendChatAction: async () => true } }, tgId: 7 });
    return { out, off: () => Object.assign(runner, { tg: null, tgId: null }) };
  };

  it('tells a Telegram chat of the wait once, and its answer goes back there, after a restart too', async () => {
    const c = await computer(1);
    c.s.chat.placeTellMs = 20;
    const channel = c.s.channels.add({ botId: c.bot('Ben').id }).id;
    const tg = telegram(c, channel);
    c.say('Ada', '#a');
    await until(() => c.began.length === 1);
    const b = c.say('Ben', 'please #b', 'channel');
    c.s.channels.trackTurn(b.agentMessageId, { runnerId: channel, chatId: '55', threadId: b.userMessage.threadId, replyTo: 3 });
    await until(() => tg.out.length === 1);
    expect(tg.out[0]).toMatch(/waiting/);
    expect(tg.out[0]).toContain('/stop');
    await rest(60);
    tg.off();
    const n = await again(c);
    n.s.chat.placeTellMs = 20;
    const tg2 = telegram(n, channel);
    await n.end('b');
    await until(() => tg2.out.some((t) => t.includes('b done')));
    // told once, before the restart
    expect(tg2.out.filter((t) => t.includes('waiting'))).toEqual([]);
    tg2.off();
  });

  it('says it in Arabic to who wrote in Arabic', async () => {
    const c = await computer(1);
    c.s.chat.placeTellMs = 10;
    const said: string[] = [];
    c.s.channels.said = (_id, text) => { said.push(text); };
    c.say('Ada', '#a');
    await until(() => c.began.length === 1);
    c.say('Ben', 'لخّص بريدي #b', 'channel');
    await until(() => said.length === 1);
    expect(said[0]).toMatch(/تنتظر دورها/);
    await c.end('a'); await c.end('b');
  });

  it('keeps a routine’s run as one still to come, and does it after a restart under the same reply', async () => {
    const c = await computer(1);
    c.say('Ada', '#a');
    await until(() => c.began.length === 1);
    const r = c.s.routines.create({ botId: c.bot('Ben').id, name: 'News', prompt: '#news', schedule: '0 0 1 1 *' });
    await c.s.routines.run(r.id);
    const runs = (x: typeof c) => x.s.routines.runs(0, Date.now() + 1000);
    const n = await again(c);
    await until(() => n.began.length === 1);
    expect(runs(n)[0]!.status).toBe('running');
    await n.end('news');
    await until(() => runs(n)[0]!.status === 'succeeded');
    expect(n.began).toEqual(['news']);
  });

  it('posts a team’s member’s answer to the room, after a restart too', async () => {
    const c = await computer(1);
    c.say('Ada', '#a');
    await until(() => c.began.length === 1);
    const g = c.s.groups.create({ name: 'Room', botIds: [c.bot('Ben').id], leadId: c.bot('Ben').id });
    c.s.groups.send({ id: g.id, text: '#room', attachments: [] });
    await until(() => c.saved().length === 1);
    const n = await again(c);
    await n.end('room');
    await until(() => n.s.groups.history(g.id).messages.some((m) => m.text === 'room done'));
    expect(n.s.groups.require(g.id).working).toEqual([]);
  });

  it('brings a hand-off’s answer back to the chat it came from, after a restart too', async () => {
    const c = await computer(1);
    const cy = c.say('Cy', '#c');
    await until(() => c.began.length === 1);
    c.bot('Ledger');
    const h = c.say('Ada', '@Ledger check #bill');
    expect(c.replyOf(h)).toMatchObject({ status: 'streaming', from: { name: 'Ledger' } });
    expect(c.thread('Ledger').place).toBeDefined();
    const n = await again(c);
    expect(n.replyOf(h)?.status).toBe('streaming');
    await n.end('bill');
    await until(() => n.replyOf(h)?.status === 'complete');
    expect(n.textOf(n.replyOf(h))).toBe('bill done');
    expect(n.replyOf(cy)?.status).toBe('cancelled');
  });

  it('counts a workflow step’s time from when it starts, and a restart tries the step once', async () => {
    const c = await computer(1);
    c.say('Ada', '#a');
    await until(() => c.began.length === 1);
    const t = c.s.threads.create({ botId: c.bot('Ben').id, title: 'Step', workflow: { id: 'w1', runId: 'r1' } });
    const step = c.s.chat.send({ threadId: t.id, text: '#step', attachments: [], images: [] }, 'routine', { quiet: true });
    expect(c.s.chat.waitsForPlace(step.agentMessageId)).toBe(true);
    // the run itself tries again after a restart (WorkflowsService.start), with a message of its own: not this one too
    const n = await again(c);
    await rest(60);
    expect(n.began).toEqual([]);
    expect(n.replyOf(step)?.status).toBe('cancelled');
  });

  it('lets a new agent’s greeting give way to what the person wrote', async () => {
    const c = await computer(1);
    c.say('Ada', '#a');
    await until(() => c.began.length === 1);
    const ben = c.bot('Ben');
    c.s.chat.greet(ben.id, false);
    await rest();
    const b = c.say('Ben', '#b');
    expect(c.thread('Ben').place!.messages).toEqual([b.userMessage.id]);
    await c.end('a'); await c.end('b'); await c.done(b);
    expect(c.s.threads.messages(c.chatOf('Ben')).filter((m) => m.role === 'agent')).toHaveLength(1);
  });
});

describe('an agent that asks another one', () => {
  const ask = (c: Awaited<ReturnType<typeof computer>>, from: string, to: string, text: string) =>
    c.s.agentBridge.messageBot({ botId: c.bot(from).id, threadId: c.chatOf(from) } as Parameters<typeof c.s.agentBridge.messageBot>[0], { bot: to, text, wait: true });

  it('gets the answer in its turn when another agent’s end makes room', async () => {
    const c = await computer(2);
    c.bot('Ben');
    let got: Awaited<ReturnType<typeof ask>> | undefined;
    c.asks.set('a', async () => { got = await ask(c, 'Ada', 'Ben', '#b'); return `Ben said ${got.reply}`; });
    c.say('Cy', '#c');
    await until(() => c.began.includes('c'));
    const a = c.say('Ada', '#a');
    await until(() => !!c.thread('Ben').place);
    await rest();
    expect(got).toBeUndefined();
    await c.end('c'); await c.end('b'); await c.done(a);
    expect(c.textOf(c.replyOf(a))).toBe('Ben said b done');
    expect(c.seen.most).toBe(2);
  });

  it('never holds the only place against the one it waits for: it ends its turn and the answer comes to it later', async () => {
    const c = await computer(1);
    c.bot('Ben');
    c.asks.set('a', async () => { const r = await ask(c, 'Ada', 'Ben', '#b'); return r.later ? 'I asked Ben and will carry on.' : `no: ${r.reply}`; });
    const a = c.say('Ada', '#a');
    await c.done(a);
    expect(c.textOf(c.replyOf(a))).toBe('I asked Ben and will carry on.');
    await c.end('b');
    await until(() => c.began.includes('late'));
    await until(() => c.s.threads.messages(c.chatOf('Ada')).some((m) => c.textOf(m) === 'carried on: b done' && m.status === 'complete'));
    expect(c.began).toEqual(['a', 'b', 'late']);
    expect(c.seen).toEqual({ most: 1, sessions: 1 });
  });

  it('does so when every other place waits for the person, and the answer finds its way after a restart', async () => {
    const c = await computer(2);
    c.bot('Ben');
    c.asks.set('a', async () => { const r = await ask(c, 'Ada', 'Ben', '#b'); return r.later ? 'later' : 'no'; });
    // Cy's turn asks for an approval and holds its place meanwhile; so do its words in line after it
    c.runtime.reply = ((was) => (text, sid) => (text.includes('approve') ? undefined : was!(text, sid)))(c.runtime.reply);
    c.say('Cy', 'please approve');
    await until(() => c.thread('Cy').status === 'waiting');
    const a = c.say('Ada', '#a');
    await until(() => c.replyOf(a)?.status === 'complete');
    expect(c.textOf(c.replyOf(a))).toBe('later');
    await until(() => c.began.includes('b'));
    // and the same with the restart before Ben could start
    const d = await computer(1);
    d.bot('Ben');
    d.asks.set('a', async () => { const r = await ask(d, 'Ada', 'Ben', '#b'); await new Promise<void>((x) => d.gates.set('hold', x)); return r.later ? 'later' : 'no'; });
    d.say('Ada', '#a');
    await until(() => d.gates.has('hold'));
    const n = await again(d);
    await n.end('b');
    await until(() => n.s.threads.messages(n.chatOf('Ada')).some((m) => n.textOf(m) === 'carried on: b done'));
  });

  it('drops the late answer when the person stopped the chat that asked', async () => {
    const c = await computer(1);
    c.bot('Ben');
    c.asks.set('a', async () => ((await ask(c, 'Ada', 'Ben', '#b')).later ? 'later' : 'no'));
    const a = c.say('Ada', '#a');
    await c.done(a);
    await c.s.chat.cancel(c.chatOf('Ada'));
    await c.end('b');
    await rest(60);
    expect(c.began).toEqual(['a', 'b']);
  });
});
