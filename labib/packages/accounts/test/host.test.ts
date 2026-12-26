/**
 * The account pool in a real AppuBot core (its services, a fake agent runtime), plugged in the way the app does it
 * (`CoreDeps.accounts`), with fixed limit snapshots and fake profile folders in a temporary home: nothing here reads a
 * real sign-in. Existing profiles as accounts, the 20-account limit, add, remove and rename; the pool moving a chat to
 * another account (a fresh session that opens with the conversation, and the chat's line in English and Arabic); a
 * usage-limit error passing an account over; who may read, change and see emails; Claude Code's settings reaching its
 * sessions; and compacting before the cache expires.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Bot, LimitWindow, Message, ProviderLimits } from '@appubot/protocol';
import { createCore, type Core } from '../../../../apps/desktop/src/main/core/app';
import { FakeRuntime } from '../../../../apps/desktop/src/main/core/testing/fakeRuntime';
import { buildHandlers, checkRole, type CallCtx } from '../../../../apps/desktop/src/main/core/handlers';
import { RpcError, silentLogger } from '../../../../apps/desktop/src/main/core/util';
import { createAccountsHost, type AccountsHostApi } from '../src';

let core: Core;
let runtime: FakeRuntime;
let host: AccountsHostApi;
let root: string;
let home: string;
let lang = 'en-US';
/** the plan limits every account shows (fixed snapshots, set per test) */
let snapshots: ProviderLimits[] = [];
const H = 3_600_000;
const owner = { scope: '', emails: true };

const win = (used: number, resetsInH: number, minutes = 300): LimitWindow => ({
  id: minutes === 300 ? 'five_hour' : 'seven_day', label: minutes === 300 ? '5-hour' : 'Week', minutes, usedPercent: used,
  resetsAt: Date.now() + resetsInH * H, scope: { kind: 'all' },
});
const snap = (providerId: string, used: number, resetsInH: number): ProviderLimits => ({ providerId, status: 'ok', windows: [win(used, resetsInH)], updatedAt: Date.now(), source: 'claude' });

const turnEnds = (threadId: string) => new Promise<string>((resolve) => { const off = core.services.chat.onTurnCompleted((e) => { if (e.threadId === threadId) { off(); resolve(e.status); } }); });
async function say(bot: Bot, text: string): Promise<string> {
  const thread = core.services.threads.chatFor(bot.id);
  const done = turnEnds(thread.id);
  core.services.chat.send({ botId: bot.id, text, attachments: [], images: [] });
  return done;
}
const messages = (bot: Bot): Message[] => core.services.threads.messages(core.services.threads.chatFor(bot.id).id, { limit: 500 });
const systemLines = (bot: Bot): string[] => messages(bot).flatMap((m) => m.parts.flatMap((p) => (p.type === 'system' && p.level === 'info' ? [p.text] : [])));
const promptText = (i: number) => runtime.prompts[i]!.blocks.map((b) => (b.type === 'text' ? b.text : '')).join('\n');

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'labib-accounts-'));
  home = join(root, 'home');
  // whatever asks the OS for a home or a program finds a temporary one and no agent CLI
  process.env.HOME = home;
  process.env.PATH = '/usr/bin:/bin';
  // a second Claude Code account kept the usual way, a `~/.claude-work` folder with a config (a fake one)
  mkdirSync(join(home, '.claude-work'), { recursive: true });
  writeFileSync(join(home, '.claude-work', 'settings.json'), '{}');
  core = createCore({
    paths: { dataDir: join(root, 'data'), botsRoot: join(root, 'bots'), filesDir: join(root, 'data', 'files'), logsDir: join(root, 'logs'), bridgePath: '/nonexistent/bridge.mjs' },
    runtime: (hooks) => (runtime = new FakeRuntime(hooks)),
    homeDir: home,
    openExternal: () => undefined, openTerminal: () => undefined, nativeNotify: () => undefined,
    version: '0.0.0-test', hostName: 'test-mac', log: silentLogger, validate: true, port: 0, quiet: true,
    computerBackends: () => [], helperTransport: () => null,
    systemLanguage: () => lang,
    // no plan is ever read: every probe fails, and the snapshots below are what the pool sees
    limitsFetch: {
      claude: () => Promise.reject(new Error('no reads in tests')), codex: () => Promise.reject(new Error('no reads in tests')),
      opencodeGo: () => Promise.resolve(null), grok: () => Promise.reject(new Error('no')), cursor: () => Promise.reject(new Error('no')),
      kimi: () => Promise.reject(new Error('no')), antigravity: () => Promise.reject(new Error('no')),
    },
    // a sign-in prints a link and waits (a stand-in CLI) for an account whose name asks for one; none for the rest
    deviceLoginCommand: async (id) => (id.endsWith('signs-in') ? { command: process.execPath, args: ['-e', 'console.log("Open this link: https://auth.example.test/device"); setTimeout(() => {}, 30000)'], env: {} } : null),
    accounts: (ctx) => (host = createAccountsHost(ctx, { fail: (code, message) => new RpcError(code, message), compactAfterMs: 60, compactLatestMs: 10_000, compactMinTokens: 1000 })),
  });
  await core.start();
  await core.services.providers.refresh();
  vi.spyOn(core.services.limits, 'list').mockImplementation(() => snapshots);
});

