// LABIB: a live call on the computer (item 83, services/voiceLive.ts): the line to Labib's server, who the voice is told
// it is (and nothing secret), what was said kept in the thread without a turn, `ask_agent` run as the bot's own chat
// turn with its answer sent back, talking over the voice, and why a call can't start.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { VoiceLiveSocket } from '@appubot/client';
import type { Message, Task } from '@appubot/protocol';
import { createCore, type Core } from '../app';
import type { CoreDeps, TasksHost } from '../context';
import { checkRole } from '../handlers';
import { FakeRuntime } from '../testing/fakeRuntime';
import { silentLogger } from '../util';
import { CloudFakeBackend } from './cloudFake';
import { ASK_AGENT, ASK_AGENT_TOOL, LIVE_LIMITS, liveInstruction, liveTaskHint, summarizeTasks, type LiveCaller, type VoiceLiveEvent } from './voiceLive';

const ALLOWANCE = { available: true, remainingSeconds: 900, free: { seconds: 900, usedSeconds: 0 }, bought: { seconds: 0, usedSeconds: 0 }, extraHour: { amount: 1000, currency: 'SAR', display: 'SAR 10', interval: 'once', taxInclusive: true } };

/** Labib's server at the other end of the line */
class ServerSocket implements VoiceLiveSocket {
  onopen: ((ev: unknown) => void) | null = null;
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onerror: ((ev: unknown) => void) | null = null;
  onclose: ((ev: { code?: number; reason?: string }) => void) | null = null;
  sent: any[] = [];
  closed = false;
  /** what it answers `start` with (unset: `ready`) */
  refuse: { code: string; message: string } | null = null;
  constructor(readonly url: string, readonly token: string) { queueMicrotask(() => this.onopen?.({})); }
  send(data: string): void {
    const f = JSON.parse(data);
    this.sent.push(f);
    if (f.type === 'start') queueMicrotask(() => this.say(this.refuse ? { type: 'error', ...this.refuse } : { type: 'ready', allowance: ALLOWANCE }));
    if (f.type === 'stop') queueMicrotask(() => { this.say({ type: 'ended', why: 'stopped', durationMs: 0, allowance: ALLOWANCE }); this.onclose?.({ code: 1000 }); });
  }
  close(): void { this.closed = true; }
  say(f: object): void { this.onmessage?.({ data: JSON.stringify(f) }); }
  of(type: string): any[] { return this.sent.filter((f) => f.type === type); }
}

let root: string;
let core: Core;
let fake: CloudFakeBackend;
let runtime: FakeRuntime;
let sockets: ServerSocket[];
let refuseNext: { code: string; message: string } | null;
const logged: string[] = [];
const ME: LiveCaller = { via: 'desktop', deviceId: 'desktop' };

async function boot(o: { signIn?: boolean; deps?: Partial<CoreDeps> } = {}) {
  const dataDir = join(root, 'data');
  fake = new CloudFakeBackend({ state: 'no-plan' });
  sockets = [];
  refuseNext = null;
  core = createCore({
    paths: { dataDir, botsRoot: join(root, 'bots'), filesDir: join(dataDir, 'files'), logsDir: join(root, 'logs'), bridgePath: '/nonexistent/bridge.mjs' },
    runtime: (hooks) => (runtime = new FakeRuntime(hooks)),
    openExternal: () => undefined, openTerminal: () => undefined, nativeNotify: () => undefined,
    version: '0.0.0-test', hostName: 'test', validate: true, port: 0, quiet: true,
    log: { ...silentLogger, info: (m: string) => { logged.push(m); }, warn: (m: string) => { logged.push(m); } },
    computerBackends: () => [], helperTransport: () => null,
    cloudBackendUrl: 'https://cloud.test/', cloudFetch: fake.fetch,
    secretBox: { encrypt: (s) => `sealed:${s}`, decrypt: (s) => s.replace(/^sealed:/, '') },
    voiceLiveConnect: (url, token) => { const s = new ServerSocket(url, token); s.refuse = refuseNext; sockets.push(s); return s; },
    ...o.deps,
  });
  await core.start();
  if (o.signIn !== false) {
    const { state } = await core.services.cloudAccount.startSignIn();
    await core.services.cloudAccount.finishSignIn({ code: 'the-code', state });
  }
  const bot = core.services.bots.list()[0]!;
  return { live: core.services.voice.live, bot };
}

