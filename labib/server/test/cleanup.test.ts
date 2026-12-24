import { afterAll, describe, expect, it, vi } from 'vitest';
import { memoryRepo, pgRepo, type Repo } from '../src/db/repo';
import * as C from '../src/services/cleanup';
import { DAY } from '../src/util';
import { harness, pgSchemaUrl } from './helpers';

/** old rows go after their time, and only then (services/cleanup.ts) */
const pgUrl = await pgSchemaUrl();
const repos: Repo[] = [];
afterAll(async () => { for (const r of repos) await r.close(); });

for (const [name, repo] of [['memory', async () => memoryRepo()], ...(pgUrl ? [['postgres', async () => { const r = await pgRepo(pgUrl); repos.push(r); return r; }] as const] : [])] as [string, () => Promise<Repo>][]) {
  describe(`clean-up (${name})`, () => {
    it('each kind a day before its time stays, a day after it goes', async () => {
      const r = await repo();
      const h = await harness({}, r);
      const now = h.now();
      const later = now + 1000 * DAY;
      for (const [k, by] of [['old', 1], ['new', -1]] as const) {
        const at = (days: number) => now - (days + by) * DAY;
        const s = { accountId: 'a', deviceName: 'x', devicePlatform: 'web', createdAt: 0, lastSeenAt: 0 };
        await r.sessions.insert({ ...s, id: `${k}-out`, expiresAt: later, revokedAt: at(C.ENDED_SESSION_DAYS) });
        await r.sessions.insert({ ...s, id: `${k}-ended`, expiresAt: at(C.ENDED_SESSION_DAYS), revokedAt: null });
        await r.sessions.insert({ ...s, id: `${k}-live`, expiresAt: later, revokedAt: null });
        await r.otps.insert({ id: k, identifier: 'x', channel: 'email', codeHash: 'h', createdAt: 0, expiresAt: at(C.CODE_DAYS), attempts: 0, consumedAt: null });
        await r.grants.insert({ id: k, accountId: 'a', challenge: 'c', state: 's', redirect: 'r', createdAt: 0, expiresAt: at(C.CODE_DAYS), usedAt: null });
        const p = { email: 'o@x.test', accountId: 'a', webSessionId: 'w', createdAt: 0, lastSeenAt: 0 };
        await r.panelSessions.insert({ ...p, id: `${k}-out`, expiresAt: later, revokedAt: at(C.PANEL_SESSION_DAYS) });
        await r.panelSessions.insert({ ...p, id: `${k}-ended`, expiresAt: at(C.PANEL_SESSION_DAYS), revokedAt: null });
        await r.hostEnrolTokens.insert({ id: k, hostName: 'h', region: 'r', provider: 'p', computerDomain: 'd', createdAt: 0, expiresAt: at(C.ENROL_TOKEN_DAYS), usedAt: null, createdBy: 'o' });
        await r.joinCodes.insert({ id: k, teamId: 't', code: k, createdBy: 'a', since: 0, expiresAt: at(C.JOIN_DAYS), status: 'active' });
        await r.joinRequests.insert({ id: `${k}-lapsed`, teamId: 't', accountId: 'a', codeId: 'c', at: 0, expiresAt: at(C.JOIN_DAYS), status: 'pending', answeredBy: null, answeredAt: null });
        await r.joinRequests.insert({ id: `${k}-answered`, teamId: 't', accountId: 'a', codeId: 'c', at: 0, expiresAt: later, status: 'declined', answeredBy: 'b', answeredAt: at(C.JOIN_DAYS) });
        await r.teamInvites.insert({ id: k, teamId: 't', email: 'x', role: 'member', tokenHash: 'h', invitedBy: 'b', since: 0, expiresAt: at(C.JOIN_DAYS), status: 'open' });
        const j = { payload: {}, attempts: 5, lastError: null, lockedUntil: null };
        await r.jobs.insert({ ...j, id: `${k}-failed`, key: null, kind: 'x', status: 'failed', createdAt: at(C.FAILED_JOB_DAYS), runAt: at(C.FAILED_JOB_DAYS) });
        // six months from now a team is cleared: waiting since long ago is no reason to go
        await r.jobs.insert({ ...j, id: `${k}-queued`, key: null, kind: 'team.purge', status: 'queued', createdAt: at(C.FAILED_JOB_DAYS), runAt: later });
        await r.paymentEvents.insert({ id: k, receivedAt: at(C.PAYMENT_EVENT_DAYS) });
        await r.accessLog.insert({ id: k, computerId: 'c', at: at(C.ACCESS_LOG_DAYS), action: 'x', actor: 'user', reason: null });
        await r.pulses.insert({ id: k, at: at(C.ALERT_DAYS) });
      }
      const went = await h.services.cleanup.run();
      expect(went).toEqual({ sessions: 2, codes: 1, grants: 1, panelSessions: 2, enrolTokens: 1, joinCodes: 1, joinRequests: 2, invites: 1, failedJobs: 1, paymentEvents: 1, accessLog: 1, pulses: 1 });
      expect((await r.sessions.find()).map((x) => x.id).sort()).toEqual(['new-ended', 'new-live', 'new-out', 'old-live']);
      expect((await r.jobs.find()).map((x) => x.id).sort()).toEqual(['new-failed', 'new-queued', 'old-queued']);
      expect(await h.services.cleanup.run()).toEqual({});
    });
  });
}