afterAll(async () => {
  // stops any sign-in still running (`deviceLogin.stopAll`)
  await core.stop();
  rmSync(root, { recursive: true, force: true });
});

describe('accounts', () => {
  it('lists the default sign-in as account 1 and an existing profile as account 2, named as it was', async () => {
    const found = core.services.providers.profiles().found.find((f) => f.name === 'work')!;
    await core.services.providers.addProfile({ of: 'claude-code', name: found.name, home: found.home });
    const { accounts, pool, max } = host.list('claude-code', owner);
    expect(pool).toBe(false);
    expect(max).toBe(20);
    expect(accounts.map((a) => [a.id, a.n, a.isDefault, a.label, a.autoLabel])).toEqual([
      ['claude-code', 1, true, 'f***@example.com', false],
      ['claude-code@work', 2, false, 'work', false],
    ]);
    expect(accounts[0]).toMatchObject({ email: 'f***@example.com', signedIn: true });
  });

  it('adds an account in a folder of its own and starts its sign-in', async () => {
    const { account, login } = await host.add({ providerId: 'claude-code', label: 'Team signs-in' }, { ...owner, here: true });
    expect(account).toMatchObject({ id: 'claude-code@team-signs-in', label: 'Team signs-in', n: 3, autoLabel: false });
    expect(existsSync(join(root, 'data', 'profiles', 'claude-code', 'team-signs-in'))).toBe(true);
    expect(login).toMatchObject({ id: 'claude-code@team-signs-in' });
    await core.services.deviceLogin.cancel('claude-code@team-signs-in');
  });

  it('names an account added without a name "Account N", until its email is known', async () => {
    const { account, login } = await host.add({ providerId: 'claude-code' }, owner);
    expect(account).toMatchObject({ id: 'claude-code@account-4', label: 'Account 4', autoLabel: true });
    expect(login).toBeUndefined();
    runtime.logins.set('claude-code@account-4', 'logged_in');
    await core.services.providers.refresh(['claude-code@account-4']);
    expect(host.list('claude-code', owner).accounts[3]).toMatchObject({ label: 'f***@example.com', email: 'f***@example.com', autoLabel: false });
    // one who may not see emails sees the automatic name
    expect(host.list('claude-code', { scope: '', emails: false }).accounts[3]).toMatchObject({ label: 'Account 4', autoLabel: true });
    expect(host.list('claude-code', { scope: '', emails: false }).accounts[3]!.email).toBeUndefined();
  });

  it('renames an account, the default sign-in included', async () => {
    expect(await host.rename('claude-code@account-4', 'Spare', owner)).toMatchObject({ label: 'Spare', autoLabel: false });
    expect(await host.rename('claude-code', 'Main', owner)).toMatchObject({ label: 'Main', isDefault: true });
    expect(core.services.providers.list().find((p) => p.id === 'claude-code@account-4')!.profile!.name).toBe('Spare');
    await expect(host.rename('claude-code@nope', 'x', owner)).rejects.toMatchObject({ code: 'not_found' });
  });

  it('removes an account: its bots go back to the default sign-in, its folder stays; the default one can’t go', async () => {
    const pinned = core.services.bots.create({ name: 'Pinned', providerId: 'claude-code@account-4' } as Parameters<typeof core.services.bots.create>[0]);
    expect(host.list('claude-code', owner).accounts.find((a) => a.id === 'claude-code@account-4')!.usedBy).toContain(pinned.id);
    await host.remove('claude-code@account-4', owner);
    expect(core.services.bots.get(pinned.id)!.providerId).toBe('claude-code');
    expect(existsSync(join(root, 'data', 'profiles', 'claude-code', 'account-4'))).toBe(true);
    expect(host.list('claude-code', owner).accounts.map((a) => a.id)).toEqual(['claude-code', 'claude-code@work', 'claude-code@team-signs-in']);
    await expect(host.remove('claude-code', owner)).rejects.toMatchObject({ code: 'invalid_params' });
    core.services.bots.delete(pinned.id);
  });

  it('refuses a 21st account with `limit`', async () => {
    const n = host.list('codex', owner).accounts.length;
    for (let i = n; i < 20; i++) await host.add({ providerId: 'codex' }, owner);
    expect(host.list('codex', owner).accounts).toHaveLength(20);
    await expect(host.add({ providerId: 'codex' }, owner)).rejects.toMatchObject({ code: 'limit' });
    await expect(host.add({ providerId: 'opencode' }, owner)).rejects.toMatchObject({ code: 'invalid_params' });
  });
});

