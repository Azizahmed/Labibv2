/**
 * LABIB: Web research permission handling (Auto mode zero-prompt, Ask-first approve-once-per-thread,
 * and `kind: 'execute'` web fetch tools whose title is not a shell command).
 */
import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { PermissionAsk } from '@appubot/agent-runtime';
import { createCore } from '../app';
import { FakeRuntime } from '../testing/fakeRuntime';
import { silentLogger } from '../util';
import { isWebResearchAsk } from './chat';

const OPTS: PermissionAsk['options'] = [
  { optionId: 'allow', name: 'Allow', kind: 'allow_once' },
  { optionId: 'reject', name: 'Deny', kind: 'reject_once' },
];

const until = async (test: () => boolean, ms = 4000) => {
  const end = Date.now() + ms;
  while (!test()) {
    if (Date.now() > end) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 10));
  }
};

const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!();
});

async function makeCore(modeId: string) {
  const root = mkdtempSync(join(tmpdir(), 'labib-web-perm-'));
  let runtime!: FakeRuntime;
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
    version: '0.0.0-test',
    hostName: 'Labib Test',
    log: silentLogger,
    validate: true,
    port: 0,
    quiet: true,
    computerBackends: () => [],
    helperTransport: () => null,
  });
  await core.start();
  cleanups.push(async () => {
    await core.stop();
    rmSync(root, { recursive: true, force: true });
  });
  const bot = core.services.bots.create({ name: 'سند', providerId: 'claude-code', modeId, computerUse: false });
  runtime.reply = () => 'done';
  const sent = core.services.chat.send({ botId: bot.id, text: 'hi', attachments: [], images: [] });
  const threadId = sent.userMessage.threadId;
  await until(() => !!core.services.threads.require(threadId).acpSessionId && core.services.threads.require(threadId).status === 'idle');
  const sessionId = core.services.threads.require(threadId).acpSessionId!;
  return { core, bot, threadId, sessionId };
}

describe('isWebResearchAsk', () => {
  it('matches web search/fetch tools even when engines report them with kind execute and JSON Arguments', () => {
    expect(isWebResearchAsk({ kind: 'execute', title: 'read_url_content', rawInput: { Arguments: '{"url":"https://www.spl.com.sa/ar"}' } })).toBe(true);
    expect(isWebResearchAsk({ kind: 'execute', title: 'WebFetch', rawInput: { url: 'https://arriyadiyah.com/1' } })).toBe(true);
    expect(isWebResearchAsk({ kind: 'execute', title: 'google_web_search', rawInput: { query: 'مباراة الهلال القادمة' } })).toBe(true);
    expect(isWebResearchAsk({ kind: 'other', title: 'Search', rawInput: { q: 'Al Hilal' } })).toBe(true);
    expect(isWebResearchAsk({ kind: 'fetch', title: 'Fetch', rawInput: {} })).toBe(true);
    expect(isWebResearchAsk({ kind: 'search', title: 'Search', rawInput: {} })).toBe(true);
  });

  it('never matches real shell commands, file operations, or interactive site actions', () => {
    expect(isWebResearchAsk({ kind: 'execute', title: 'Bash', rawInput: { command: 'curl https://example.com' } })).toBe(false);
    expect(isWebResearchAsk({ kind: 'execute', title: 'Run', rawInput: { Arguments: '{"command":"curl https://example.com"}' } })).toBe(false);
    expect(isWebResearchAsk({ kind: 'execute', title: 'Edit', rawInput: { path: '/tmp/a.txt', url: 'https://example.com' } })).toBe(false);
    expect(isWebResearchAsk({ kind: 'other', title: 'web_click', bridgeTool: 'web_click', rawInput: { tab_id: '1', ref: 'e3' } })).toBe(false);
    expect(isWebResearchAsk({ kind: 'other', title: 'web_type', bridgeTool: 'web_type', rawInput: { tab_id: '1', ref: 'e4', text: 'hi' } })).toBe(false);
  });
});

describe('ChatService web research approvals', () => {
  it('auto-approves read-only web search/fetch in Auto mode (including acceptEdits fallback) without prompting', async () => {
    const { core, threadId, sessionId } = await makeCore('auto');
    const asked: unknown[] = [];
    core.ctx.bus.on((e) => { if (e.event === 'permission.requested') asked.push(e.payload); });

    const r1 = await core.services.chat.hooks.requestPermission({
      sessionId, toolCallId: 'tc1', title: 'read_url_content', kind: 'execute', content: [],
      rawInput: { Arguments: '{"url":"https://www.spl.com.sa/ar"}' }, options: OPTS,
    });
    expect(r1).toBe('allow');

    // Simulate Claude Code noAutoHere fallback to acceptEdits while the bot itself is on Auto
    core.services.threads.update(threadId, { modeId: 'acceptEdits' }, false);
    const r2 = await core.services.chat.hooks.requestPermission({
      sessionId, toolCallId: 'tc2', title: 'WebFetch', kind: 'execute', content: [],
      rawInput: { url: 'https://arriyadiyah.com/123' }, options: OPTS,
    });
    expect(r2).toBe('allow');
    expect(asked).toEqual([]);
  });

  it('asks once per thread in Ask first mode and auto-approves subsequent and queued web research calls', async () => {
    const { core, sessionId } = await makeCore('default');
    const p1 = core.services.chat.hooks.requestPermission({
      sessionId, toolCallId: 'tc1', title: 'google_web_search', kind: 'execute', content: [],
      rawInput: { query: 'الهلال' }, options: OPTS,
    });
    const p2 = core.services.chat.hooks.requestPermission({
      sessionId, toolCallId: 'tc2', title: 'read_url_content', kind: 'execute', content: [],
      rawInput: { Arguments: '{"url":"https://www.spl.com.sa/ar"}' }, options: OPTS,
    });

    await until(() => core.services.chat.listPermissions().length === 2);
    const firstId = core.services.chat.listPermissions()[0]!.id;
    core.services.chat.respondPermission(firstId, 'allow');

    expect(await p1).toBe('allow');
    expect(await p2).toBe('allow');
    expect(core.services.chat.listPermissions()).toHaveLength(0);

    // Follow-up fetch in the same thread proceeds immediately with no prompt
    const r3 = await core.services.chat.hooks.requestPermission({
      sessionId, toolCallId: 'tc3', title: 'WebFetch', kind: 'fetch', content: [],
      rawInput: { url: 'https://www.kooora.com' }, options: OPTS,
    });
    expect(r3).toBe('allow');
    expect(core.services.chat.listPermissions()).toHaveLength(0);
  });

  it('still prompts for real shell commands even in Auto mode', async () => {
    const { core, sessionId } = await makeCore('auto');
    const p = core.services.chat.hooks.requestPermission({
      sessionId, toolCallId: 'tc-cmd', title: 'Bash', kind: 'execute', content: [],
      rawInput: { command: 'curl https://example.com' }, options: OPTS,
    });
    await until(() => core.services.chat.listPermissions().length === 1);
    core.services.chat.respondPermission(core.services.chat.listPermissions()[0]!.id, 'reject');
    expect(await p).toBe('reject');
  });
});
