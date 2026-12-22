/**
 * After a move (docs/HOME-DESIGN.md): the chat synced, the agent's session didn't. A turn here begins with what that
 * session hasn't seen, once; the chat shows one line where Labib moved; and nothing is taken while it works elsewhere.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { newId, type Bot, type Message, type Thread } from '@appubot/protocol';
import { createCore, type Core } from '../app';
import { Hlc } from '../sync/hlc';
import type { Home } from '../sync/home';
import { FakeRuntime } from '../testing/fakeRuntime';
import { RpcError, silentLogger } from '../util';

let core: Core;
let runtime: FakeRuntime;
let root: string;
let wasSync: string | undefined;
/** the other copy's clock */
const other = new Hlc('othercopy0');

const makeCore = () => createCore({
  paths: { dataDir: join(root, 'data'), botsRoot: join(root, 'bots'), filesDir: join(root, 'data', 'files'), logsDir: join(root, 'logs'), bridgePath: '/nonexistent/bridge.mjs' },
  runtime: (hooks) => (runtime = new FakeRuntime(hooks)),
  openExternal: () => undefined, openTerminal: () => undefined, nativeNotify: () => undefined,
  version: '0.0.0-test', hostName: 'test-mac', log: silentLogger, validate: true, port: 0, quiet: true,
  computerBackends: () => [], helperTransport: () => null,
});

const until = async (test: () => boolean, ms = 4000) => {
  const end = Date.now() + ms;
  while (!test()) { if (Date.now() > end) throw new Error('timed out'); await new Promise((r) => setTimeout(r, 10)); }
};

beforeAll(async () => {
  wasSync = process.env.LABIB_SYNC;
  process.env.LABIB_SYNC = '1';
  root = mkdtempSync(join(tmpdir(), 'labib-briefing-'));
  core = makeCore();
  await core.start();
  runtime.reply = () => 'Sure.';
});

afterAll(async () => {
  await core.stop();
  rmSync(root, { recursive: true, force: true });
  if (wasSync === undefined) delete process.env.LABIB_SYNC; else process.env.LABIB_SYNC = wasSync;
});

/** an agent of its own for a test, and its chat */
const chat = (name: string): { bot: Bot; thread: Thread } => {
  const bot = core.services.bots.create({ name, providerId: 'claude-code' } as Parameters<typeof core.services.bots.create>[0]);
  return { bot, thread: core.services.threads.chatFor(bot.id) };
};

/** a message as sync brings it from another copy */
function arrive(threadId: string, role: 'user' | 'agent', text: string): Message {
  const at = Date.now();
  const m: Message = { id: newId('msg'), threadId, role, parts: [{ type: 'text', text }], status: 'complete', via: 'desktop', createdAt: at, updatedAt: at };
  core.services.sync!.receive([{ h: other.tick(), c: 'messages', k: threadId, f: m.id, v: m }]);
  return m;
}

/** sends, waits for the turn, and gives what the agent was asked */
async function ask(threadId: string, text: string): Promise<string> {
  const n = runtime.prompts.length;
  const r = core.services.chat.send({ threadId, text, attachments: [], images: [] }, 'desktop');
  await until(() => core.services.threads.messages(threadId).some((m) => m.id === r.agentMessageId && m.status !== 'streaming'));
  await until(() => !core.services.chat.isBusy(threadId));
  return runtime.prompts.slice(n).at(-1)!.blocks.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('\n');
}
const BRIEF = '<earlier-conversation>';
const session = (threadId: string) => core.services.threads.require(threadId).acpSessionId!;

