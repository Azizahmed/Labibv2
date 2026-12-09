/**
 * AppuBot's REAL client code against THIS server over HTTP: `CloudApi` (packages/client, which checks every answer with
 * the protocol's zod schemas and branches on the error codes) and `CloudAccountService` (the desktop's own account
 * service, apps/desktop/src/main/core/services/cloudAccount.ts) pointed at the server's URL. If a shape drifts, the
 * client says `bad_answer` here. The browser's part of the sign-in is played with `fetch`, the customer's payment with
 * the gateway's signed webhook.
 */
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { createServer as netServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { serve } from '@hono/node-server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CloudApi, CloudApiError, parseSignedInLink, startPkce } from '@appubot/client';
import { CLOUD_SIGNED_IN_LINK, createIdentity, toBase64Url, verifyConnectTicket, connectTicketPublicKey, roomIdForPublicKey } from '@appubot/protocol';
import { CloudAccountService } from '../../../apps/desktop/src/main/core/services/cloudAccount';
import type { CoreCtx } from '../../../apps/desktop/src/main/core/context';
import { silentLogger } from '../../../apps/desktop/src/main/core/util';
import { planGate, Registry, syncTeams, teamItemId } from '../../packages/workspaces/src';
import { backendTokenFor } from '../src/context';
import { harness, type Harness } from './helpers';

const freePort = (): Promise<number> => new Promise((res, rej) => {
  const s = netServer();
  s.listen(0, '127.0.0.1', () => { const p = (s.address() as { port: number }).port; s.close(() => res(p)); });
  s.on('error', rej);
});

let h: Harness;
let base: string;
let stop: () => void;
let root: string;

beforeAll(async () => {
  const port = await freePort();
  base = `http://127.0.0.1:${port}`;
  h = await harness({ PUBLIC_URL: base });
  const server = serve({ fetch: h.app.fetch, port, hostname: '127.0.0.1' });
  await new Promise((r) => setTimeout(r, 50));
  // the worker really runs here: a wake takes a tick, like in production
  h.worker.start(40);
  stop = () => { h.worker.stop(); server.close(); };
  root = mkdtempSync(join(tmpdir(), 'labib-int-'));
});
afterAll(() => { stop(); rmSync(root, { recursive: true, force: true }); });

const device = { name: 'Test Mac', platform: 'macos' as const };
const until = async <T>(fn: () => Promise<T>, ok: (v: T) => boolean, ms = 8000): Promise<T> => {
  const t0 = Date.now();
  for (;;) {
    const v = await fn();
    if (ok(v)) return v;
    if (Date.now() - t0 > ms) throw new Error(`timed out; last: ${JSON.stringify(v).slice(0, 300)}`);
    await new Promise((r) => setTimeout(r, 30));
  }
};

/** the person in the browser: opens the sign-in page the app opened, asks for a code, types it, follows the link back */
async function browser(url: string, email: string): Promise<{ code: string; state: string }> {
  const page = await fetch(url);
  expect(page.status).toBe(200);
  expect(await page.text()).toContain('<form');
  const u = new URL(url);
  // the code arrives by "email" (the dev sender keeps it); a sign-in just before may still be in its wait
  h.advance(31_000);
  const asked = await fetch(`${base}/sign-in/otp/request`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ identifier: email }) });
  expect(asked.status).toBe(200);
  const done = await fetch(`${base}/sign-in/otp/complete`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ identifier: email, code: h.mail.lastCode(email), challenge: u.searchParams.get('challenge'), state: u.searchParams.get('state'), redirect: u.searchParams.get('redirect') }),
  });
  expect(done.status).toBe(200);
  const link = ((await done.json()) as { redirectUrl: string }).redirectUrl;
  const parsed = parseSignedInLink(link);
  expect(link.startsWith(`${CLOUD_SIGNED_IN_LINK}?`)).toBe(true);
  return parsed!;
}

async function signedInApi(email: string): Promise<CloudApi> {
  const api = new CloudApi({ baseUrl: base });
  const pk = await startPkce(base, CLOUD_SIGNED_IN_LINK);
  const { code } = await browser(pk.url, email);
  await api.redeemGrant(code, pk.verifier, device);
  return api;
}