/** a call under way, with every event its window got */
async function calling(o: Parameters<typeof boot>[0] = {}) {
  const { live, bot } = await boot(o);
  const events: VoiceLiveEvent[] = [];
  const r = await live.start({ botId: bot.id, language: 'ar' }, ME, (e) => { events.push(e); });
  const server = sockets.at(-1)!;
  const messages = (): Message[] => core.services.threads.messages(r.threadId, { limit: 50 });
  return { live, bot, events, server, messages, ...r };
}
const until = async (ok: () => boolean, ms = 10_000): Promise<void> => {
  const t0 = Date.now();
  while (!ok()) { if (Date.now() - t0 > ms) throw new Error('timed out'); await new Promise((r) => setTimeout(r, 5)); }
};
const said = (m: Message): string => m.parts.map((p) => (p.type === 'text' ? p.text : '')).join('');

beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'labib-voice-live-')); logged.length = 0; });
afterEach(async () => { await core?.stop(); fake?.close(); rmSync(root, { recursive: true, force: true }); });

describe('a live call: the line', () => {
  it('starts in the bot’s voice conversation as the account, with one tool, and needs no speech model', async () => {
    const c = await calling();
    expect(core.services.voice.status().models.every((m) => m.phase === 'missing')).toBe(true);
    expect(core.services.threads.get(c.threadId)).toMatchObject({ botId: c.bot.id, voice: true });
    expect(c.server.url).toBe('wss://cloud.test/v1/voice/live');
    // the account's session goes as a bearer, never in the address
    expect(c.server.token).toBeTruthy();
    expect(c.server.url).not.toContain(c.server.token);
    const start = c.server.of('start')[0];
    expect(start.tools).toEqual([expect.objectContaining({ name: ASK_AGENT, behavior: 'NON_BLOCKING' })]);
    expect(start.systemInstruction).toContain(c.bot.name);
    expect(c.allowance).toMatchObject({ signedIn: true, allowance: { remainingSeconds: 900 } });
    expect(logged.join('\n')).not.toContain(c.server.token);
  });

  it('sends the mic up and the voice down, and hangs up', async () => {
    const c = await calling();
    c.live.audio({ sessionId: c.sessionId, pcm: 'AAAA' }, ME);
    c.live.audio({ sessionId: c.sessionId, pcm: '', end: true }, ME);
    expect(c.server.sent.slice(1)).toEqual([{ type: 'audio', pcm: 'AAAA' }, { type: 'audioEnd' }]);
    c.server.say({ type: 'audio', pcm: 'BBBB', sampleRate: 24_000 });
    c.server.say({ type: 'audio', pcm: 'CCCC', sampleRate: 24_000 });
    expect(c.events).toEqual([
      { sessionId: c.sessionId, type: 'audio', seq: 0, audio: 'BBBB', sampleRate: 24_000 },
      { sessionId: c.sessionId, type: 'audio', seq: 1, audio: 'CCCC', sampleRate: 24_000 },
    ]);
    // another device can't feed or end it
    expect(() => c.live.audio({ sessionId: c.sessionId, pcm: 'AAAA' }, { via: 'mobile', deviceId: 'phone-1' })).toThrow(/over/);
    c.live.stop({ sessionId: c.sessionId }, { via: 'mobile', deviceId: 'phone-1' });
    expect(c.live.active()).toBe(1);
    c.live.stop({ sessionId: c.sessionId }, ME);
    expect(c.server.of('stop').length).toBe(1);
    expect(c.events.at(-1)).toMatchObject({ type: 'ended', why: 'stopped' });
    expect(c.live.active()).toBe(0);
    expect(() => c.live.audio({ sessionId: c.sessionId, pcm: 'AAAA' }, ME)).toThrow(/over/);
  });

  it('a second call from the same device hangs the first one up', async () => {
    const c = await calling();
    const again = await c.live.start({ botId: c.bot.id }, ME, () => undefined);
    expect(again.sessionId).not.toBe(c.sessionId);
    expect(c.events.at(-1)).toMatchObject({ type: 'ended', why: 'stopped' });
    expect(c.live.active()).toBe(1);
  });

  it('is open to a limited device and never to a bot', () => {
    for (const m of ['voice.live.start', 'voice.live.audio', 'voice.live.stop'] as const) {
      expect(() => checkRole(m, {}, { role: 'limited', deviceId: 'phone' })).not.toThrow();
      expect(() => checkRole(m, {}, { role: 'full', deviceId: 'phone' })).not.toThrow();
      expect(() => checkRole(m, {}, { role: 'agent', deviceId: 'agent' })).toThrow(/not allowed/);
    }
  });
});

