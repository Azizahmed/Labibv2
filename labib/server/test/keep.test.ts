/**
 * After a plan ends (docs/HOME-PLAN.md, part 1): the computer is kept 60 days, its owner can have it opened for copying
 * only, can delete it at once, and is reminded before it goes.
 */
import { describe, expect, it } from 'vitest';
import { CloudComputerSchema, CloudHeartbeatResponseSchema } from '@appubot/protocol';
import { DevKeptMailer } from '../src/adapters/messaging';
import { MailError } from '../src/adapters/messaging/mailer';
import { backendTokenFor } from '../src/context';
import { DAY, MINUTE } from '../src/util';
import { harness, subscribe, type Harness } from './helpers';

const computer = async (h: Harness, token: string) => CloudComputerSchema.parse((await h.call('GET', '/v1/computer', { token })).json);
const tick = async (h: Harness) => { await h.worker.schedule(); await h.work(); };
const box = (h: Harness) => [...h.compute.boxes.values()][0]!;
const row = async (h: Harness) => (await h.ctx.repo.computers.find({}))[0]!;
const open = (h: Harness, token: string) => h.call('POST', '/v1/computer/export-start', { token, body: {} });
const beat = (h: Harness, id: string, over: Record<string, unknown> = {}) => h.call('POST', '/v1/computer/heartbeat', {
  token: backendTokenFor(h.ctx, id), body: { busy: false, nextWakeAt: null, clients: 0, takeover: false, liveSessions: 0, noticeSeq: 0, ...over },
});
const pair = (h: Harness, token: string) => h.call('POST', '/v1/computer/pair', { token, body: { device: { name: 'Mac', platform: 'macos' } } });

/** a customer whose plan has just ended */
async function ended(h: Harness): Promise<{ token: string; id: string }> {
  const { token } = await subscribe(h);
  const sub = (await h.ctx.repo.subscriptions.find({}))[0]!;
  await h.ctx.repo.subscriptions.update(sub.id, { cancelAtPeriodEnd: true });
  h.advance(30 * DAY + 1000);
  await tick(h);
  expect((await computer(h, token)).state).toBe('export-only');
  return { token, id: (await row(h)).id };
}

