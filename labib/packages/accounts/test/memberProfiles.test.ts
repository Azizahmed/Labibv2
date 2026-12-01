/**
 * A team member and the older profile methods (add a profile, rename or remove one, sign one in or out, set or clear
 * its key), contract 4B as changed by the owner's decision of 2026-12-01 (row #59): shared logins are retired, so on a
 * team's computer every profile is one member's own. `checkRole` lets a member reach these methods for a profile (never
 * an agent's default sign-in, AppuBot's own rule), and the core (`checkOwnAccount`, by member id) keeps each call to the
 * member's own profiles. A team's admin (who pairs as `owner`) and the owner's own phone (a `full` device with no
 * member) follow their roles. Checked on `checkRole` itself and through a real core's gateway, a member's phone paired
 * over the encrypted channel, with the backend saying `shared` (an older one) and `own`.
 * No agent CLI runs: a temporary home, no agent on PATH, a fake runtime.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { MethodName } from '@appubot/protocol';
import { createCore, type Core } from '../../../../apps/desktop/src/main/core/app';
import type { CoreDeps } from '../../../../apps/desktop/src/main/core/context';
import { checkRole, type CallCtx } from '../../../../apps/desktop/src/main/core/handlers';
import { FakeRuntime } from '../../../../apps/desktop/src/main/core/testing/fakeRuntime';
import { TestPhone } from '../../../../apps/desktop/src/main/core/testing/channelPhone';
import { RpcError, silentLogger } from '../../../../apps/desktop/src/main/core/util';
import { createAccountsHost } from '../src';

/** every older way to manage a profile, with params that name one of Claude Code's or Codex's accounts */
const POOL_CALLS: [MethodName, Record<string, unknown>][] = [
  ['providers.addProfile', { of: 'claude-code', name: 'Sneaky' }],
  ['providers.addProfile', { of: 'codex', name: 'Sneaky' }],
  ['providers.renameProfile', { id: 'claude-code@work', name: 'Mine now' }],
  ['providers.delete', { id: 'codex@work' }],
  ['providers.authenticate', { id: 'claude-code@work' }],
  ['providers.logout', { id: 'claude-code@work' }],
  ['providers.setKeys', { id: 'claude-code@work', values: { ANTHROPIC_API_KEY: 'sk-test-0000' } }],
  ['providers.clearKeys', { id: 'codex@work' }],
  ['providers.deviceLogin.start', { id: 'claude-code@work' }],
  ['providers.deviceLogin.code', { id: 'claude-code@work', code: 'abc' }],
  ['providers.deviceLogin.cancel', { id: 'codex@work' }],
  ['providers.deviceLogin.finish', { id: 'claude-code@work', url: 'http://localhost:1/cb?code=x' }],
];

const as = (role: CallCtx['role'], extra: Partial<CallCtx> = {}): CallCtx => ({ role, deviceId: role === 'owner' ? 'desktop' : 'dev1', ...extra });
const allowed = (m: MethodName, p: unknown, cx: CallCtx): boolean => { try { checkRole(m, p, cx); return true; } catch { return false; } };

describe('a team member and the older profile methods (checkRole)', () => {
  it('lets a member reach them for a profile: whose profile it is, the core checks next', () => {
    for (const [m, p] of POOL_CALLS) expect(allowed(m, p, as('full', { member: 'm1' })), `${m} ${JSON.stringify(p)}`).toBe(true);
  });

  it('leaves a team’s admin, the owner’s own phone and the computer’s window alone', () => {
    for (const [m, p] of POOL_CALLS) {
      expect(allowed(m, p, as('owner', { deviceId: 'phone', member: 'admin1' })), m).toBe(true);
      expect(allowed(m, p, as('owner'))).toBe(true);
      // the owner's phone: profiles and sign-ins as before (its keys stay with the computer, as AppuBot always had it)
      expect(allowed(m, p, as('full')), m).toBe(m !== 'providers.setKeys' && m !== 'providers.clearKeys');
    }
  });

  it('keeps AppuBot’s rule for the agents’ default sign-ins, and reading open to members', () => {
    const member = as('full', { member: 'm1' });
    expect(allowed('providers.deviceLogin.start', { id: 'antigravity-acp@mine' }, member)).toBe(true);
    expect(allowed('providers.addProfile', { of: 'antigravity-acp', name: 'Mine' }, member)).toBe(true);
    expect(allowed('providers.deviceLogin.start', { id: 'claude-code' }, member)).toBe(false);
    expect(allowed('providers.profiles', {}, member)).toBe(true);
    expect(allowed('providers.deviceLogin.status', { id: 'claude-code@work' }, member)).toBe(true);
  });
});