describe('a live call: why it can’t start', () => {
  it('signed out: no line is opened', async () => {
    const { live, bot } = await boot({ signIn: false });
    await expect(live.start({ botId: bot.id }, ME, () => undefined)).rejects.toMatchObject({ code: 'voice_unavailable', data: { why: 'signed_out' } });
    expect(sockets.length).toBe(0);
  });

  it('the minutes are used up, or the voice is down: the server’s reason', async () => {
    const { live, bot } = await boot();
    refuseNext = { code: 'voice_allowance_ended', message: 'Used up.' };
    await expect(live.start({ botId: bot.id }, ME, () => undefined)).rejects.toMatchObject({ code: 'voice_unavailable', data: { why: 'allowance' } });
    refuseNext = { code: 'voice_unavailable', message: 'No voice.' };
    await expect(live.start({ botId: bot.id }, ME, () => undefined)).rejects.toMatchObject({ code: 'voice_unavailable', data: { why: 'failed' } });
    expect(live.active()).toBe(0);
  });

  it('the minutes end in the call: the window hears why, in the computer’s language', async () => {
    const c = await calling({ deps: { systemLanguage: () => 'ar-SA' } });
    c.server.say({ type: 'error', code: 'voice_allowance_ended', message: 'Used up.' });
    c.server.say({ type: 'ended', why: 'allowance', durationMs: 900_000, allowance: { ...ALLOWANCE, remainingSeconds: 0, free: { seconds: 900, usedSeconds: 900 } } });
    const end = c.events.at(-1)!;
    expect(end).toMatchObject({ type: 'ended', why: 'allowance' });
    expect((end as { message?: string }).message).toMatch(/[؀-ۿ]/);
    expect(c.live.active()).toBe(0);
  });

  it('the line drops: the call ends as unreachable', async () => {
    const c = await calling();
    c.server.onclose?.({ code: 1006 });
    expect(c.events.at(-1)).toMatchObject({ type: 'ended', why: 'unreachable' });
  });
});