describe('a computer kept after its plan ended', () => {
  it('gives everything back on day 59, and is gone on day 61', async () => {
    const h = await harness();
    const { token } = await ended(h);
    const c = await computer(h, token);
    expect(c.exportUntil! - h.now()).toBeGreaterThan(59 * DAY);
    expect(c.copy).toEqual({ state: 'closed' });
    // the app's Billing page draws the ended plan's card, with the download on it, from these
    expect((await h.call('GET', '/v1/account', { token })).json).toMatchObject({ status: 'ended', exportUntil: c.exportUntil, subscription: { plan: expect.any(String) } });

    h.advance(59 * DAY);
    await tick(h);
    expect(box(h).status).toBe('stopped');
    const asked = await open(h, token);
    expect(asked.status).toBe(200);
    expect(asked.json).toMatchObject({ state: 'export-only', copy: { state: 'starting' } });
    await h.work();
    expect(await computer(h, token)).toMatchObject({ state: 'export-only', copy: { state: 'ready', until: expect.any(Number) } });
    expect(box(h).status).toBe('running');
    expect((await pair(h, token)).status).toBe(200);

    h.advance(2 * DAY);
    await tick(h); await tick(h);
    // (the sign-in is older than it lasts by now)
    expect((await computer(h, await h.signIn('you@example.com'))).state).toBe('deleted');
    expect(h.compute.boxes.size).toBe(0);
  });

  it('is told it may not work before it is said to be open', async () => {
    const h = await harness();
    const { token, id } = await ended(h);
    h.control.calls.length = 0;
    await open(h, token); await h.work();
    expect(h.control.calls.filter((c) => c.call === 'state').map((c) => c.arg)).toEqual([expect.objectContaining({ state: 'export-only' })]);
    // it asks before it starts anything, and with every heartbeat
    const asked = await h.call('GET', '/v1/computer/standing', { token: backendTokenFor(h.ctx, id) });
    expect(asked.json).toMatchObject({ state: 'export-only', resetsAt: expect.any(Number) });
    expect(CloudHeartbeatResponseSchema.parse((await beat(h, id)).json).state).toBe('export-only');
    expect((await h.call('GET', '/v1/computer/standing', { token: 'bk_nobody.0' })).status).toBe(401);
  });

  it('never runs the routines, even while open', async () => {
    const h = await harness();
    const { token, id } = await ended(h);
    await open(h, token); await h.work();
    const r = await h.call('POST', '/v1/computer/runner', { token: backendTokenFor(h.ctx, id), body: { do: 'renew', coveredTo: h.now() } });
    expect(r.json).toMatchObject({ shared: true, mine: false });
    // and a routine due soon opens nothing
    await beat(h, id, { nextWakeAt: h.now() + MINUTE });
    h.advance(20 * MINUTE); await tick(h); await tick(h);
    expect(box(h).status).toBe('stopped');
    h.advance(10 * MINUTE); await tick(h);
    expect(box(h).status).toBe('stopped');
  });

  it('opens for copying only: no start, no screen, no repair', async () => {
    const h = await harness();
    const { token } = await ended(h);
    for (const opened of [false, true]) {
      if (opened) { await open(h, token); await h.work(); }
      expect((await h.call('POST', '/v1/computer/start', { token, body: {} })).json.error.code).toBe('export_only');
      expect((await h.call('POST', '/v1/computer/desktop', { token, body: {} })).json.error.code).toBe('export_only');
      expect((await h.call('POST', '/v1/computer/repair', { token, body: { kind: 'recover' } })).json.error.code).toBe('export_only');
    }
  });

  it('is not reachable until its owner asks', async () => {
    const h = await harness();
    const { token } = await ended(h);
    expect((await pair(h, token)).json.error.code).toBe('export_only');
    await open(h, token);
    // asked while it starts: it waits for it
    expect((await pair(h, token)).status).toBe(200);
  });

  it('closes once nobody uses it, stays while a copy goes on, and opens again', async () => {
    const h = await harness();
    const { token, id } = await ended(h);
    await open(h, token); await h.work();
    for (let i = 0; i < 20; i++) { h.advance(10 * MINUTE); await beat(h, id, { clients: 1 }); await tick(h); }
    expect(box(h).status).toBe('running');
    h.advance(16 * MINUTE); await tick(h); await tick(h);
    expect(box(h).status).toBe('stopped');
    expect((await computer(h, token)).copy).toEqual({ state: 'closed' });
    expect((await pair(h, token)).json.error.code).toBe('export_only');
    await open(h, token); await h.work();
    expect((await computer(h, token)).copy).toMatchObject({ state: 'ready' });
  });

  it('says so when it could not be opened, and can be asked again', async () => {
    const h = await harness();
    const { token } = await ended(h);
    await open(h, token);
    for (let i = 0; i < 12; i++) { h.compute.failNext = 'no memory'; await h.work(); h.advance(6 * MINUTE); }
    h.compute.failNext = null;
    expect(await computer(h, token)).toMatchObject({ state: 'export-only', copy: { state: 'closed' }, message: expect.stringMatching(/try again/i) });
    await open(h, token); await h.work();
    const c = await computer(h, token);
    expect(c.copy).toMatchObject({ state: 'ready' });
    expect(c.message).toBeUndefined();
  });

  it('drops a device removed while it was stopped as soon as it opens', async () => {
    const h = await harness();
    const { token } = await subscribe(h);
    const c = await row(h);
    const p = await h.call('POST', '/v1/computer/pair', { token, body: { device: { name: 'Old phone', platform: 'ios' }, identity: 'dev_old' } });
    expect(p.status).toBe(200);
    const sub = (await h.ctx.repo.subscriptions.find({}))[0]!;
    await h.ctx.repo.subscriptions.update(sub.id, { cancelAtPeriodEnd: true });
    h.advance(30 * DAY + 1000); await tick(h);
    await h.call('POST', '/v1/computer/devices/remove', { token, body: { id: 'dev_old' } });
    await h.work();
    expect(h.control.calls.some((x) => x.call === 'revokeDevice')).toBe(false);
    await open(h, token); await h.work();
    expect(h.control.calls.filter((x) => x.call === 'revokeDevice')).toEqual([{ call: 'revokeDevice', computerId: c.id, arg: 'dev_old' }]);
  });

  it('works again at once when the plan is bought back while it is open', async () => {
    const h = await harness();
    const { token } = await ended(h);
    await open(h, token); await h.work();
    const co = await h.call('POST', '/v1/billing/checkout', { token, body: { plan: 'starter', interval: 'monthly' } });
    await h.pay(co.json.sessionId); await h.work();
    const c = await computer(h, token);
    expect(c.state).toBe('running');
    expect(c.copy).toBeUndefined();
    h.advance(61 * DAY - 31 * DAY); await tick(h);
    expect(h.compute.boxes.size).toBe(1);
  });

  it('keeps the whole 60 days from the end when a failed payment came first', async () => {
    const h = await harness();
    const { token } = await subscribe(h);
    const sub = (await h.ctx.repo.subscriptions.find({}))[0]!;
    await h.services.computers.stopFor({ kind: 'account', id: sub.ownerId }, 'on-hold');
    await h.ctx.repo.subscriptions.update(sub.id, { status: 'on_hold' });
    await h.work();
    expect((await computer(h, token)).state).toBe('on-hold');
    // it can be opened on hold too
    await open(h, token); await h.work();
    expect(await computer(h, token)).toMatchObject({ state: 'on-hold', copy: { state: 'ready' } });
    h.advance(20 * DAY);
    await h.ctx.repo.subscriptions.update(sub.id, { status: 'expired' });
    await h.services.computers.stopFor({ kind: 'account', id: sub.ownerId }, 'export-only');
    await h.work();
    h.advance(59 * DAY); await tick(h);
    expect((await computer(h, token)).state).toBe('export-only');
    h.advance(2 * DAY); await tick(h);
    expect((await computer(h, token)).state).toBe('deleted');
  });
});

