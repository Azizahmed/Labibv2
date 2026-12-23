/**
 * Desktop idle ACP session reaping and global live-session cap:
 * - idle sessions close after `sessionIdleMs` and transparently resume on the next turn
 * - activity resets the idle timer; busy sessions are never reaped
 * - an open voice call defers idle reaping until the call ends
 * - desktop evicts the least-recently-active idle session across bots once `DESKTOP_MAX_LIVE_SESSIONS` are live,
 *   while allowing more than the cap of simultaneously busy turns without throwing
 * - `shutdown()` clears all idle timers cleanly
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Bot } from '@appubot/protocol';
import { createCore, type Core } from '../app';
import { FakeRuntime } from '../testing/fakeRuntime';
import { silentLogger } from '../util';
import { DESKTOP_MAX_LIVE_SESSIONS, SESSION_IDLE_MS } from './chat';

const until = async (test: () => boolean, ms = 4000) => {
  const end = Date.now() + ms;
  while (!test()) {
    if (Date.now() > end) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 10));
  }
};

/** LABIB: long enough that a slow machine isn't late for it, where a session must still be there before it has passed */
const IDLE_MS = 1500;
/** LABIB: the same where the session is looked at in between: a machine may stand still for a second there */
const STILL_MS = 3000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface Env {
  core: Core;
  runtime: FakeRuntime;
  root: string;
  ada: Bot;
  ben: Bot;
  cleo: Bot;
  setVoiceCallOpen: (open: boolean) => void;
}

const envs: Env[] = [];

async function makeEnv(): Promise<Env> {
  const root = mkdtempSync(join(tmpdir(), 'appubot-chat-idle-'));
  let runtime!: FakeRuntime;
  let voiceOpen = false;
  const core = createCore({
    paths: {
      dataDir: join(root, 'data'),
      botsRoot: join(root, 'bots'),
      filesDir: join(root, 'data', 'files'),
      logsDir: join(root, 'logs'),
      bridgePath: '/nonexistent/bridge.mjs',
    },
    runtime: (hooks) => (runtime = new FakeRuntime(hooks)),
    openExternal: () => undefined,
    openTerminal: () => undefined,
    nativeNotify: () => undefined,
    voiceCallOpen: () => voiceOpen,
    version: '0.0.0-test',
    hostName: 'Labib Desktop',
    log: silentLogger,
    validate: true,
    port: 0,
    quiet: true,
    computerBackends: () => [],
    helperTransport: () => null,
  });
  await core.start();
  const ada = core.services.bots.list()[0]!;
  const ben = core.services.bots.create({ name: 'Ben', job: 'Second bot', providerId: 'claude-code', computerUse: false });
  const cleo = core.services.bots.create({ name: 'Cleo', job: 'Third bot', providerId: 'claude-code', computerUse: false });
  runtime.reply = (text) => (text.includes('slow') ? undefined : 'ok');
  const env: Env = { core, runtime, root, ada, ben, cleo, setVoiceCallOpen: (open) => { voiceOpen = open; } };
  envs.push(env);
  return env;
}

async function sendAndWait(core: Core, botId: string, text: string): Promise<{ threadId: string; agentMessageId: string }> {
  const r = core.services.chat.send({ botId, text, attachments: [], images: [] });
  const threadId = r.userMessage.threadId;
  await until(() => core.services.threads.messages(threadId).some((m) => m.id === r.agentMessageId && m.status === 'complete'));
  return { threadId, agentMessageId: r.agentMessageId };
}

afterEach(async () => {
  while (envs.length) {
    const env = envs.pop()!;
    await env.core.stop();
    rmSync(env.root, { recursive: true, force: true });
  }
});

