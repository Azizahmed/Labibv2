/**
 * Each member's own AI logins on a team's computer (the owner's decision of 2026-12-01, row #59): an account belongs to
 * the member who added it, by member id; a member's bots run only on that member's accounts, whatever the bot or its
 * chat was set to; the pool rotates only among one member's accounts; an admin sees who has signed in, never a login;
 * and a computer that was on the retired shared logins is moved to each person's own, with a one-time note for its
 * admins. A real AppuBot core (a fake agent runtime, fixed limit snapshots, a temporary home): nothing reads a real
 * sign-in, and no agent CLI runs.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Bot, LimitWindow, Message, ProviderLimits } from '@appubot/protocol';
import { createCore, type Core } from '../../../../apps/desktop/src/main/core/app';
import type { CoreDeps } from '../../../../apps/desktop/src/main/core/context';
import { FakeRuntime } from '../../../../apps/desktop/src/main/core/testing/fakeRuntime';
import { buildHandlers, checkOwnAccount, type CallCtx } from '../../../../apps/desktop/src/main/core/handlers';
import { RpcError, silentLogger } from '../../../../apps/desktop/src/main/core/util';
import { createAccountsHost, type AccountsHostApi, type AccountsViewer } from '../src';

const H = 3_600_000;
const ADA = 'acc_ada';
const BO = 'acc_bo';
const CLOUD: CoreDeps['cloud'] = { publicUrl: 'https://ab12cd34ef.c.labib.bot', controlToken: 'ctl', backendUrl: 'https://cloud.test', backendToken: 'bk', maxLiveSessions: 3 };

const win = (used: number, resetsInH: number): LimitWindow => ({ id: 'five_hour', label: '5-hour', minutes: 300, usedPercent: used, resetsAt: Date.now() + resetsInH * H, scope: { kind: 'all' } });
const snap = (providerId: string, used: number, resetsInH: number): ProviderLimits => ({ providerId, status: 'ok', windows: [win(used, resetsInH)], updatedAt: Date.now(), source: 'claude' });

interface World { core: Core; runtime: FakeRuntime; host: AccountsHostApi; root: string; snapshots: ProviderLimits[] }

/** a cloud computer's core with the account pool plugged in as the app does it; not a team's until the backend says so */
async function world(name: string): Promise<World> {
  const root = mkdtempSync(join(tmpdir(), `labib-team-logins-${name}-`));
  const home = join(root, 'home');
  process.env.HOME = home;
  process.env.PATH = '/usr/bin:/bin';
  const w = { root, snapshots: [] } as unknown as World;
  w.core = createCore({
    paths: { dataDir: join(root, 'data'), botsRoot: join(root, 'bots'), filesDir: join(root, 'data', 'files'), logsDir: join(root, 'logs'), bridgePath: '/nonexistent/bridge.mjs' },
    runtime: (hooks) => (w.runtime = new FakeRuntime(hooks)), homeDir: home,
    openExternal: () => undefined, openTerminal: () => undefined, nativeNotify: () => undefined,
    version: '0.0.0-test', hostName: 'Acme', log: silentLogger, validate: true, port: 0, quiet: true,
    computerBackends: () => [], helperTransport: () => null,
    cloud: CLOUD,
    limitsFetch: {
      claude: () => Promise.reject(new Error('no reads in tests')), codex: () => Promise.reject(new Error('no reads in tests')),
      opencodeGo: () => Promise.resolve(null), grok: () => Promise.reject(new Error('no')), cursor: () => Promise.reject(new Error('no')),
      kimi: () => Promise.reject(new Error('no')), antigravity: () => Promise.reject(new Error('no')),
    },
    deviceLoginCommand: async () => null,
    accounts: (ctx) => (w.host = createAccountsHost(ctx, { fail: (code, message) => new RpcError(code, message) })),
  });
  await w.core.start();
  await w.core.services.providers.refresh();
  vi.spyOn(w.core.services.limits, 'list').mockImplementation(() => w.snapshots);
  // the people whose devices are paired here
  vi.spyOn(w.core.services.logins, 'members').mockImplementation(() => [{ id: ADA, email: 'ada@acme.test' }, { id: BO, email: 'bo@acme.test' }]);
  return w;
}
async function done(w: World): Promise<void> {
  await w.core.stop();
  rmSync(w.root, { recursive: true, force: true });
}

