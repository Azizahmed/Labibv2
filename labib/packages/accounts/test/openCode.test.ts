/**
 * OpenCode's accounts in a real AppuBot core (a fake agent runtime, a temporary home): the default one with nobody
 * signed in runs the free models and isn't an account of the person's; one account holds several plans; each other one
 * has a data folder of its own; there is no pool; a chat moved to another account starts a session that opens with the
 * conversation; and a team member with no default sign-in runs on their own signed-in account.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FREE_MODELS_ACCOUNT, type Bot, type ProviderAuth } from '@appubot/protocol';
import { createCore, type Core } from '../../../../apps/desktop/src/main/core/app';
import { FAKE_PROVIDERS, FakeRuntime } from '../../../../apps/desktop/src/main/core/testing/fakeRuntime';
import { RpcError, silentLogger } from '../../../../apps/desktop/src/main/core/util';
import { createAccountsHost, type AccountsHostApi } from '../src';

const owner = { scope: '', emails: true };
let core: Core;
let runtime: FakeRuntime;
let host: AccountsHostApi;
let root: string;
/** what each account's own check says (OpenCode's names its plans) */
const auths = new Map<string, Omit<ProviderAuth, 'checkedAt'>>();

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'labib-opencode-accounts-'));
  process.env.HOME = join(root, 'home');
  process.env.PATH = '/usr/bin:/bin';
  FAKE_PROVIDERS.push({ id: 'opencode', name: 'OpenCode', command: 'fake-opencode', args: ['acp'], env: {}, builtin: true, enabled: true });
  core = createCore({
    paths: { dataDir: join(root, 'data'), botsRoot: join(root, 'bots'), filesDir: join(root, 'data', 'files'), logsDir: join(root, 'logs'), bridgePath: '/nonexistent/bridge.mjs' },
    runtime: (hooks) => {
      runtime = new FakeRuntime(hooks);
      const detect = runtime.detectProviders.bind(runtime);
      runtime.detectProviders = async (ids) => (await detect(ids)).map((p) => {
        if (!p.id.startsWith('opencode')) return p;
        const auth = auths.get(p.id) ?? { state: 'logged_out' as const };
        return { ...p, authStatus: auth.state === 'logged_in' ? 'authenticated' as const : 'needs_auth' as const, auth: { ...auth, checkedAt: 1 } };
      });
      runtime.reply = (text) => `Answer to: ${text.split('\n').pop()!}`;
      return runtime;
    },
    homeDir: join(root, 'home'),
    openExternal: () => undefined, openTerminal: () => undefined, nativeNotify: () => undefined,
    version: '0.0.0-test', hostName: 'test', log: silentLogger, validate: true, port: 0, quiet: true,
    computerBackends: () => [], helperTransport: () => null,
    freeAgentInstall: async () => ({ ok: true, output: '' }),
    limitsFetch: {
      claude: () => Promise.reject(new Error('no')), codex: () => Promise.reject(new Error('no')), opencodeGo: () => Promise.resolve(null),
      grok: () => Promise.reject(new Error('no')), cursor: () => Promise.reject(new Error('no')), kimi: () => Promise.reject(new Error('no')), antigravity: () => Promise.reject(new Error('no')),
    },
    deviceLoginCommand: async () => null,
    accounts: (ctx) => (host = createAccountsHost(ctx, { fail: (code, message) => new RpcError(code, message) })),
  });
  await core.start();
  await core.services.providers.refresh();
});
afterAll(async () => { await core.stop(); rmSync(root, { recursive: true, force: true }); });

const accounts = () => host.list('opencode', owner).accounts;
const provider = (id: string) => core.services.providers.list().find((p) => p.id === id)!;
async function say(bot: Bot, text: string): Promise<string> {
  const thread = core.services.threads.chatFor(bot.id);
  const done = new Promise<string>((resolve) => { const off = core.services.chat.onTurnCompleted((e) => { if (e.threadId === thread.id) { off(); resolve(e.status); } }); });
  core.services.chat.send({ botId: bot.id, text, attachments: [], images: [] });
  return done;
}