describe('a live call: who the voice is told it is', () => {
  it('is the bot’s name, role, job, the person’s instructions, its memory and the last things said, each cut', () => {
    const now = Date.now();
    const msg = (role: 'user' | 'agent', text: string): Message => ({ id: `m${Math.random()}`, threadId: 't', role, parts: [{ type: 'text', text }], status: 'complete', via: 'desktop', createdAt: now, updatedAt: now });
    const text = liveInstruction({
      bot: { name: 'Ledger', job: 'Keeps the books.', role: 'Accountant', instructions: `Always answer in SAR. ${'x'.repeat(9000)}` },
      memory: `# Ledger's memory\n\n${'- filler line\n'.repeat(2000)}- The user is Sara, a founder in Riyadh.\n`,
      recent: [msg('user', 'What did we spend in March?'), msg('agent', `About 14,000 SAR. ${'y'.repeat(2000)}`)],
      language: 'ar',
    });
    expect(text).toContain('You are Ledger');
    expect(text).toContain('Accountant');
    expect(text).toContain('Keeps the books.');
    expect(text).toContain('Always answer in SAR.');
    expect(text).toContain('Sara, a founder in Riyadh');
    expect(text).toContain('User: What did we spend in March?');
    expect(text).toContain(ASK_AGENT);
    expect(text).toContain('start in Arabic');
    expect(text).toContain('Saudi white Arabic');
    expect(text).toContain('اللهجة السعودية البيضاء');
    expect(text).toMatch(/personal assistant/i);
    expect(text).toMatch(/brisk/i);
    expect(text).toMatch(/warm/i);
    expect(text).toMatch(/humor/i);
    expect(text).toContain('أبشر');
    expect(text.length).toBeLessThanOrEqual(LIVE_LIMITS.total);
    expect(liveTaskHint('check invoices')).toContain('اللهجة السعودية البيضاء');
    expect(liveTaskHint('check invoices')).toMatch(/personal assistant/i);
  });

  it('anything to show goes on the screen in a ready-made card, never only spoken (owner feedback, 2026-12-19 #3)', () => {
    const text = liveInstruction({ bot: { name: 'Ledger', job: '', role: '', instructions: '' }, memory: '', recent: [], language: 'en' });
    // the voice answers small talk alone; facts and data go to the agent, even ones it thinks it knows
    expect(text).toMatch(/Answer only small talk yourself/);
    expect(text).toMatch(/never answer it from memory by voice alone/);
    expect(text).not.toMatch(/Answer quick conversational questions yourself/);
    expect(ASK_AGENT_TOOL.description).toMatch(/ready-made cards/);
    // the agent fills a ready kind first; its own layout or a page only when none fits
    const hint = liveTaskHint('bitcoin price today');
    expect(hint).toMatch(/show_component with the ready kind that fits \(match, cards, table, chart, stats, tasks, timeline, invoice\)/);
    expect(hint).toMatch(/never only saying it aloud/);
    expect(hint).toMatch(/\(the ui kind\) or a page \(show_page\) only when no ready kind fits, with user_asked_for_page false unless the user asked for a page/);
  });

  it('includes open, in-progress and recently completed tasks without leaking notes, and stays bounded', async () => {
    const now = Date.now();
    const mkTask = (over: Partial<Task> & Pick<Task, 'id' | 'title' | 'status'>): Task => ({
      notes: 'SECRET-TASK-NOTE',
      priority: 'normal',
      assignee: { kind: 'person' },
      shared: false,
      blockedBy: [],
      source: { kind: 'person' },
      suggested: [],
      createdAt: now,
      updatedAt: now,
      ...over,
    });
    const items: Task[] = [
      mkTask({ id: 't1', title: 'Review Q4 budget', status: 'in_progress', due: '2026-12-12', time: '14:00' }),
      mkTask({ id: 't2', title: 'Call Riyadh supplier', status: 'todo', due: '2026-12-13' }),
      mkTask({ id: 't3', title: 'Send March invoice', status: 'done', doneAt: now - 1000 }),
    ];
    const tasksHost: TasksHost = {
      list: () => ({ items }),
      add: () => { throw new Error('unused'); },
      update: () => { throw new Error('unused'); },
      remove: () => { throw new Error('unused'); },
      syncGet: async () => ({ app: null, apps: [] }),
      syncSet: async () => ({ app: null, apps: [] }),
    };
    const { live, bot } = await boot({ deps: { tasks: () => tasksHost } });
    await live.start({ botId: bot.id, language: 'ar' }, ME, () => undefined);
    const instruction: string = sockets.at(-1)!.of('start')[0].systemInstruction;
    expect(instruction).toContain('Open / in progress:');
    expect(instruction).toContain('[in progress] Review Q4 budget (due 2026-12-12 14:00)');
    expect(instruction).toContain('[todo] Call Riyadh supplier (due 2026-12-13)');
    expect(instruction).toContain('Recently completed:');
    expect(instruction).toContain('[done] Send March invoice');
    expect(instruction).not.toContain('SECRET-TASK-NOTE');

    // bounded summary even with many tasks
    const many = Array.from({ length: 30 }, (_, i) => mkTask({
      id: `m${i}`, title: `Task number ${i} ${'z'.repeat(100)}`, status: i < 20 ? 'todo' : 'done', doneAt: i >= 20 ? now - i : undefined,
    }));
    expect(summarizeTasks(many).length).toBeLessThanOrEqual(LIVE_LIMITS.tasks);
  });

  it('starts cleanly when the tasks host is absent or throws', async () => {
    // absent (default boot has no tasks host)
    const c1 = await calling();
    expect(c1.server.of('start')[0].systemInstruction).not.toContain('Current tasks');
    c1.live.stop({ sessionId: c1.sessionId }, ME);
    await core.stop();

    // throws on list
    const brokenTasks: TasksHost = {
      list: () => { throw new Error('disk gone'); },
      add: () => { throw new Error('unused'); },
      update: () => { throw new Error('unused'); },
      remove: () => { throw new Error('unused'); },
      syncGet: async () => ({ app: null, apps: [] }),
      syncSet: async () => ({ app: null, apps: [] }),
    };
    const { live, bot } = await boot({ deps: { tasks: () => brokenTasks } });
    const started = await live.start({ botId: bot.id, language: 'ar' }, ME, () => undefined);
    expect(started.sessionId).toBeTruthy();
    expect(sockets.at(-1)!.of('start')[0].systemInstruction).not.toContain('Current tasks');
  });

  it('holds nothing from the Vault, a .env or any file but the memory', async () => {
    const { live, bot } = await boot();
    writeFileSync(join(bot.workspace, '.env'), 'OPENAI_API_KEY=sk-test-0000-env\n');
    writeFileSync(join(bot.workspace, 'notes.txt'), 'FILE-ONLY-WORDS');
    core.services.vault.save({ kind: 'login', name: 'Bank', username: 'sara', secrets: { password: 'vault-secret-0000' } });
    core.services.bots.setMemory(bot.id, `# ${bot.name}'s memory\n\n- Likes short answers.\n`);
    await live.start({ botId: bot.id }, ME, () => undefined);
    const sent = JSON.stringify(sockets.at(-1)!.sent);
    expect(sent).toContain('Likes short answers.');
    expect(sent).not.toContain('sk-test-0000-env');
    expect(sent).not.toContain('vault-secret-0000');
    expect(sent).not.toContain('FILE-ONLY-WORDS');
  });
});