describe('delete it now', () => {
  it('deletes it and what is kept about it, once confirmed', async () => {
    const h = await harness();
    const { token, id } = await ended(h);
    await h.ctx.repo.notices.insert({ id: `${id}:1`, computerId: id, seq: 1, at: h.now(), bot: 'Sara', kind: 'done', threadId: null });
    await h.ctx.repo.sealed.insert({ id: (await row(h)).ownerId, rev: 3, data: 'sealed', updatedAt: h.now() });
    expect((await h.call('POST', '/v1/computer/delete', { token, body: {} })).status).toBe(400);
    expect(h.compute.boxes.size).toBe(1);
    expect((await h.call('POST', '/v1/computer/delete', { token, body: { confirm: 'delete' } })).status).toBe(200);
    await h.work();
    expect(h.compute.boxes.size).toBe(0);
    expect((await computer(h, token)).state).toBe('deleted');
    expect(await h.ctx.repo.notices.count({ computerId: id })).toBe(0);
    expect((await h.ctx.repo.sealed.find({}))[0]?.data ?? '').toBe('');
  });

  it('is refused while the plan works', async () => {
    const h = await harness();
    const { token } = await subscribe(h);
    expect((await h.call('POST', '/v1/computer/delete', { token, body: { confirm: 'delete' } })).json.error.code).toBe('conflict');
    await h.work();
    expect(h.compute.boxes.size).toBe(1);
  });
});