describe('the pool', () => {
  let bot: Bot;

  beforeAll(async () => {
    await host.rename('claude-code', 'Account 1', owner);
    // the new message is the prompt's last line (a fresh session's prompt opens with the conversation before it)
    runtime.reply = (text) => {
      const asked = text.split('\n').pop()!;
      if (asked.includes('LIMITME')) throw new Error('Claude AI usage limit reached. Your limit will reset at 5pm.');
      return `Answer to: ${asked}`;
    };
    bot = core.services.bots.create({ name: 'Ada', providerId: 'claude-code' } as Parameters<typeof core.services.bots.create>[0]);
  });

  it('is off by default: every turn stays on the default sign-in', async () => {
    snapshots = [snap('claude-code', 99, 1), snap('claude-code@work', 0, 2)];
    expect(await say(bot, 'first question')).toBe('complete');
    expect(core.services.threads.chatFor(bot.id).providerId).toBe('claude-code');
    expect(systemLines(bot)).toEqual([]);
  });

  it('keeps a chat on its account while it is below 90%', async () => {
    host.setPool('claude-code', true, owner);
    snapshots = [snap('claude-code', 50, 1), snap('claude-code@work', 0, 2), snap('claude-code@team-signs-in', 0, 3)];
    expect(await say(bot, 'second question')).toBe('complete');
    expect(core.services.threads.chatFor(bot.id).providerId).toBe('claude-code');
    expect(host.list('claude-code', owner).accounts[0]!.usedBy).toContain(bot.id);
  });

  it('moves a chat to the account that resets first, in a new session that opens with the conversation', async () => {
    snapshots = [snap('claude-code', 95, 1), snap('claude-code@work', 10, 4), snap('claude-code@team-signs-in', 30, 2)];
    const before = runtime.created.length;
    const at = runtime.prompts.length;
    expect(await say(bot, 'third question')).toBe('complete');
    const thread = core.services.threads.chatFor(bot.id);
    expect(thread.providerId).toBe('claude-code@team-signs-in');
    // a session of its own (another config folder): nothing to resume, so the turn opens with the conversation so far
    const started = runtime.created.slice(before);
    expect(started.map((c) => c.providerId)).toEqual(['claude-code@team-signs-in']);
    expect(started[0]!.resumeSessionId).toBeUndefined();
    const prompt = promptText(at);
    expect(prompt).toContain('<conversation-so-far>');
    expect(prompt).toContain('first question');
    expect(prompt).toContain('Answer to: second question');
    expect(prompt.trimEnd().endsWith('third question')).toBe(true);
    expect(systemLines(bot)).toEqual(['Switched to Team signs-in: Account 1 reached its 5-hour limit']);
    const accounts = host.list('claude-code', owner).accounts;
    expect(accounts.find((a) => a.id === 'claude-code@team-signs-in')!.usedBy).toContain(bot.id);
    expect(accounts[0]!.usedBy).not.toContain(bot.id);
  });

  it('passes an account over after a usage-limit error until its reset, and says so in Arabic on an Arabic computer', async () => {
    lang = 'ar-SA';
    snapshots = [snap('claude-code', 95, 1), snap('claude-code@work', 10, 4), snap('claude-code@team-signs-in', 30, 2)];
    expect(await say(bot, 'LIMITME please')).toBe('error');
    const skipped = host.list('claude-code', owner).accounts.find((a) => a.id === 'claude-code@team-signs-in')!;
    expect(skipped.skippedUntil).toBeGreaterThan(Date.now());
    expect(await say(bot, 'fourth question')).toBe('complete');
    expect(core.services.threads.chatFor(bot.id).providerId).toBe('claude-code@work');
    expect(systemLines(bot).at(-1)).toBe('انتقلت المحادثة إلى work لأن Team signs-in وصل إلى حد الاستخدام');
    lang = 'en-US';
  });

  it('leaves a bot pinned to an account alone', async () => {
    const pinned = core.services.bots.create({ name: 'Pinned', providerId: 'claude-code@work' } as Parameters<typeof core.services.bots.create>[0]);
    snapshots = [snap('claude-code', 0, 1), snap('claude-code@work', 99, 4)];
    expect(await say(pinned, 'hello')).toBe('complete');
    expect(core.services.threads.chatFor(pinned.id).providerId).toBe('claude-code@work');
    expect(systemLines(pinned)).toEqual([]);
  });

  it('brings the chat back to the default sign-in once the pool is off', async () => {
    host.setPool('claude-code', false, owner);
    expect(await say(bot, 'fifth question')).toBe('complete');
    expect(core.services.threads.chatFor(bot.id).providerId).toBe('claude-code');
  });
});