describe('OpenCode’s accounts', () => {
  it('has a default one that is not signed in while it runs the free models', () => {
    expect(provider('opencode').auth).toMatchObject({ state: 'logged_in', account: FREE_MODELS_ACCOUNT });
    expect(accounts()).toMatchObject([{ id: 'opencode', isDefault: true, signedIn: false, autoLabel: true }]);
    expect(accounts()[0]!.email).toBeUndefined();
  });

  it('adds one with a data folder of its own, which is not signed in until it is', async () => {
    const { account } = await host.add({ providerId: 'opencode', label: 'Work' }, owner);
    expect(account).toMatchObject({ id: 'opencode@work', n: 2, label: 'Work', signedIn: false });
    const home = join(root, 'data', 'profiles', 'opencode', 'work');
    expect(existsSync(home)).toBe(true);
    // what every launch, check, sign-in and model list of it runs with
    expect(runtime.getProviders().find((p) => p.id === 'opencode@work')!.env).toMatchObject({ XDG_DATA_HOME: home, XDG_STATE_HOME: join(home, 'state') });
    expect(runtime.getProviders().find((p) => p.id === 'opencode')!.env).toEqual({});
    await core.services.providers.refresh(['opencode@work']);
    expect(provider('opencode@work')).toMatchObject({ authStatus: 'needs_auth', auth: { state: 'logged_out' } });
  });

  it('lists the plans of each, and an email only where it is one', async () => {
    auths.set('opencode', { state: 'logged_in', account: 's***@example.com', plan: 'OpenCode, GitHub Copilot', plans: ['OpenCode', 'GitHub Copilot'] });
    auths.set('opencode@work', { state: 'logged_in', account: 'OpenAI', plans: ['OpenAI'] });
    await core.services.providers.refresh(['opencode', 'opencode@work']);
    const [first, work] = accounts();
    expect(first).toMatchObject({ signedIn: true, label: 's***@example.com', email: 's***@example.com', plans: ['OpenCode', 'GitHub Copilot'] });
    expect(work).toMatchObject({ signedIn: true, label: 'Work', plans: ['OpenAI'] });
    expect(work!.email).toBeUndefined();
  });

  it('has no pool: its plans don’t say how much is left', () => {
    expect(host.list('opencode', owner).pool).toBe(false);
    expect(() => host.setPool('opencode', true, owner)).toThrow(/OpenCode/);
  });

  it('moves a chat with its agent: a fresh session on the other account that opens with the conversation', async () => {
    const bot = core.services.bots.create({ name: 'Ada', providerId: 'opencode' } as Parameters<typeof core.services.bots.create>[0]);
    expect(await say(bot, 'first question')).toBe('complete');
    expect(accounts()[0]!.usedBy).toContain(bot.id);
    core.services.bots.update(bot.id, { providerId: 'opencode@work' });
    const from = runtime.created.length;
    const at = runtime.prompts.length;
    expect(await say(bot, 'second question')).toBe('complete');
    expect(runtime.created.slice(from).map((c) => [c.providerId, c.resumeSessionId])).toEqual([['opencode@work', undefined]]);
    expect(runtime.prompts[at]!.blocks.map((b) => (b.type === 'text' ? b.text : '')).join('\n')).toContain('first question');
    expect(accounts()[1]!.usedBy).toContain(bot.id);
  });

  it('removes one: its agents go back to the default account', async () => {
    const bot = core.services.bots.create({ name: 'Bo', providerId: 'opencode@work' } as Parameters<typeof core.services.bots.create>[0]);
    await host.remove('opencode@work', owner);
    expect(core.services.bots.get(bot.id)!.providerId).toBe('opencode');
    await expect(host.remove('opencode', owner)).rejects.toMatchObject({ code: 'invalid_params' });
  });

  it('on a team’s computer runs a member on their own signed-in account when their default one has nobody signed in', async () => {
    vi.spyOn(core.services.logins, 'members').mockImplementation(() => [{ id: 'acc_ada', email: 'ada@acme.test' }]);
    core.ctx.deps.cloud = { publicUrl: '', controlToken: 'c', backendUrl: 'https://cloud.test', backendToken: 'b', maxLiveSessions: 3 };
    core.services.system.setCloudState({ state: 'ok', logins: 'own' });
    const ada = { scope: core.services.logins.scopeOfMember('acc_ada'), emails: true, member: 'acc_ada' };
    const { account } = await host.add({ providerId: 'opencode', label: 'Ada' }, ada);
    const bot = core.services.bots.create({ name: 'Helper', providerId: 'opencode' } as Parameters<typeof core.services.bots.create>[0], { memberId: 'acc_ada' });
    const thread = core.services.threads.chatFor(bot.id);
    const runsOn = () => host.beforeTurn(core.services.threads.chatFor(bot.id), core.services.bots.get(bot.id)!).providerId;
    // neither is signed in: the free models
    expect(thread.providerId).toBe('opencode');
    expect(runsOn()).toBe('opencode');
    core.services.providers.signedInTo(account.id, 'OpenCode', ada.scope);
    expect(host.list('opencode', ada).accounts.map((a) => [a.id, a.signedIn])).toEqual([['opencode', false], [account.id, true]]);
    expect(runsOn()).toBe(account.id);
  });
});