describe('idle session reaping', () => {
  it('exports default constants', () => {
    expect(SESSION_IDLE_MS).toBe(5 * 60_000);
    expect(DESKTOP_MAX_LIVE_SESSIONS).toBe(2);
  });

  it('closes an idle session after sessionIdleMs and resumes it transparently on the next message', async () => {
    const { core, runtime, ada } = await makeEnv();
    core.services.chat.sessionIdleMs = IDLE_MS; // LABIB

    const first = await sendAndWait(core, ada.id, 'hello');
    const sid = core.services.threads.require(first.threadId).acpSessionId!;
    expect(sid).toBeTruthy();
    expect(runtime.sessions.has(sid)).toBe(true);
    expect(core.services.chat.liveSessionCount()).toBe(1);

    // Wait for idle reaper to close the session
    await until(() => !runtime.sessions.has(sid), IDLE_MS + 4000);
    expect(core.services.chat.liveSessionCount()).toBe(0);

    // Next message transparently resumes via thread.acpSessionId
    const createdBefore = runtime.created.length;
    await sendAndWait(core, ada.id, 'are you still there?');
    expect(runtime.created.length).toBe(createdBefore + 1);
    expect(runtime.created.at(-1)?.resumeSessionId).toBe(sid);
    expect(runtime.sessions.has(sid)).toBe(true);
    expect(core.services.chat.liveSessionCount()).toBe(1);
  });

  it('reaps a warmed session after sessionIdleMs even if no turn ran', async () => {
    const { core, runtime, ada } = await makeEnv();
    core.services.chat.sessionIdleMs = IDLE_MS; // LABIB

    core.services.chat.warm(ada.id, undefined, { session: true });
    await until(() => runtime.sessions.size === 1 && !!core.services.threads.chatFor(ada.id).acpSessionId, 2000);
    const thread = core.services.threads.chatFor(ada.id);
    const sid = thread.acpSessionId!;
    expect(runtime.sessions.has(sid)).toBe(true);
    expect(core.services.chat.liveSessionCount()).toBe(1);

    await until(() => !runtime.sessions.has(sid), IDLE_MS + 4000);
    expect(core.services.chat.liveSessionCount()).toBe(0);
  });

  it('resets the idle timer on activity and never reaps a busy session', async () => {
    const { core, runtime, ada } = await makeEnv();
    core.services.chat.sessionIdleMs = STILL_MS; // LABIB: and the waits below, in proportion

    // First turn completes; idle timer armed for STILL_MS
    const first = await sendAndWait(core, ada.id, 'ping 1');
    const sid = core.services.threads.require(first.threadId).acpSessionId!;
    expect(runtime.sessions.has(sid)).toBe(true);

    // Send another message before STILL_MS elapses — resets the timer
    await sleep(STILL_MS * 0.55);
    expect(runtime.sessions.has(sid)).toBe(true);
    await sendAndWait(core, ada.id, 'ping 2');

    // 0.6 of STILL_MS after ping 2 (>1.15 since ping 1), session must still be live because ping 2 reset the timer
    await sleep(STILL_MS * 0.6);
    expect(runtime.sessions.has(sid)).toBe(true);

    // Start a slow (busy) turn and hold it longer than 2x sessionIdleMs
    const slow = core.services.chat.send({ botId: ada.id, text: 'slow task', attachments: [], images: [] });
    await until(() => core.services.chat.isBusy(slow.userMessage.threadId));
    await sleep(STILL_MS * 2.2);
    expect(runtime.sessions.has(sid)).toBe(true);
    expect(core.services.chat.isBusy(slow.userMessage.threadId)).toBe(true);

    // Finish the slow turn — now it should be reaped after sessionIdleMs
    runtime.finishSlow(sid);
    await until(() => !core.services.chat.isBusy(slow.userMessage.threadId));
    await until(() => !runtime.sessions.has(sid), STILL_MS + 4000);
    expect(core.services.chat.liveSessionCount()).toBe(0);
  }, 40_000);

  it('defers reaping while a voice call is open and reaps once the call ends', async () => {
    const { core, runtime, ada, setVoiceCallOpen } = await makeEnv();
    core.services.chat.sessionIdleMs = 100;
    setVoiceCallOpen(true);

    const first = await sendAndWait(core, ada.id, 'voice hello');
    const sid = core.services.threads.require(first.threadId).acpSessionId!;
    expect(runtime.sessions.has(sid)).toBe(true);

    // Wait well past multiple idle intervals while voice call is open
    await sleep(320);
    expect(runtime.sessions.has(sid)).toBe(true);
    expect(core.services.chat.liveSessionCount()).toBe(1);

    // End voice call — reaper should now close the session on the next interval
    setVoiceCallOpen(false);
    await until(() => !runtime.sessions.has(sid), IDLE_MS + 4000);
    expect(core.services.chat.liveSessionCount()).toBe(0);
  });

  it('clears all idle timers cleanly on shutdown()', async () => {
    const { core, runtime, ada } = await makeEnv();
    core.services.chat.sessionIdleMs = IDLE_MS; // LABIB

    const first = await sendAndWait(core, ada.id, 'before shutdown');
    const sid = core.services.threads.require(first.threadId).acpSessionId!;
    expect(runtime.sessions.has(sid)).toBe(true);

    const closeSpy = vi.spyOn(runtime, 'closeSession');
    await core.services.chat.shutdown();

    // Verify no idle timer remains on any run and no delayed idle reap fires after shutdown
    const runs = (core.services.chat as unknown as { runs: Map<string, { idleTimer?: unknown }> }).runs;
    for (const run of runs.values()) expect(run.idleTimer).toBeUndefined();

    await sleep(IDLE_MS * 1.5);
    expect(closeSpy).not.toHaveBeenCalled();
  });
});