describe('a usage limit with more than one account', () => {
  const LIMIT = 'Claude AI usage limit reached. Your limit will reset at 5pm.';
  /** the accounts out of use now, and every account a message was sent to, in order */
  let out: string[] = [];
  let asked: string[] = [];
  let prev: typeof runtime.reply;
  const make = (name: string, patch: Partial<Bot> = {}): Bot => {
    const bot = core.services.bots.create({ name, providerId: 'claude-code' } as Parameters<typeof core.services.bots.create>[0]);
    return Object.keys(patch).length ? core.services.bots.update(bot.id, patch) : bot;
  };
  const on = (bot: Bot) => core.services.threads.chatFor(bot.id).providerId;

  beforeAll(() => {
    prev = runtime.reply;
    runtime.reply = (_text, sid) => {
      const id = runtime.sessions.get(sid)!.providerId;
      asked.push(id);
      if (asked.length > 20) throw new Error('asked without end');
      if (out.includes(id)) throw new Error(LIMIT);
      return 'Done.';
    };
  });
  beforeEach(() => {
    out = []; asked = [];
    snapshots = [];
    for (const p of core.services.providers.list('')) core.services.chat.backups.clear('', { providerId: p.id });
    host.setPool('claude-code', false, owner);
  });
  afterAll(() => {
    runtime.reply = prev;
    for (const p of core.services.providers.list('')) core.services.chat.backups.clear('', { providerId: p.id });
  });

  it('takes the pool’s next account before a backup model once the pool is on', async () => {
    host.setPool('claude-code', true, owner);
    out = ['claude-code'];
    const bot = make('Pooled', { backups: [{ providerId: 'codex' }] });
    // the message the limit cut off is answered by the backup
    expect(await say(bot, 'one')).toBe('complete');
    expect(asked).toEqual(['claude-code', 'codex']);
    // the next goes to the same agent's other account
    snapshots = [snap('claude-code', 100, 1), snap('claude-code@work', 0, 2), snap('claude-code@team-signs-in', 0, 3)];
    expect(await say(bot, 'two')).toBe('complete');
    expect(asked.at(-1)).toBe('claude-code@work');
  });

  it('asks the account once and says so while the pool is off: the other accounts are left alone', async () => {
    out = ['claude-code'];
    const bot = make('Off');
    expect(await say(bot, 'hello')).toBe('error');
    expect(asked).toEqual(['claude-code']);
    expect(on(bot)).toBe('claude-code');
  });

  it('answers on an account the person set as the backup, and stays there while the first is out', async () => {
    out = ['claude-code'];
    const bot = make('Backed up', { backups: [{ providerId: 'claude-code@work' }] });
    expect(await say(bot, 'one')).toBe('complete');
    expect(asked).toEqual(['claude-code', 'claude-code@work']);
    expect(await say(bot, 'two')).toBe('complete');
    expect(asked).toEqual(['claude-code', 'claude-code@work', 'claude-code@work']);
    expect(on(bot)).toBe('claude-code@work');
  });

  it('ends when every one of them is out', async () => {
    out = ['claude-code', 'claude-code@work', 'codex'];
    const bot = make('All out', { backups: [{ providerId: 'claude-code@work' }, { providerId: 'codex' }] });
    expect(await say(bot, 'hello')).toBe('error');
    expect(asked).toEqual(['claude-code', 'claude-code@work', 'codex']);
  });

  it('moves a chat whose account is used up instead of holding its message, once the pool is on', async () => {
    host.setPool('claude-code', true, owner);
    snapshots = [snap('claude-code', 100, 1), snap('claude-code@work', 0, 2), snap('claude-code@team-signs-in', 0, 3)];
    const bot = make('Used up');
    expect(await say(bot, 'hello')).toBe('complete');
    expect(asked).toEqual(['claude-code@work']);
    expect(core.services.threads.chatFor(bot.id).held).toBeUndefined();
  });
});