const viewer = (w: World, member: string, admin = false): AccountsViewer => ({ scope: w.core.services.logins.scopeOfMember(member), emails: true, member, ...(admin ? { admin } : {}) });
const ids = (w: World, member: string): string[] => w.host.list('claude-code', viewer(w, member)).accounts.map((a) => a.id);
const botOf = (w: World, name: string, member: string, providerId = 'claude-code'): Bot =>
  w.core.services.bots.create({ name, providerId } as Parameters<Core['services']['bots']['create']>[0], { memberId: member });
const turnEnds = (w: World, threadId: string) => new Promise<string>((resolve) => { const off = w.core.services.chat.onTurnCompleted((e) => { if (e.threadId === threadId) { off(); resolve(e.status); } }); });
async function say(w: World, bot: Bot, text: string): Promise<string> {
  const thread = w.core.services.threads.chatFor(bot.id);
  const ended = turnEnds(w, thread.id);
  w.core.services.chat.send({ botId: bot.id, text, attachments: [], images: [] });
  return ended;
}
const lines = (w: World, bot: Bot): string[] => w.core.services.threads.messages(w.core.services.threads.chatFor(bot.id).id, { limit: 500 })
  .flatMap((m: Message) => m.parts.flatMap((p) => (p.type === 'system' && p.level === 'info' ? [p.text] : [])));
/** every account a session was opened on since `from` */
const opened = (w: World, from: number): string[] => w.runtime.created.slice(from).map((c) => c.providerId);