it('at the very moment it stays, a millisecond later it goes', async () => {
  // the clock here runs on: a millisecond passing between two lines would delete the row early
  vi.useFakeTimers({ toFake: ['Date'] });
  try {
    const h = await harness();
    await h.ctx.repo.accessLog.insert({ id: 'l', computerId: 'c', at: h.now() - C.ACCESS_LOG_DAYS * DAY, action: 'x', actor: 'user', reason: null });
    expect(await h.services.cleanup.run()).toEqual({});
    h.advance(1);
    expect(await h.services.cleanup.run()).toEqual({ accessLog: 1 });
  } finally { vi.useRealTimers(); }
});

it('an alert that is still open, or whose mail still has to go, stays however old', async () => {
  const h = await harness();
  const old = h.now() - 10 * C.ALERT_DAYS * DAY;
  const row = { title: 't', items: [], seen: 1, openedAt: old, lastSeenAt: old, confirmMs: 0, quietMs: null, clearSince: null, lastToldAt: old, mails: 1 };
  await h.ctx.repo.alerts.insert({ ...row, id: 'open', closedAt: null, outbox: null });
  await h.ctx.repo.alerts.insert({ ...row, id: 'unsent', closedAt: old, outbox: { key: 'k', subject: 's', text: 't', to: ['o@x.test'], lockedUntil: 0 } });
  await h.ctx.repo.alerts.insert({ ...row, id: 'over', closedAt: old, outbox: null });
  expect(await h.services.cleanup.run()).toEqual({ alerts: 1 });
  expect((await h.ctx.repo.alerts.find()).map((a) => a.id).sort()).toEqual(['open', 'unsent']);
});

it('someone signed in and in use keeps their session, whatever else is cleaned', async () => {
  const h = await harness();
  const token = await h.signIn('alice@x.test');
  h.advance(80 * DAY);
  expect((await h.call('GET', '/v1/account', { token })).status).toBe(200);
  await h.services.cleanup.run();
  expect((await h.call('GET', '/v1/account', { token })).status).toBe(200);
});

it('goes in batches, so many at most in a round', async () => {
  const h = await harness();
  for (let i = 0; i < 25; i++) await h.ctx.repo.paymentEvents.insert({ id: `e${i}`, receivedAt: 0 });
  const small = new C.CleanupService(h.ctx, 5, 3);
  expect(await small.run()).toEqual({ paymentEvents: 15 });
  expect(await small.run()).toEqual({ paymentEvents: 10 });
});

it('a table that fails doesn’t keep the others from being cleaned; the worker does it hourly', async () => {
  const h = await harness();
  await h.ctx.repo.paymentEvents.insert({ id: 'e', receivedAt: 0 });
  h.ctx.repo.sessions.find = async () => { throw new Error('broken'); };
  await h.worker.schedule();
  expect((await h.ctx.repo.jobs.find()).map((j) => j.kind)).toEqual(expect.arrayContaining(['rows.clean', 'accounts.deletions']));
  await h.work();
  expect(await h.ctx.repo.paymentEvents.count()).toBe(0);
  expect(h.logs.some((l) => l.includes('clean-up of sessions failed'))).toBe(true);
});