describe('who may do what', () => {
  const as = (role: CallCtx['role'], extra: Partial<CallCtx> = {}): CallCtx => ({ role, deviceId: role === 'owner' ? 'desktop' : 'dev1', ...extra });
  const reads = ['accounts.list', 'agents.tuning.get'] as const;
  const changes = ['accounts.add', 'accounts.remove', 'accounts.rename', 'accounts.pool', 'agents.tuning.set'] as const;

  it('lets the owner, a team’s admin and the owner’s phone read and change; a team’s member their own accounts but not Claude Code’s settings or the admins’ note; no limited device, no bot', () => {
    for (const m of [...reads, ...changes, 'accounts.dismissNotice'] as const) {
      expect(() => checkRole(m, {}, as('owner'))).not.toThrow();
      expect(() => checkRole(m, {}, as('owner', { deviceId: 'phone', member: 'admin1' }))).not.toThrow();
      expect(() => checkRole(m, {}, as('full'))).not.toThrow();
      expect(() => checkRole(m, {}, as('limited'))).toThrow(/not allowed/);
      expect(() => checkRole(m, {}, as('agent', { agent: { threadId: 't', botId: 'b' } }))).toThrow(/not allowed/);
    }
    for (const m of [...reads, 'accounts.add', 'accounts.remove', 'accounts.rename', 'accounts.pool'] as const) expect(() => checkRole(m, {}, as('full', { member: 'm1' }))).not.toThrow();
    for (const m of ['agents.tuning.set', 'accounts.dismissNotice'] as const) expect(() => checkRole(m, {}, as('full', { member: 'm1' }))).toThrow(/not allowed/);
  });

  it('shows the emails of the accounts each one sees, which off a team’s computer are the computer’s own', async () => {
    const h = buildHandlers(core.ctx);
    const emails = async (cx: CallCtx) => (await h['accounts.list']({ providerId: 'claude-code' }, cx)).accounts.map((a) => a.email);
    expect(await emails(as('owner'))).toContain('f***@example.com');
    expect(await emails(as('full'))).toContain('f***@example.com');
    // no team here: no other members to list, no note
    const list = await h['accounts.list']({ providerId: 'claude-code' }, as('owner'));
    expect(list.members).toBeUndefined();
    expect(list.notice).toBeUndefined();
  });
});

