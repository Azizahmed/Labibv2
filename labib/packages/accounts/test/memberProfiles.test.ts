/**
 * The gap 4A reported, closed (contract 4B): on a team's cloud computer, a member's device can't manage the computer's
 * Claude Code and Codex accounts through the older profile methods (add a profile, rename or remove one, sign one in
 * or out, set or clear its key), the same way `checkRole` keeps `accounts.*` changes from them. On `own` logins a
 * member's profiles are their own scope's, and those calls work as before. A team's admin (who pairs as `owner`) and
 * the owner's own phone (a `full` device with no member) are untouched. Checked on `checkRole` itself and through a real
 * core's gateway, a member's phone paired over the encrypted channel, with the computer switched between shared and own.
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
import { silentLogger } from '../../../../apps/desktop/src/main/core/util';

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
  it('denies a member every one of them on the computer’s accounts while the team shares its logins', () => {
    for (const [m, p] of POOL_CALLS) expect(allowed(m, p, as('full', { member: 'm1' })), `${m} ${JSON.stringify(p)}`).toBe(false);
  });

  it('lets a member keep managing their own profiles on `own` logins, as before', () => {
    for (const [m, p] of POOL_CALLS) expect(allowed(m, p, as('full', { member: 'm1', ownLogins: true })), `${m} ${JSON.stringify(p)}`).toBe(true);
  });

  it('leaves a team’s admin, the owner’s own phone and the computer’s window alone', () => {
    for (const [m, p] of POOL_CALLS) {
      expect(allowed(m, p, as('owner', { deviceId: 'phone', member: 'admin1' })), m).toBe(true);
      expect(allowed(m, p, as('owner'))).toBe(true);
      // the owner's phone: profiles and sign-ins as before (its keys stay with the computer, as AppuBot always had it)
      expect(allowed(m, p, as('full')), m).toBe(m !== 'providers.setKeys' && m !== 'providers.clearKeys');
    }
  });

  it('keeps the rule to Claude Code and Codex: another agent’s profile, and the agents’ own shared logins, follow AppuBot’s rules', () => {
    const member = as('full', { member: 'm1' });
    // an Antigravity profile isn't an account of the pool: AppuBot's own rule (a member signs in profiles) still holds
    expect(allowed('providers.deviceLogin.start', { id: 'antigravity-acp@mine' }, member)).toBe(true);
    expect(allowed('providers.addProfile', { of: 'antigravity-acp', name: 'Mine' }, member)).toBe(true);
    // the agents' default sign-ins were the admins' already
    expect(allowed('providers.deviceLogin.start', { id: 'claude-code' }, member)).toBe(false);
    // reading stays open to members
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

  it('is refused on shared logins: no profile added, renamed, removed or signed in', async () => {
    const before = core.services.providers.list().length;
    for (const [m, p] of POOL_CALLS) expect(await call(m, p), m).toMatchObject({ ok: false, error: { code: 'forbidden' } });
    expect(core.services.providers.list().length).toBe(before);
  });

  it('reaches the handlers on `own` logins, as before (they answer on their own terms)', async () => {
    core.services.system.setCloudState({ state: 'ok', logins: 'own' });
    try {
      for (const [m, p] of POOL_CALLS) expect((await call(m, p)).error?.code, m).not.toBe('forbidden');
      // the member's own profile really is made
      expect(core.services.providers.list().some((p) => p.profile?.of === 'claude-code' && p.profile.name === 'Sneaky')).toBe(true);
    } finally {
      core.services.system.setCloudState({ state: 'ok', logins: 'shared' });
    }
  });
});