describe('what the session here hasn’t seen', () => {
  it('nothing, while the chat never left: no briefing', async () => {
    const { thread } = chat('Stays');
    expect(await ask(thread.id, 'alpha')).not.toContain(BRIEF);
    expect(await ask(thread.id, 'beta')).not.toContain(BRIEF);
  });

  it('what came from the other copy, on the next turn and not again', async () => {
    const { thread } = chat('Moves');
    await ask(thread.id, 'the first word is heron');
    arrive(thread.id, 'user', 'the second word is otter');
    arrive(thread.id, 'agent', 'Noted: otter.');
    const told = await ask(thread.id, 'what did I just tell you?');
    expect(told).toContain(BRIEF);
    expect(told).toContain('the second word is otter');
    expect(told).toContain('Noted: otter.');
    expect(told).not.toContain('heron'); // that session heard it itself
    expect(told.indexOf(BRIEF)).toBeLessThan(told.indexOf('what did I just tell you?'));
    expect(await ask(thread.id, 'and now?')).not.toContain(BRIEF);
  });

  it('only this chat’s: nothing said in another', async () => {
    const one = chat('Mine');
    const two = chat('Theirs');
    await ask(one.thread.id, 'hello');
    await ask(two.thread.id, 'hello');
    arrive(two.thread.id, 'user', 'THE-OTHER-CHAT');
    arrive(one.thread.id, 'user', 'this chat');
    const told = await ask(one.thread.id, 'go on');
    expect(told).toContain('this chat');
    expect(told).not.toContain('THE-OTHER-CHAT');
  });

  it('a chat that was never here: all of it, to the new session', async () => {
    const { thread } = chat('New here');
    arrive(thread.id, 'user', 'made in the cloud');
    arrive(thread.id, 'agent', 'Yes, in the cloud.');
    const told = await ask(thread.id, 'still there?');
    expect(told).toContain('made in the cloud');
    expect(told).not.toContain('<conversation-so-far>'); // one recap, not two
    expect(await ask(thread.id, 'good')).not.toContain(BRIEF);
  });

  it('a session that is gone: all of it where the chat has been elsewhere, the usual recap where it hasn’t', async () => {
    const away = chat('Lost away');
    const home = chat('Lost home');
    await ask(away.thread.id, 'said here');
    await ask(home.thread.id, 'said at home');
    arrive(away.thread.id, 'user', 'said there');
    core.services.chat.forgetSession(away.thread.id);
    core.services.chat.forgetSession(home.thread.id);
    const a = await ask(away.thread.id, 'go on');
    expect(a).toContain(BRIEF);
    expect(a).toContain('said here');
    expect(a).toContain('said there');
    expect(a).not.toContain('<conversation-so-far>');
    const h = await ask(home.thread.id, 'go on');
    expect(h).toContain('<conversation-so-far>');
    expect(h).not.toContain(BRIEF);
  });

  it('a turn that failed before the agent had it doesn’t count as told', async () => {
    const { thread } = chat('Fails');
    await ask(thread.id, 'hello');
    arrive(thread.id, 'user', 'remember the badger');
    expect(await ask(thread.id, 'please fail')).toContain('badger');
    expect(await ask(thread.id, 'again')).toContain('badger');
    expect(await ask(thread.id, 'once more')).not.toContain(BRIEF);
  });

  it('nor one on a session that had nothing yet: the whole chat again', async () => {
    const { thread } = chat('Fails first');
    arrive(thread.id, 'user', 'remember the lynx');
    expect(await ask(thread.id, 'please fail')).toContain('lynx');
    expect(await ask(thread.id, 'again')).toContain('lynx');
  });

  it('survives a restart: told once stays told, not yet told is still told', async () => {
    const told = chat('Told');
    const waiting = chat('Waiting');
    await ask(told.thread.id, 'hello');
    await ask(waiting.thread.id, 'hello');
    arrive(told.thread.id, 'user', 'told before the restart');
    await ask(told.thread.id, 'go on');
    arrive(waiting.thread.id, 'user', 'came before the restart');
    const sessions = [session(told.thread.id), session(waiting.thread.id)];
    await core.stop();
    core = makeCore();
    await core.start();
    runtime.reply = () => 'Sure.';
    for (const s of sessions) runtime.saved.add(s); // the agent's own session files are still there
    expect(await ask(told.thread.id, 'after')).not.toContain(BRIEF);
    expect(await ask(waiting.thread.id, 'after')).toContain('came before the restart');
    expect(session(told.thread.id)).toBe(sessions[0]);
  });

  it('a turn of Labib’s own (a goal’s next step) hears it too', async () => {
    const { thread } = chat('Goal');
    await ask(thread.id, 'hello');
    arrive(thread.id, 'user', 'the goal moved on');
    const n = runtime.prompts.length;
    core.services.chat.ownTurn(thread.id, 'next step of the goal');
    await until(() => runtime.prompts.length > n && !core.services.chat.isBusy(thread.id));
    expect(JSON.stringify(runtime.prompts.at(-1)!.blocks)).toContain('the goal moved on');
  });

  it('a routine’s run hears it, as any turn', async () => {
    const { bot, thread } = chat('Routine');
    await ask(thread.id, 'hello');
    arrive(thread.id, 'user', 'told on the other side');
    const r = core.services.routines.create({ botId: bot.id, name: 'Morning', prompt: 'morning check', schedule: '0 9 * * *', enabled: false } as Parameters<typeof core.services.routines.create>[0]);
    const n = runtime.prompts.length;
    await core.services.routines.run(r.id);
    await until(() => runtime.prompts.length > n && !core.services.chat.isBusy(thread.id));
    expect(JSON.stringify(runtime.prompts.at(-1)!.blocks)).toContain('told on the other side');
  });

  it('a group room’s member hears it, in its own thread there', async () => {
    const a = chat('Room one');
    const b = chat('Room two');
    const g = core.services.groups.create({ name: 'Room', botIds: [a.bot.id, b.bot.id] } as Parameters<typeof core.services.groups.create>[0]);
    const theirs = () => core.services.threads.list({ limit: 1000 }).find((t) => t.source === 'group' && t.groupId === g.id && t.botId === a.bot.id);
    core.services.groups.send({ id: g.id, text: '@Room one hello' } as Parameters<typeof core.services.groups.send>[0]);
    await until(() => !!theirs() && core.services.threads.messages(theirs()!.id).some((m) => m.role === 'agent' && m.status === 'complete'));
    await until(() => !core.services.chat.isBusy(theirs()!.id));
    arrive(theirs()!.id, 'agent', 'said by me in the cloud');
    const n = runtime.prompts.length;
    core.services.groups.send({ id: g.id, text: '@Room one again' } as Parameters<typeof core.services.groups.send>[0]);
    await until(() => runtime.prompts.length > n && !core.services.chat.isBusy(theirs()!.id));
    expect(JSON.stringify(runtime.prompts.slice(n).map((p) => p.blocks))).toContain('said by me in the cloud');
  });
});