describe('a live call: what was said stays in the thread', () => {
  it('writes each finished turn as two messages, and starts no turn of the agent’s', async () => {
    const c = await calling();
    c.server.say({ type: 'inputTranscript', text: 'كم الساعة ' });
    c.server.say({ type: 'inputTranscript', text: 'الآن؟' });
    c.server.say({ type: 'outputTranscript', text: 'الساعة ' });
    c.server.say({ type: 'outputTranscript', text: 'الثالثة.' });
    expect(c.messages()).toEqual([]);
    c.server.say({ type: 'turnComplete' });
    const m = c.messages();
    expect(m.map((x) => [x.role, said(x), x.status])).toEqual([['user', 'كم الساعة الآن؟', 'complete'], ['agent', 'الساعة الثالثة.', 'complete']]);
    // no agent ran: nothing was prompted, the thread is idle
    expect(runtime.prompts.length).toBe(0);
    expect(core.services.chat.isBusy(c.threadId)).toBe(false);
    // the window saw the words grow, then final
    expect(c.events.filter((e) => e.type === 'inputTranscript').map((e) => (e as any).text)).toEqual(['كم الساعة ', 'كم الساعة الآن؟', 'كم الساعة الآن؟']);
    expect(c.events.at(-1)).toMatchObject({ type: 'turnComplete' });
    // the voice thread never becomes the bot's chat
    expect(core.services.threads.chatFor(c.bot.id).id).not.toBe(c.threadId);
  });

  it('talking over the voice: the window is told at once, and what had been said is kept', async () => {
    const c = await calling();
    c.server.say({ type: 'inputTranscript', text: 'Tell me a story.' });
    c.server.say({ type: 'outputTranscript', text: 'Once upon a time' });
    c.server.say({ type: 'audio', pcm: 'BBBB', sampleRate: 24_000 });
    // the person's next words come before Google says it was interrupted
    c.server.say({ type: 'inputTranscript', text: 'Stop, ' });
    c.server.say({ type: 'interrupted' });
    expect(c.events.map((e) => e.type)).toEqual(['inputTranscript', 'outputTranscript', 'audio', 'inputTranscript', 'inputTranscript', 'outputTranscript', 'interrupted']);
    expect(c.messages().map((x) => [x.role, said(x)])).toEqual([['user', 'Tell me a story.'], ['agent', 'Once upon a time']]);
    c.server.say({ type: 'inputTranscript', text: 'something shorter.' });
    c.server.say({ type: 'outputTranscript', text: 'Sure.' });
    c.server.say({ type: 'turnComplete' });
    expect(c.messages().slice(2).map((x) => [x.role, said(x)])).toEqual([['user', 'Stop, something shorter.'], ['agent', 'Sure.']]);
  });

  it('keeps what was said when the call ends mid-sentence', async () => {
    const c = await calling();
    c.server.say({ type: 'inputTranscript', text: 'Hello' });
    c.live.stop({ sessionId: c.sessionId }, ME);
    expect(c.messages().map((x) => [x.role, said(x)])).toEqual([['user', 'Hello']]);
  });
});