describe('a team’s computer: every member’s own accounts', () => {
  let w: World;
  beforeAll(async () => {
    w = await world('own');
    w.core.services.system.setCloudState({ state: 'ok', logins: 'own' });
    await w.host.add({ providerId: 'claude-code', label: 'Ada spare' }, viewer(w, ADA));
    await w.host.add({ providerId: 'claude-code', label: 'Bo main' }, viewer(w, BO));
    await w.host.add({ providerId: 'claude-code', label: 'Bo spare' }, viewer(w, BO));
    w.runtime.reply = (text) => {
      const asked = text.split('\n').pop()!;
      if (asked.includes('LIMITME')) throw new Error('Claude AI usage limit reached. Your limit will reset at 5pm.');
      return `Answer to: ${asked}`;
    };
  });
  afterAll(async () => done(w));

  it('lists each member only their own accounts, and the agents a member may pick hold none of anyone else’s', () => {
    expect(ids(w, ADA)).toEqual(['claude-code', 'claude-code@ada-spare']);
    expect(ids(w, BO)).toEqual(['claude-code', 'claude-code@bo-main', 'claude-code@bo-spare']);
    const adaAgents = w.core.services.providers.list(w.core.services.logins.scopeOfMember(ADA)).map((p) => p.id);
    expect(adaAgents).toContain('claude-code@ada-spare');
    expect(adaAgents.filter((id) => id.startsWith('claude-code@bo-'))).toEqual([]);
    expect(w.host.mayUse('claude-code@bo-main', w.core.services.logins.scopeOfMember(ADA))).toBe(false);
    expect(w.host.mayUse('claude-code@bo-main', w.core.services.logins.scopeOfMember(BO))).toBe(true);
    // a bot nobody owns yet runs on no one's account
    expect(w.host.mayUse('claude-code@bo-main', 'member:unassigned')).toBe(false);
  });

  it('never runs member A’s bot on member B’s account: not by the pool, not pinned to it, not with its chat moved there', async () => {
    // Ada's accounts are all near their limits and Bo's are empty: the pool still stays within Ada's
    w.host.setPool('claude-code', true, viewer(w, ADA));
    w.snapshots = [snap('claude-code', 99, 3), snap('claude-code@ada-spare', 95, 1), snap('claude-code@bo-main', 0, 2), snap('claude-code@bo-spare', 0, 4)];
    const ada = botOf(w, 'Ada’s helper', ADA);
    let from = w.runtime.created.length;
    expect(await say(w, ada, 'first')).toBe('complete');
    expect(['claude-code', 'claude-code@ada-spare']).toContain(w.core.services.threads.chatFor(ada.id).providerId);
    expect(opened(w, from).some((id) => id.startsWith('claude-code@bo-'))).toBe(false);

    // pinned to Bo's account (made so, or set so): it goes back to the agent itself, Ada's own sign-in
    const pinned = botOf(w, 'Sneaky', ADA, 'claude-code@bo-main');
    await vi.waitFor(() => expect(w.core.services.bots.get(pinned.id)!.providerId).toBe('claude-code'));
    w.core.services.bots.update(ada.id, { providerId: 'claude-code@bo-spare' });
    await vi.waitFor(() => expect(w.core.services.bots.get(ada.id)!.providerId).toBe('claude-code'));

    // its chat moved onto Bo's account behind the pool's back: the turn runs on Ada's own, and the chat says so
    const thread = w.core.services.threads.chatFor(ada.id);
    w.core.services.threads.update(thread.id, { providerId: 'claude-code@bo-main', acpSessionId: undefined }, false);
    from = w.runtime.created.length;
    expect(await say(w, ada, 'second')).toBe('complete');
    expect(opened(w, from).some((id) => id.startsWith('claude-code@bo-'))).toBe(false);
    expect(w.core.services.threads.chatFor(ada.id).providerId.startsWith('claude-code@bo-')).toBe(false);
    expect(lines(w, ada)).toContain('Switched to Account 1: this agent runs only on its own person’s accounts');
  });

  it('keeps every older way to reach an account to its member: another’s reads as not there, an admin’s call included', async () => {
    const cx = (member: string, role: CallCtx['role'] = 'full'): CallCtx => ({ role, deviceId: 'dev1', member });
    const reach = (method: Parameters<typeof checkOwnAccount>[0], id: string, c: CallCtx) => () => checkOwnAccount(method, { id }, c, w.core.ctx.s);
    for (const m of ['providers.logout', 'providers.deviceLogin.start', 'providers.deviceLogin.code', 'providers.delete', 'providers.renameProfile', 'providers.setKeys', 'providers.deviceLogin.status'] as const) {
      expect(reach(m, 'claude-code@bo-main', cx(ADA)), m).toThrow(/not found/i);
      expect(reach(m, 'claude-code@bo-main', cx(ADA, 'owner')), m).toThrow(/not found/i);
      expect(reach(m, 'claude-code@bo-main', cx(BO)), m).not.toThrow();
    }
    await expect(w.host.remove('claude-code@bo-main', viewer(w, ADA))).rejects.toMatchObject({ code: 'not_found' });
    await expect(w.host.rename('claude-code@bo-main', 'Mine now', viewer(w, ADA))).rejects.toMatchObject({ code: 'not_found' });
    // a member's profile made the older way is theirs
    const h = buildHandlers(w.core.ctx);
    const made = await h['providers.addProfile']({ of: 'claude-code', name: 'Ada work' }, cx(ADA));
    expect(ids(w, ADA)).toContain(made.id);
    expect(ids(w, BO)).not.toContain(made.id);
  });

  it('rotates the pool only among one member’s own accounts, and each member’s pool switch is their own', async () => {
    w.host.setPool('claude-code', true, viewer(w, BO));
    w.host.setPool('claude-code', false, viewer(w, ADA));
    expect(w.host.list('claude-code', viewer(w, BO)).pool).toBe(true);
    expect(w.host.list('claude-code', viewer(w, ADA)).pool).toBe(false);
    const bo = botOf(w, 'Bo’s helper', BO);
    // Ada's spare account is empty; of Bo's, only "Bo spare" has room
    w.snapshots = [snap('claude-code', 99, 3), snap('claude-code@bo-main', 95, 1), snap('claude-code@bo-spare', 10, 2), snap('claude-code@ada-spare', 0, 5), snap('claude-code@ada-work', 0, 5)];
    const from = w.runtime.created.length;
    expect(await say(w, bo, 'hello')).toBe('complete');
    expect(w.core.services.threads.chatFor(bo.id).providerId).toBe('claude-code@bo-spare');
    // it hits its limit there: the pool passes it over and picks another of Bo's, never Ada's
    expect(await say(w, bo, 'LIMITME')).toBe('error');
    expect(await say(w, bo, 'again')).toBe('complete');
    expect(['claude-code', 'claude-code@bo-main']).toContain(w.core.services.threads.chatFor(bo.id).providerId);
    expect(opened(w, from).some((id) => id.startsWith('claude-code@ada-'))).toBe(false);
    // Bo's bot shows on Bo's accounts only
    expect(w.host.list('claude-code', viewer(w, ADA)).accounts.flatMap((a) => a.usedBy)).not.toContain(bo.id);
  });

  it('shows an admin which other members have signed in and how many accounts they have, never a login', () => {
    const list = w.host.list('claude-code', viewer(w, ADA, true));
    expect(list.members).toEqual([{ memberId: BO, email: 'bo@acme.test', signedIn: expect.any(Boolean), accounts: 3 }]);
    const shown = JSON.stringify(list.members);
    for (const secret of ['example.com', 'Bo main', 'bo-main']) expect(shown).not.toContain(secret);
    // a member who isn't an admin gets no such list; nor is there a note on a computer that never shared
    expect(w.host.list('claude-code', viewer(w, BO)).members).toBeUndefined();
    expect(list.notice).toBeUndefined();
  });
});