describe('the line where Labib moved', () => {
  const lines = (threadId: string) => core.services.threads.messages(threadId).filter((m) => m.parts.some((p) => p.type === 'system' && /Labib|لبيب/.test(p.text)));
  const words = (threadId: string) => lines(threadId).map((m) => (m.parts[0] as { text: string }).text);

  it('is one per move in each chat, however often it is told, and never part of a briefing', async () => {
    const { thread } = chat('Lines');
    const empty = chat('Never used').thread;
    await ask(thread.id, 'hello');
    const up = Date.now() + 1;
    const was = core.services.threads.require(thread.id);
    core.services.chat.noteMove('cloud', up);
    // a line is no news: the chat keeps its place in the list and its preview
    expect(core.services.threads.require(thread.id)).toMatchObject({ updatedAt: was.updatedAt, lastMessagePreview: was.lastMessagePreview });
    core.services.chat.noteMove('cloud', up);
    expect(words(thread.id)).toEqual(['Labib moved to the cloud']);
    expect(lines(thread.id)[0]).toMatchObject({ createdAt: up, role: 'agent', via: 'system', status: 'complete' });
    expect(lines(empty.id)).toEqual([]);
    core.services.chat.noteMove('computer', up + 1);
    expect(words(thread.id)).toEqual(['Labib moved to the cloud', 'Labib is back on your computer']);
    expect(await ask(thread.id, 'welcome back')).not.toContain(BRIEF);
  });

  it('the other copy’s line for the same move is this one', async () => {
    const { thread } = chat('Both');
    await ask(thread.id, 'hello');
    const at = Date.now() + 1;
    core.services.chat.noteMove('cloud', at);
    const mine = lines(thread.id)[0]!;
    core.services.threads.flush(thread.id);
    core.services.sync!.receive([{ h: other.tick(), c: 'messages', k: thread.id, f: mine.id, v: mine }]);
    core.services.chat.noteMove('cloud', at);
    expect(lines(thread.id)).toHaveLength(1);
  });

  it('is in Arabic in an Arabic chat', async () => {
    const { thread } = chat('Arabic');
    await ask(thread.id, 'مرحبا');
    core.services.chat.noteMove('cloud', Date.now() + 10);
    expect(words(thread.id).at(-1)).toBe('انتقل لبيب إلى السحابة');
    core.services.chat.noteMove('computer', Date.now() + 20);
    expect(words(thread.id).at(-1)).toBe('عاد لبيب إلى جهازك');
  });
});

describe('while Labib works elsewhere', () => {
  it('takes nothing: a send is refused with one plain line and nothing is kept or queued', async () => {
    const { thread } = chat('Away');
    await ask(thread.id, 'hello');
    const before = core.services.threads.messages(thread.id).length;
    const prompts = runtime.prompts.length;
    const was = core.services.home;
    const home = (where: 'cloud' | 'computer', latched: object | null = null) => ({ away: true, latched, status: () => ({ home: { where, here: false } }), refusal: () => new RpcError('home_elsewhere', 'the home’s own line') }) as unknown as Home;
    core.services.home = home('cloud');
    try {
      expect(() => core.services.chat.send({ threadId: thread.id, text: 'are you there?', attachments: [], images: [] }, 'desktop'))
        .toThrow(expect.objectContaining({ code: 'home_elsewhere', message: 'Labib works in the cloud now. Open it there to go on.' }));
      expect(() => core.services.chat.ownTurn(thread.id, 'a step')).toThrow(expect.objectContaining({ code: 'home_elsewhere' }));
      core.services.chat.greet(chat('Silent').bot.id);
      await new Promise((r) => setTimeout(r, 100));
      expect(core.services.threads.messages(thread.id)).toHaveLength(before);
      expect(core.services.chat.hasWork(thread.id)).toBe(false);
      expect(runtime.prompts.length).toBe(prompts);
      // on another computer, or in the middle of a move, the cloud's line would be wrong: the home says why
      for (const h of [home('computer'), home('cloud', {})]) {
        core.services.home = h;
        expect(() => core.services.chat.send({ threadId: thread.id, text: 'hello?', attachments: [], images: [] }, 'desktop')).toThrow('the home’s own line');
      }
    } finally { core.services.home = was; }
  });
});