describe('reminders before it is deleted', () => {
  it('writes at the end, and 30, 7 and 1 days before, once each', async () => {
    const keptMailer = new DevKeptMailer();
    const h = await harness({}, undefined, { keptMailer });
    await ended(h);
    const at: [number, string][] = [];
    const start = h.now();
    const look = (): void => { for (const m of keptMailer.sent.slice(at.length)) at.push([Math.round((h.now() - start) / DAY), m.subject]); };
    h.advance(MINUTE); await tick(h); look();
    for (let d = 1; d <= 61; d++) { h.advance(DAY); await tick(h); await tick(h); look(); }
    expect(at.map((x) => x[0])).toEqual([0, 30, 53, 59]);
    expect(keptMailer.sent[0]).toMatchObject({ to: 'you@example.com', locale: null }); // no language known: both
    expect(keptMailer.sent[1]!.subject).toMatch(/30 days/);
    expect(keptMailer.sent[3]!.subject).toMatch(/tomorrow/);
    expect(keptMailer.sent[1]!.text).toContain('nothing is deleted before');
    expect((await row(h)).state).toBe('deleted');
  });

  it('writes in Arabic to someone who uses Labib in Arabic', async () => {
    const keptMailer = new DevKeptMailer();
    const h = await harness({}, undefined, { keptMailer });
    await subscribe(h);
    const acc = (await h.ctx.repo.accounts.find({}))[0]!;
    await h.ctx.repo.accounts.update(acc.id, { locale: 'ar' });
    await h.ctx.repo.subscriptions.update((await h.ctx.repo.subscriptions.find({}))[0]!.id, { cancelAtPeriodEnd: true });
    h.advance(30 * DAY + 1000); await tick(h); h.advance(MINUTE); await tick(h);
    expect(keptMailer.sent).toHaveLength(1);
    expect(keptMailer.sent[0]!.text).toContain('نحفظ كل شيء حتى');
    expect(keptMailer.sent[0]!.subject).toMatch(/[\u0600-\u06ff]/);
  });

  it('sends nothing while no email service is set up, and only what is due once one is', async () => {
    const keptMailer = new DevKeptMailer();
    (keptMailer as { configured: boolean }).configured = false;
    const h = await harness({}, undefined, { keptMailer });
    await ended(h);
    h.advance(35 * DAY); await tick(h); await tick(h);
    expect(keptMailer.sent).toHaveLength(0);
    (keptMailer as { configured: boolean }).configured = true;
    h.advance(MINUTE); await tick(h); await tick(h);
    expect(keptMailer.sent).toHaveLength(1);
  });

  it('an email service that refuses is asked again hours later, not every minute, and the reminder still goes', async () => {
    const keptMailer = new DevKeptMailer();
    const send = keptMailer.sendKept.bind(keptMailer);
    let asked = 0;
    keptMailer.sendKept = async () => { asked += 1; throw new MailError('ALERT: used up (402 quota_exceeded)', true); };
    const h = await harness({}, undefined, { keptMailer });
    await ended(h);
    for (let i = 0; i < 10; i++) { h.advance(MINUTE); await tick(h); }
    expect(asked).toBe(1);
    expect(h.logs.join('\n')).toContain('402 quota_exceeded');
    keptMailer.sendKept = send;
    h.advance(6 * 60 * MINUTE); await tick(h);
    expect(keptMailer.sent).toHaveLength(1);
  });

  it('says that everything moves back by itself where it does, and nothing once it is back', async () => {
    const keptMailer = new DevKeptMailer();
    const h = await harness({ SYNC_ACCOUNTS: 'all' }, undefined, { keptMailer });
    await ended(h);
    h.advance(MINUTE); await tick(h);
    expect(keptMailer.sent).toHaveLength(1);
    expect(keptMailer.sent[0]!.text).toContain('everything moves back to it by itself');
    expect(keptMailer.sent[0]!.text).toContain('يعود إليه كل شيء من تلقاء نفسه');
    expect(keptMailer.sent[0]!.text).not.toContain('download');
    // their computer has it all: only the cloud's copy is deleted, and no email says otherwise
    const id = (await h.ctx.repo.accounts.find({}))[0]!.id;
    const now = h.now();
    await h.ctx.repo.changeRunner({ id, holder: null, holderName: null, epoch: 0, expiresAt: null, coveredTo: 0, fromAt: 0, nextDueAt: null, working: false, cloudSince: null, cloudSeenAt: null, updatedAt: now }, () => ({ home: 'computer', homeSince: now, homeCopy: 'copy-1', homeName: 'PC' }));
    for (let d = 1; d <= 61; d++) { h.advance(DAY); await tick(h); await tick(h); }
    expect(keptMailer.sent).toHaveLength(1);
    expect((await row(h)).state).toBe('deleted');
  });

  it('stops when the plan is bought again', async () => {
    const keptMailer = new DevKeptMailer();
    const h = await harness({}, undefined, { keptMailer });
    const { token } = await ended(h);
    h.advance(MINUTE); await tick(h);
    const co = await h.call('POST', '/v1/billing/checkout', { token, body: { plan: 'starter', interval: 'yearly' } });
    await h.pay(co.json.sessionId); await h.work();
    for (let i = 0; i < 6; i++) { h.advance(10 * DAY); await tick(h); }
    expect(keptMailer.sent).toHaveLength(1);
  });
});