describe('desktop global idle-session cap', () => {
  it('evicts the least-recently-active idle session across bots when exceeding DESKTOP_MAX_LIVE_SESSIONS', async () => {
    const { core, runtime, ada, ben, cleo } = await makeEnv();
    // Keep idle timer long so only the desktop cap triggers eviction
    core.services.chat.sessionIdleMs = 60_000;

    const tAda = await sendAndWait(core, ada.id, 'hi ada');
    const sidAda = core.services.threads.require(tAda.threadId).acpSessionId!;
    await sleep(15);

    const tBen = await sendAndWait(core, ben.id, 'hi ben');
    const sidBen = core.services.threads.require(tBen.threadId).acpSessionId!;
    await sleep(15);

    expect(core.services.chat.liveSessionCount()).toBe(DESKTOP_MAX_LIVE_SESSIONS);
    expect(runtime.sessions.has(sidAda)).toBe(true);
    expect(runtime.sessions.has(sidBen)).toBe(true);

    // Sending to Cleo exceeds DESKTOP_MAX_LIVE_SESSIONS (2): Ada (oldest idle) is evicted; Ben and Cleo stay live
    const tCleo = await sendAndWait(core, cleo.id, 'hi cleo');
    const sidCleo = core.services.threads.require(tCleo.threadId).acpSessionId!;

    expect(runtime.sessions.has(sidAda)).toBe(false);
    expect(runtime.sessions.has(sidBen)).toBe(true);
    expect(runtime.sessions.has(sidCleo)).toBe(true);
    expect(core.services.chat.liveSessionCount()).toBe(DESKTOP_MAX_LIVE_SESSIONS);
  });

  it('allows more than DESKTOP_MAX_LIVE_SESSIONS simultaneous busy turns without throwing', async () => {
    const { core, runtime, ada, ben, cleo } = await makeEnv();
    core.services.chat.sessionIdleMs = 60_000;

    const rAda = core.services.chat.send({ botId: ada.id, text: 'slow ada', attachments: [], images: [] });
    const rBen = core.services.chat.send({ botId: ben.id, text: 'slow ben', attachments: [], images: [] });
    await until(() => runtime.sessions.size === 2 && runtime.prompts.length >= 2);
    expect(core.services.chat.busyThreads()).toBe(2);

    // Third bot starts while both existing sessions are actively busy: desktop must NOT throw busy error
    const rCleo = core.services.chat.send({ botId: cleo.id, text: 'slow cleo', attachments: [], images: [] });
    await until(() => runtime.sessions.size === 3 && runtime.prompts.length >= 3);

    expect(core.services.chat.busyThreads()).toBe(3);
    expect(core.services.chat.liveSessionCount()).toBe(3);
    expect(runtime.sessions.size).toBe(3);

    // None of the three errored
    for (const r of [rAda, rBen, rCleo]) {
      const msg = core.services.threads.messages(r.userMessage.threadId).find((m) => m.id === r.agentMessageId);
      expect(msg?.status).toBe('streaming');
      expect(msg?.error).toBeUndefined();
    }

    await core.services.chat.cancelAll();
    await until(() => core.services.chat.busyThreads() === 0);
  });
});