describe('a member’s phone on a team’s computer, through the gateway', () => {
  let core: Core;
  let root: string;
  let phone: TestPhone;
  let call: (method: string, params: unknown) => Promise<{ ok: boolean; error?: { code: string } }>;
  const CLOUD: CoreDeps['cloud'] = { publicUrl: 'https://ab12cd34ef.c.labib.bot', controlToken: 'ctl', backendUrl: 'https://cloud.test', backendToken: 'bk', maxLiveSessions: 3 };

  beforeAll(async () => {
    root = mkdtempSync(join(tmpdir(), 'labib-accounts-member-'));
    process.env.HOME = join(root, 'home');
    process.env.PATH = '/usr/bin:/bin';
    core = createCore({
      paths: { dataDir: join(root, 'data'), botsRoot: join(root, 'bots'), filesDir: join(root, 'data', 'files'), logsDir: join(root, 'logs'), bridgePath: '/nonexistent/bridge.mjs' },
      runtime: (hooks) => new FakeRuntime(hooks), homeDir: join(root, 'home'),
      openExternal: () => undefined, openTerminal: () => undefined, nativeNotify: () => undefined,
      version: '0.0.0-test', hostName: 'Acme', log: silentLogger, validate: true, port: 0, quiet: true,
      computerBackends: () => [], helperTransport: () => null,
      cloud: CLOUD,
      accounts: (ctx) => createAccountsHost(ctx, { fail: (code, message) => new RpcError(code, message) }),
    });
    await core.start();
    core.services.system.setCloudState({ state: 'ok', logins: 'shared' });
    const info = await core.services.devices.startPairing(120, { role: 'full', member: { id: 'acc_bo', email: 'bo@acme.test' } });
    phone = await TestPhone.direct(`ws://127.0.0.1:${core.gateway.port}/secure`, info.connectKey!);
    const paired = await phone.request('POST', '/api/pair', { code: info.code, device: { id: 'bo', name: 'Bo’s phone', platform: 'android' } });
    const { token, deviceId } = paired.json as { token: string; deviceId: string };
    expect(JSON.parse(await phone.openGateway(1, token, deviceId))).toMatchObject({ ok: true, role: 'full' });
    let n = 0;
    call = async (method, params) => {
      const id = `m-${++n}`;
      phone.sendText(1, JSON.stringify({ type: 'req', id, method, params }));
      return phone.nextRes(1, id) as Promise<{ ok: boolean; error?: { code: string } }>;
    };
  });
  afterAll(async () => {
    phone?.close();
    await core.stop();
    rmSync(root, { recursive: true, force: true });
  });

  it('reads a backend’s `shared` as each person’s own: a member’s new profile is theirs, and another’s reads as not there', async () => {
    expect(core.services.system.cloudLogins()).toBe('own');
    // the member's own profile really is made, and is theirs
    expect(await call('providers.addProfile', { of: 'claude-code', name: 'Sneaky' })).toMatchObject({ ok: true });
    const mine = core.services.providers.list().find((p) => p.profile?.of === 'claude-code' && p.profile.name === 'Sneaky')!;
    expect(core.services.accounts!.mayUse(mine.id, core.services.logins.scopeOfMember('acc_bo'))).toBe(true);
    expect(await call('providers.renameProfile', { id: mine.id, name: 'Mine' })).toMatchObject({ ok: true });
    // one the admin added (nobody's on a team's computer) or another member's: not there for this member
    await core.services.providers.addProfile({ of: 'codex', name: 'Work' });
    for (const [m, p] of POOL_CALLS.filter(([, q]) => q.id === 'codex@work' || q.id === 'claude-code@work')) {
      expect((await call(m, p)).error?.code, m).toBe('not_found');
    }
  });

  it('lets a member manage their own accounts through `accounts.*`, but not Claude Code’s settings or the admins’ note', async () => {
    const list = await call('accounts.list', { providerId: 'claude-code' });
    expect(list).toMatchObject({ ok: true });
    expect(await call('accounts.pool', { providerId: 'claude-code', on: true })).toMatchObject({ ok: true });
    expect(await call('agents.tuning.set', { providerId: 'claude-code', tuning: { promptCacheTtl: '1h' } })).toMatchObject({ ok: false, error: { code: 'forbidden' } });
    expect(await call('accounts.dismissNotice', { notice: 'movedToOwn' })).toMatchObject({ ok: false, error: { code: 'forbidden' } });
  });
});