describe('Claude Code’s cache and context settings', () => {
  it('round-trip each one and reach its new sessions as environment variables', async () => {
    expect(host.tuning('claude-code')).toEqual({});
    expect(host.setTuning('claude-code', { promptCacheTtl: '1h' })).toEqual({ promptCacheTtl: '1h' });
    expect(host.setTuning('claude-code', { autoCompact: false })).toEqual({ promptCacheTtl: '1h', autoCompact: false });
    expect(host.setTuning('claude-code', { autoCompactWindow: 300_000 })).toMatchObject({ autoCompactWindow: 300_000 });
    expect(host.setTuning('claude-code', { compactBeforeExpiry: true })).toMatchObject({ compactBeforeExpiry: true });
    expect(host.tuning('claude-code')).toEqual({ promptCacheTtl: '1h', autoCompact: false, autoCompactWindow: 300_000, compactBeforeExpiry: true });
    const bot = core.services.bots.create({ name: 'Tuned', providerId: 'claude-code' } as Parameters<typeof core.services.bots.create>[0]);
    expect(await say(bot, 'hi')).toBe('complete');
    expect(runtime.created.at(-1)!.env).toMatchObject({ CLAUDE_CODE_PROMPT_CACHE_TTL: '1h', DISABLE_AUTO_COMPACT: '1', CLAUDE_CODE_AUTO_COMPACT_WINDOW: '300000' });
    expect(host.setTuning('claude-code', { autoCompact: null, autoCompactWindow: null })).toEqual({ promptCacheTtl: '1h', compactBeforeExpiry: true });
    expect(host.sessionEnv('claude-code@work')).toEqual({ CLAUDE_CODE_PROMPT_CACHE_TTL: '1h' });
    expect(host.sessionEnv('codex')).toEqual({});
    expect(() => host.setTuning('codex', { promptCacheTtl: '1h' })).toThrow(/Only Claude Code/);
  });

  it('compacts an idle chat with a large context before its one-hour cache expires, in a turn nobody sees', async () => {
    const bot = core.services.bots.create({ name: 'Long', providerId: 'claude-code' } as Parameters<typeof core.services.bots.create>[0]);
    const prev = runtime.reply;
    runtime.reply = (text, sessionId) => { runtime.hooks.onTurnOp(sessionId, { op: 'usage', used: 250_000, size: 1_000_000 }); return 'long answer'; };
    const shown = () => messages(bot).length;
    expect(await say(bot, 'a big task')).toBe('complete');
    const count = shown();
    await vi.waitFor(() => expect(runtime.prompts.some((p) => p.blocks.some((b) => b.type === 'text' && b.text === '/compact'))).toBe(true), { timeout: 3000 });
    expect(shown()).toBe(count);
    runtime.reply = prev;
    host.setTuning('claude-code', { compactBeforeExpiry: null, promptCacheTtl: null });
  });
});