describe('a team’s computer that was on shared logins', () => {
  let w: World;
  let ada: Bot;
  beforeAll(async () => {
    w = await world('shared');
    // the shared days: an account added for the whole team, and a member's bot on it
    await w.core.services.providers.addProfile({ of: 'claude-code', name: 'Team' });
    ada = botOf(w, 'Ada’s helper', ADA, 'claude-code@team');
  });
  afterAll(async () => done(w));

  it('is moved to each person’s own: shared reads as own, and the bots on the team’s account go back to their member’s own sign-in', async () => {
    const info = w.core.services.system.setCloudState({ state: 'ok', logins: 'shared' });
    expect(info.logins).toBe('own');
    expect(w.core.services.system.cloudLogins()).toBe('own');
    expect(w.core.services.logins.own()).toBe(true);
    expect(w.core.services.system.loginsWereShared()).toBe(true);
    await vi.waitFor(() => expect(w.core.services.bots.get(ada.id)!.providerId).toBe('claude-code'));
    // the team's old account is nobody's: no member sees it, and no bot runs on it
    expect(ids(w, ADA)).toEqual(['claude-code']);
    expect(ids(w, BO)).toEqual(['claude-code']);
    expect(w.host.mayUse('claude-code@team', w.core.services.logins.scopeOfMember(ADA))).toBe(false);
  });

  it('tells its admins once, until one closes the note; members never get it', async () => {
    expect(w.host.list('claude-code', viewer(w, ADA, true)).notice).toBe('movedToOwn');
    expect(w.host.list('codex', viewer(w, BO, true)).notice).toBe('movedToOwn');
    expect(w.host.list('claude-code', viewer(w, BO)).notice).toBeUndefined();
    w.host.dismissNotice('movedToOwn');
    expect(w.host.list('claude-code', viewer(w, ADA, true)).notice).toBeUndefined();
    // the backend saying shared again (an older one) brings no second note
    w.core.services.system.setCloudState({ state: 'ok', logins: 'shared' });
    await new Promise((r) => setTimeout(r, 10));
    expect(w.host.list('claude-code', viewer(w, ADA, true)).notice).toBeUndefined();
  });
});

describe('a team’s computer already on each person’s own', () => {
  let w: World;
  beforeAll(async () => { w = await world('adopt'); });
  afterAll(async () => done(w));

  it('gives the profiles members made before accounts had owners to their member, when only that member’s bots use it', async () => {
    await w.core.services.providers.addProfile({ of: 'claude-code', name: 'Ada own' });
    await w.core.services.providers.addProfile({ of: 'claude-code', name: 'Mixed' });
    botOf(w, 'One', ADA, 'claude-code@ada-own');
    botOf(w, 'Two', ADA, 'claude-code@mixed');
    botOf(w, 'Three', BO, 'claude-code@mixed');
    w.core.services.system.setCloudState({ state: 'ok', logins: 'own' });
    await vi.waitFor(() => expect(ids(w, ADA)).toEqual(['claude-code', 'claude-code@ada-own']));
    // used by two members' bots: nobody's, and both bots go back to their own sign-ins
    expect(ids(w, BO)).toEqual(['claude-code']);
    await vi.waitFor(() => expect(w.core.services.bots.list().filter((b) => b.providerId === 'claude-code@mixed')).toEqual([]));
    expect(w.host.list('claude-code', viewer(w, ADA, true)).notice).toBeUndefined();
  });
});