describe('a live call: real work is the agent’s', () => {
  it('runs ask_agent as the bot’s own chat turn and sends its reply back for the voice to say', async () => {
    const c = await calling();
    runtime.reply = () => 'Three invoices, 4,200 SAR in all.';
    c.server.say({ type: 'inputTranscript', text: 'اعرض فواتير الأسبوع الماضي' });
    c.server.say({ type: 'toolCall', calls: [{ id: 'call-1', name: ASK_AGENT, args: { task: 'Show last week’s invoices as a table' } }] });
    // the voice's acknowledgment, said while the agent works
    c.server.say({ type: 'outputTranscript', text: 'حاضر، لحظة.' });
    c.server.say({ type: 'turnComplete' });
    expect(c.events.find((e) => e.type === 'toolStart')).toMatchObject({ id: 'call-1', task: 'Show last week’s invoices as a table' });
    await until(() => c.server.of('toolResponse').length === 1);
    expect(c.server.of('toolResponse')[0]).toEqual({ type: 'toolResponse', id: 'call-1', name: ASK_AGENT, response: { result: 'Three invoices, 4,200 SAR in all.' }, scheduling: 'WHEN_IDLE' });
    // the same door as a typed message: the agent was prompted in the call's thread, with the person's own words
    expect(runtime.prompts.length).toBe(1);
    const prompt = JSON.stringify(runtime.prompts[0]!.blocks);
    expect(prompt).toContain('اعرض فواتير الأسبوع الماضي');
    expect(prompt).toContain('Show last week’s invoices as a table');
    expect(prompt).toContain('live voice call');
    const done = c.events.find((e) => e.type === 'toolDone')!;
    expect(done).toMatchObject({ id: 'call-1', ok: true });
    // the voice now says the result
    c.server.say({ type: 'outputTranscript', text: 'ثلاث فواتير بمجموع 4200 ريال.' });
    c.server.say({ type: 'turnComplete' });
    // the thread holds the person's words and the agent's own reply once: not the acknowledgment, not the result said again
    expect(c.messages().map((x) => [x.role, said(x)])).toEqual([['user', 'اعرض فواتير الأسبوع الماضي'], ['agent', 'Three invoices, 4,200 SAR in all.']]);
    expect(c.messages()[1]!.id).toBe((done as { messageId?: string }).messageId);
    // and an ordinary turn after it is kept as ever
    c.server.say({ type: 'inputTranscript', text: 'شكرا' });
    c.server.say({ type: 'outputTranscript', text: 'العفو.' });
    c.server.say({ type: 'turnComplete' });
    expect(c.messages().slice(2).map((x) => said(x))).toEqual(['شكرا', 'العفو.']);
  });

  it('answers the voice with an error when the task is empty, the tool unknown, or the turn fails', async () => {
    const c = await calling();
    c.server.say({ type: 'toolCall', calls: [{ id: 'a', name: ASK_AGENT, args: {} }, { id: 'b', name: 'delete_everything', args: { path: '/' } }] });
    expect(c.server.of('toolResponse').map((r) => [r.id, Object.keys(r.response)])).toEqual([['a', ['error']], ['b', ['error']]]);
    expect(runtime.prompts.length).toBe(0);
    // a turn the agent ends cancelled
    runtime.reply = () => { throw new Error('the agent broke'); };
    c.server.say({ type: 'toolCall', calls: [{ id: 'c', name: ASK_AGENT, args: { task: 'do it' } }] });
    await until(() => c.server.of('toolResponse').length === 3);
    expect(c.server.of('toolResponse')[2].response.error).toBeTruthy();
    expect(c.events.filter((e) => e.type === 'toolDone').at(-1)).toMatchObject({ id: 'c', ok: false });
  });

  it('a task the voice takes back stops the agent’s turn, and nothing is sent for it', async () => {
    const c = await calling();
    let release!: (v: string) => void;
    runtime.reply = () => new Promise<string>((r) => { release = r; });
    c.server.say({ type: 'toolCall', calls: [{ id: 'call-1', name: ASK_AGENT, args: { task: 'a big errand' } }] });
    await until(() => core.services.chat.isBusy(c.threadId));
    await until(() => !!release);
    c.server.say({ type: 'toolCallCancellation', ids: ['call-1'] });
    release('late');
    await until(() => !core.services.chat.isBusy(c.threadId));
    expect(c.server.of('toolResponse')).toEqual([]);
    expect(c.events.filter((e) => e.type === 'toolDone')).toEqual([expect.objectContaining({ id: 'call-1', ok: false })]);
  });

  it('a call that ends leaves the agent’s turn running: its result is in the thread', async () => {
    const c = await calling();
    let release!: (v: string) => void;
    runtime.reply = () => new Promise<string>((r) => { release = r; });
    c.server.say({ type: 'toolCall', calls: [{ id: 'call-1', name: ASK_AGENT, args: { task: 'a big errand' } }] });
    await until(() => core.services.chat.isBusy(c.threadId));
    await until(() => !!release);
    c.live.stop({ sessionId: c.sessionId }, ME);
    release('Done after the call.');
    await until(() => !core.services.chat.isBusy(c.threadId));
    expect(c.messages().map((x) => said(x))).toEqual(['a big errand', 'Done after the call.']);
    expect(c.server.of('toolResponse')).toEqual([]);
  });
});