describe('CloudApi (packages/client) against the server', () => {
  it('signs in through the browser round trip and reads the account, the catalog and the computer before any plan', async () => {
    const pk = await startPkce(base);
    expect(pk.url.startsWith(`${base}/sign-in?challenge=`)).toBe(true);
    const api = new CloudApi({ baseUrl: base });
    // the plans are public
    const cat = await api.catalog();
    expect(cat.plans.map((p) => p.id)).toEqual(['starter', 'pro', 'max', 'ultra']);
    expect(cat.plans[0]!.monthly).toMatchObject({ amount: 8_900, currency: 'SAR', taxInclusive: true });
    expect(cat.work!.plans).toHaveLength(3);
    await expect(api.account()).rejects.toMatchObject({ code: 'unauthorized', status: 401 });
    const { code, state } = await browser(pk.url, 'int1@example.com');
    expect(state).toBe(pk.state);
    const r = await api.redeemGrant(code, pk.verifier, device);
    expect(r.token).toMatch(/^cs_/);
    expect(r.session).toMatchObject({ account: { email: 'int1@example.com', signupsOpen: true }, device });
    expect(await api.session()).toMatchObject({ device });
    expect(await api.account()).toMatchObject({ email: 'int1@example.com' });
    const o = await api.overview();
    expect(o).toMatchObject({ account: { email: 'int1@example.com' }, computer: { state: 'none' }, teams: [] });
    // the apps no longer ask (the launch gift is gone, 2026-12-09); older desktops still do, and hear "no"
    expect(await (await fetch(`${base}/v1/promo`)).json()).toMatchObject({ open: false });
    // the grant works once
    await expect(new CloudApi({ baseUrl: base }).redeemGrant(code, pk.verifier, device)).rejects.toMatchObject({ code: 'unauthorized' });
    await api.signOut();
    await expect(api.account()).rejects.toMatchObject({ code: 'unauthorized' });
  });

  it('runs a whole subscription: checkout, payment, the computer coming up, pairing, desktop, notices, plan changes', async () => {
    const api = await signedInApi('int2@example.com');
    await expect(api.portal()).resolves.toMatchObject({ url: expect.stringContaining('/portal?t=') });
    const co = await api.checkout({ plan: 'pro', interval: 'monthly' });
    expect(co.checkoutUrl).toContain('pay.fake.test');
    await h.pay(co.sessionId);
    const o1 = await until(() => api.overview(), (o) => o.computer.state === 'running');
    expect(o1.account).toMatchObject({ plan: 'pro', status: 'active', subscription: { status: 'active' } });
    expect(o1.computer).toMatchObject({ plan: { id: 'pro', price: { currency: 'SAR', amount: 19_900 } }, computer: { shape: { cpu: 4, memory: 8, disk: 20 } } });
    // the client's own start: a computer that runs answers as it is
    expect((await api.start()).state).toBe('running');
    const p = await api.pair(device, 'owner', undefined, 'dev_int2');
    expect(p).toMatchObject({ role: 'owner', hostName: 'Labib Cloud' });
    expect((await api.pairedDevices()).devices.map((d) => d.id)).toEqual(['dev_int2']);
    const link = await api.desktopLink();
    expect(link.websocketUrl).toContain('/websockify');
    // notices come from the computer's heartbeat
    const comp = (await h.ctx.repo.computers.find({ ownerId: o1.account.id }))[0]!;
    await fetch(`${base}/v1/computer/heartbeat`, {
      method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${backendTokenFor(h.ctx, comp.id)}` },
      body: JSON.stringify({ busy: false, clients: 0, takeover: false, noticeSeq: 1, notices: [{ seq: 1, at: Date.now(), bot: 'Ada', kind: 'done' }] }),
    });
    expect(await api.notices(0)).toMatchObject({ seq: 1, items: [{ seq: 1, bot: 'Ada', kind: 'done' }] });
    expect((await api.accessLog()).items.some((i) => i.action === 'instance.signed_url')).toBe(true);
    expect((await api.backups()).backups).toBeInstanceOf(Array);
    expect(await api.exportStart()).toMatchObject({ state: 'running' });
    // plan changes
    const pv = await api.previewPlanChange({ plan: 'max', interval: 'monthly' });
    expect(pv).toMatchObject({ kind: 'upgrade', when: 'immediate', shape: { memory: 16 } });
    const ch = await api.changePlan({ plan: 'max', interval: 'monthly' });
    expect(ch.subscription.plan).toBe('max');
    const down = await api.changePlan({ plan: 'starter', interval: 'monthly' });
    expect(down.subscription.scheduledChange).toMatchObject({ plan: 'starter' });
    await api.cancelPlanChange();
    expect((await api.account()).subscription!.scheduledChange).toBeUndefined();
    await expect(api.checkout({ plan: 'starter', interval: 'monthly' })).rejects.toMatchObject({ code: 'conflict' });
    // fix your computer
    const rep = await api.repair({ kind: 'recover' });
    expect(rep.repair).toMatchObject({ kind: 'recover' });
    await until(() => api.computer(), (c) => c.repair?.state === 'done');
    // the state refusals the client branches on
    await h.ctx.repo.computers.update(comp.id, { state: 'on-hold' });
    const err = await api.start().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(CloudApiError);
    expect(err).toMatchObject({ code: 'on_hold', status: 409, isState: true });
    await h.ctx.repo.computers.update(comp.id, { state: 'running' });
  });

  it('runs a team: Work checkout, invite by email, accept, roles, the shared computer, leaving', async () => {
    const alice = await signedInApi('alice-int@acme.test');
    const co = await alice.checkout({ plan: 'team', interval: 'monthly', members: 3, teamName: 'Acme' });
    await h.pay(co.sessionId);
    const o = await until(() => alice.overview(), (x) => x.teams.length === 1 && x.teams[0]!.computer?.state === 'running');
    const id = o.teams[0]!.team.id;
    expect(o.teams[0]).toMatchObject({ team: { name: 'Acme', canManage: true, subscription: { seats: 3 } }, computer: { team: { id }, plan: { kind: 'work', seats: 3 } } });
    const t = await alice.invite(id, 'bob-int@acme.test', 'member');
    expect(t.people.some((p) => p.email === 'bob-int@acme.test' && p.status === 'invited')).toBe(true);
    const bob = await signedInApi('bob-int@acme.test');
    const mine = await bob.account();
    expect(mine.invites).toHaveLength(1);
    const joined = await bob.acceptInvite({ inviteId: mine.invites![0]!.id });
    expect(joined).toMatchObject({ role: 'member', canManage: false });
    await expect(bob.invite(id, 'x@acme.test')).rejects.toMatchObject({ code: 'not_admin' });
    expect(await bob.pair(device, undefined, id, 'dev_bob')).toMatchObject({ role: 'full' });
    expect(await alice.pair(device, undefined, id, 'dev_alice')).toMatchObject({ role: 'owner' });
    const bobMember = (await alice.team(id)).people.find((p) => p.email === 'bob-int@acme.test')!;
    await alice.setMemberRole(id, bobMember.id, 'admin');
    await alice.renameTeam(id, 'Acme Co');
    expect((await bob.team(id)).name).toBe('Acme Co');
    // shared logins are retired (2026-12-01): refused; each person's own stays
    await expect(alice.setTeamLogins(id, 'shared')).rejects.toMatchObject({ code: 'invalid_request' });
    expect((await alice.setTeamLogins(id, 'own')).logins).toBe('own');
    await expect(alice.leaveTeam(id)).resolves.toEqual({ ok: true });
    await expect(alice.team(id)).rejects.toMatchObject({ code: 'not_found' });
    await expect(bob.removeMember(id, bobMember.id)).rejects.toMatchObject({ code: 'last_admin' });
  });

  it('answers an old client’s read of the parts (account, computer, team) the same as the overview', async () => {
    const api = await signedInApi('int4@example.com');
    const o = await api.overview();
    expect(await api.account()).toEqual(o.account);
    expect(await api.computer()).toEqual(o.computer);
  });

  it('hands the relay pass the client asks for, signed so the relay needs only the public key', async () => {
    const api = await signedInApi('int5@example.com');
    const id = createIdentity();
    const t = await api.connectTicket(toBase64Url(id.edPublic));
    expect(verifyConnectTicket(t.ticket, connectTicketPublicKey(h.ctx.connectTicketSecret!), roomIdForPublicKey(id.edPublic), Date.now())).toBe(true);
  });
});

describe('CloudAccountService (the desktop’s account service) against the server', () => {
  it('signs in, shows the plan and computer, buys, changes plan, reads the access log and signs out', async () => {
    const dataDir = join(root, 'data');
    mkdirSync(dataDir, { recursive: true });
    const opened: string[] = [];
    const events: { event: string; payload: unknown }[] = [];
    const ctx = {
      deps: { hostName: 'Aziz’s Mac', version: '0.0.0-test', openExternal: (u: string) => { opened.push(u); }, windowHidden: () => false, log: silentLogger, cloudBackendUrl: base },
      paths: { dataDir }, log: silentLogger, bus: { emit: (event: string, payload: unknown) => { events.push({ event, payload }); } },
      s: { notifications: { notify: () => undefined } }, gateway: { port: 0 },
    } as unknown as CoreCtx;
    const acc = new CloudAccountService(ctx);
    try {
      // signed out: the plans still show (public catalog, in SAR)
      const out = await acc.status();
      expect(out).toMatchObject({ signedIn: false, catalog: { plans: [{ id: 'starter', monthly: { currency: 'SAR' } }, { id: 'pro' }, { id: 'max' }, { id: 'ultra' }] } });
      await expect(acc.checkout({ plan: 'starter', interval: 'monthly' })).rejects.toMatchObject({ code: 'signed_out' });
      // the app opens the sign-in page; the person finishes it in the browser; the deep link comes back
      const { url, state } = await acc.startSignIn();
      expect(opened).toEqual([url]);
      expect(url.startsWith(`${base}/sign-in?`)).toBe(true);
      const back = await browser(url, 'desktop@example.com');
      expect(back.state).toBe(state);
      await expect(acc.finishSignIn({ code: back.code, state: 'someone-elses-state' })).rejects.toMatchObject({ code: 'sign_in_failed' });
      const view = await acc.finishSignIn(back);
      expect(view).toMatchObject({ signedIn: true, paired: false, account: { email: 'desktop@example.com' }, computer: { state: 'none' }, catalog: { plans: expect.any(Array) } });
      // buy: the browser opens the hosted checkout, the customer pays, the app is told it came back
      const co = await acc.checkout({ plan: 'starter', interval: 'monthly' });
      expect(opened.at(-1)).toBe(co.checkoutUrl);
      await h.pay(co.sessionId);
      await acc.afterCheckout();
      const running = await until(() => acc.status(true), (v) => v.computer?.state === 'running');
      expect(running).toMatchObject({ account: { status: 'active', plan: 'starter' }, computer: { plan: { id: 'starter', price: { display: 'SAR 89' } } } });
      // plan changes, the portal, the web account page, the access log
      expect(await acc.previewPlanChange({ plan: 'pro', interval: 'monthly' })).toMatchObject({ kind: 'upgrade' });
      expect((await acc.changePlan({ plan: 'pro', interval: 'monthly' })).subscription.plan).toBe('pro');
      expect((await acc.portal()).url).toContain('/portal?t=');
      expect((await acc.accountPage()).url).toBe(`${base}/account`);
      expect((await acc.accessLog()).items.length).toBeGreaterThan(0);
      expect((await acc.desktopLink()).websocketUrl).toContain('websockify');
      expect(await acc.backups()).toMatchObject({ backups: expect.any(Array) });
      expect((await acc.start()).state).toBe('running');
      expect(await acc.devices()).toMatchObject({ max: 3 });
      expect(await acc.notices(0)).toMatchObject({ seq: 0 });
      // the relay pass for this computer's Connect key, as `ConnectService` asks for it
      const id = createIdentity();
      const t = await acc.connectTicket(id.edPublic);
      expect(t).toMatchObject({ ticket: expect.stringMatching(/^v1\./) });
      expect(events.some((e) => e.event === 'cloudAccount.updated' && (e.payload as { signedIn: boolean }).signedIn)).toBe(true);
      // the backend's refusals come through the service with their codes
      const comp = (await h.ctx.repo.computers.find({ ownerId: running.account!.id }))[0]!;
      await h.ctx.repo.computers.update(comp.id, { state: 'export-only' });
      await expect(acc.exportStart()).rejects.toMatchObject({ code: 'export_only' });
      expect(await acc.signOut()).toEqual({ ok: true });
      expect((await acc.status()).signedIn).toBe(false);
      await expect(acc.checkout({ plan: 'pro', interval: 'monthly' })).rejects.toMatchObject({ code: 'signed_out' });
    } finally {
      acc.shutdown();
    }
  });

  it('team workspaces: a team made as a workspace, its join code, a request accepted, the real plan gate, deleting it', async () => {
    const service = (dir: string, opened: string[]) => new CloudAccountService({
      deps: { hostName: 'Mac', version: '0', openExternal: (u: string) => { opened.push(u); }, windowHidden: () => false, log: silentLogger, cloudBackendUrl: base },
      paths: { dataDir: join(root, dir) }, log: silentLogger, bus: { emit: () => undefined }, s: { notifications: { notify: () => undefined } }, gateway: { port: 0 },
    } as unknown as CoreCtx);
    mkdirSync(join(root, 'ws-alice'), { recursive: true });
    mkdirSync(join(root, 'ws-bob'), { recursive: true });
    const openedA: string[] = [];
    const alice = service('ws-alice', openedA);
    const bob = service('ws-bob', []);
    try {
      for (const [acc, email] of [[alice, 'alice-ws@studio.test'], [bob, 'bob-ws@else.test']] as const) {
        const { url } = await acc.startSignIn();
        await acc.finishSignIn(await browser(url, email));
      }
      // no plan yet: a workspace beyond Personal is refused by the account's own plan
      expect(planGate(await alice.status(true))).toEqual({ allowed: false });
      const made = await alice.teamWorkspace({ name: 'Studio', mark: { colour: 4, pattern: 7 } });
      expect(made.status).toBe('checkout');
      expect(openedA.at(-1)).toBe(made.checkoutUrl);
      await h.pay(made.sessionId!);
      const v = await until(() => alice.status(true), (x) => x.teams?.[0]?.computer?.state === 'running');
      expect(v.teams![0]!.team).toMatchObject({ name: 'Studio', owner: true, mark: { colour: 4, pattern: 7 }, role: 'admin' });
      expect(planGate(v)).toEqual({ allowed: true, basis: 'paid' });
      const reg = new Registry(join(root, 'ws-alice', 'workspaces.json'));
      expect(syncTeams(reg, v, Date.now())).toBe(true);
      const teamId = v.teams![0]!.team.id;
      expect(reg.get(teamItemId(teamId))).toMatchObject({ name: 'Studio', kind: 'team', mark: { colour: 4, pattern: 7 }, team: { id: teamId, owner: true } });
      // the join code, asked for by link; the request accepted
      const jc = await alice.joinCode(teamId);
      expect(jc.code).toMatch(/^[A-Z0-9]{4}-[A-Z0-9]{4}$/);
      expect(await bob.join(jc.link)).toEqual({ status: 'pending' });
      await expect(bob.join('ZZZZ-ZZZZ')).rejects.toMatchObject({ code: 'invalid_code' });
      const { requests } = await alice.joinRequests(teamId);
      expect(requests).toEqual([expect.objectContaining({ email: 'bob-ws@else.test' })]);
      await alice.answerJoin(teamId, requests[0]!.id, true);
      const bv = await bob.refresh();
      expect(bv.teams?.map((t) => [t.team.name, t.team.role, t.team.owner])).toEqual([['Studio', 'member', false]]);
      await expect(bob.join(jc.code)).rejects.toMatchObject({ code: 'already_member' });
      // only the owner deletes it: archived six months, and it no longer counts as a plan
      await expect(bob.archiveTeam(teamId)).rejects.toMatchObject({ code: 'not_admin' });
      const ar = await alice.archiveTeam(teamId);
      expect(ar.purgeAt).toBeGreaterThan(ar.archivedAt + 180 * 86_400_000);
      const after = await alice.status(true);
      expect(after.teams![0]!.team).toMatchObject({ archivedAt: ar.archivedAt, purgeAt: ar.purgeAt });
      syncTeams(reg, after, Date.now());
      expect(reg.get(teamItemId(teamId))).toMatchObject({ state: 'archived', archivedAt: ar.archivedAt });
      expect(planGate(after)).toEqual({ allowed: false });
    } finally {
      alice.shutdown();
      bob.shutdown();
    }
  });

  it('is signed out when the server refuses its session', async () => {
    const dataDir = join(root, 'data2');
    mkdirSync(dataDir, { recursive: true });
    const ctx = {
      deps: { hostName: 'Mac', version: '0', openExternal: () => undefined, windowHidden: () => false, log: silentLogger, cloudBackendUrl: base },
      paths: { dataDir }, log: silentLogger, bus: { emit: () => undefined }, s: { notifications: { notify: () => undefined } }, gateway: { port: 0 },
    } as unknown as CoreCtx;
    const acc = new CloudAccountService(ctx);
    try {
      const { url } = await acc.startSignIn();
      const back = await browser(url, 'revoked@example.com');
      await acc.finishSignIn(back);
      // the session is revoked on the server (signed out elsewhere)
      const acct = (await h.ctx.repo.accounts.find({ email: 'revoked@example.com' }))[0]!;
      for (const s of await h.ctx.repo.sessions.find({ accountId: acct.id })) await h.ctx.repo.sessions.update(s.id, { revokedAt: Date.now() });
      const v = await acc.refresh();
      expect(v).toMatchObject({ signedIn: false, error: expect.stringMatching(/session ended/i) });
    } finally {
      acc.shutdown();
    }
  });
});
