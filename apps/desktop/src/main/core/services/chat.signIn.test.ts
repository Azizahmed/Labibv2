/**
 * A turn that stops because its agent isn't signed in on this computer (a moved bot's first message on a new cloud
 * computer: "Claude Code: Authentication required") is told in plain words, with a structured `signIn` on the note
 * so every client can offer the sign-in in its own language. Other failures are left as the agent said them.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AgentAuthError } from '@appubot/agent-runtime';
import type { Bot } from '@appubot/protocol';
import { createCore, type Core } from '../app';
import { FakeRuntime } from '../testing/fakeRuntime';
import { silentLogger } from '../util';

let core: Core;
let runtime: FakeRuntime;
let root: string;
let bot: Bot;

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'appubot-signin-'));
  core = createCore({
    paths: { dataDir: join(root, 'data'), botsRoot: join(root, 'bots'), filesDir: join(root, 'data', 'files'), logsDir: join(root, 'logs'), bridgePath: '/nonexistent/bridge.mjs' },
    runtime: (hooks) => (runtime = new FakeRuntime(hooks)),
    openExternal: () => undefined, openTerminal: () => undefined, nativeNotify: () => undefined,
    version: '0.0.0-test', hostName: 'test-mac', log: silentLogger, validate: true, port: 0, quiet: true,
  });
  await core.start();
  bot = core.services.bots.create({ name: 'Office manager', providerId: 'claude-code' } as Parameters<typeof core.services.bots.create>[0]);
});

afterAll(async () => {
  await core.stop();
  rmSync(root, { recursive: true, force: true });
});

/** sends a message whose prompt fails with `err`, and answers the agent's message once the turn has ended */
async function failWith(err: Error, text: string) {
  const thread = core.services.threads.chatFor(bot.id);
  vi.spyOn(runtime, 'prompt').mockRejectedValueOnce(err);
  core.services.chat.send({ botId: bot.id, text, attachments: [], images: [] });
  await vi.waitFor(() => expect(core.services.threads.require(thread.id).status).toBe('error'));
  const agent = core.services.threads.messages(thread.id, { limit: 50 }).filter((m) => m.role === 'agent').at(-1)!;
  return agent;
}

describe('a turn that needs a sign-in', () => {
  it('says so in plain words and marks the note with the agent to sign in', async () => {
    const msg = await failWith(new AgentAuthError('claude-code', [], 'Claude Code (fake): Authentication required'), 'hello');
    expect(msg.status).toBe('error');
    expect(msg.error).toBe('Claude Code (fake) needs you to sign in on this computer to continue.');
    expect(msg.error).not.toContain('Authentication required');
    const note = msg.parts.find((p) => p.type === 'system');
    expect(note).toMatchObject({ type: 'system', level: 'error', text: msg.error, signIn: { providerId: 'claude-code' } });
  });

  it("marks an agent's own 'please log in' words the same way", async () => {
    const msg = await failWith(new Error('Invalid API key · Please run /login'), 'again');
    expect(msg.error).toBe('Claude Code (fake) needs you to sign in on this computer to continue.');
    expect(msg.parts.find((p) => p.type === 'system')).toMatchObject({ signIn: { providerId: 'claude-code' } });
  });

  it('leaves any other failure as the agent said it, with no sign-in on it', async () => {
    const msg = await failWith(new Error('Agent crashed (fake)'), 'third');
    expect(msg.error).toBe('Agent crashed (fake)');
    const note = msg.parts.find((p) => p.type === 'system');
    expect(note).toMatchObject({ text: 'Agent crashed (fake)' });
    expect(note).not.toHaveProperty('signIn');
  });
});
