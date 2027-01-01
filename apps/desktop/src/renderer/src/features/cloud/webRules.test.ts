/** LABIB: which screen the web version shows a signed-in person (docs/HOME-DESIGN.md, "The web"). */
import { describe, expect, it } from 'vitest';
import type { CloudAccountView, CloudTeamView } from '@appubot/protocol';
import { asksToInvite, inertType, webHref, webScreen, comingUp } from './webRules';

const DAY = 86_400_000;
const now = Date.now();
const computer = { id: 'c', region: 'us' as const, publicUrl: 'https://abc.c.labib.bot', hostName: 'Labib', recentWakes: [] };
const home = (where: 'cloud' | 'computer', name?: string) => ({ home: { where, since: now - DAY, ...(name ? { name } : {}) } });

function view(o: { state?: string; sub?: Record<string, unknown> | null; account?: Record<string, unknown>; computer?: Record<string, unknown> | null; teams?: CloudTeamView[] } = {}): CloudAccountView {
  const sub = o.sub === null ? undefined : { status: 'active', plan: 'pro', interval: 'monthly', periodStart: now - 20 * DAY, periodEnd: now + 10 * DAY, cancelAtPeriodEnd: false, ...o.sub };
  const made = o.state !== 'none' && o.computer !== null;
  return {
    signedIn: true, paired: false,
    account: { id: 'a', email: 'a@b.co', createdAt: 0, signupsOpen: true, ...(sub ? { status: 'active', plan: 'pro', interval: 'monthly', subscription: sub } : {}), ...o.account },
    computer: { state: o.state ?? 'asleep', noticeSeq: 0, ...(made ? { computer, plan: { name: 'Pro' } } : {}), ...o.computer },
    ...(o.teams ? { teams: o.teams } : {}),
  } as CloudAccountView;
}
const noPlan = (o: Parameters<typeof view>[0] = {}) => view({ state: 'none', sub: null, ...o });
const team = (id: string, state = 'running'): CloudTeamView => ({
  paired: false,
  team: { id, name: id, status: 'active', plan: 'team', interval: 'monthly', subscription: { status: 'active', plan: 'team', interval: 'monthly', periodStart: now - DAY, periodEnd: now + DAY, cancelAtPeriodEnd: false } },
  computer: { state, noticeSeq: 0, computer },
} as unknown as CloudTeamView);

const local = { computer: 'local' as const };
const cloud = { computer: 'cloud' as const };

describe('webScreen', () => {
  it('waits for the account, and says when it can’t be read', () => {
    expect(webScreen(null, local)).toEqual({ kind: 'wait' });
    expect(webScreen({ signedIn: false, paired: false }, local)).toEqual({ kind: 'wait' });
    expect(webScreen({ signedIn: false, paired: false, error: 'offline' }, local)).toEqual({ kind: 'error' });
  });

  it('shows a team’s invitation before the plans, until it is put aside', () => {
    const invites = [{ id: 'i', teamId: 't', teamName: 'Acme', role: 'member', expiresAt: now + DAY }];
    expect(webScreen(noPlan({ account: { invites } }), local)).toEqual({ kind: 'invited' });
    expect(webScreen(noPlan({ account: { invites } }), local, { notNow: true })).toEqual({ kind: 'plans', soldOut: false });
    expect(webScreen(noPlan({ account: { invites } }), local, { paid: true })).toEqual({ kind: 'setting-up' });
  });

  it('tells someone whose team’s computer is gone for them, and no one still on it', () => {
    expect(webScreen(noPlan(), local, { saved: 'cloud:one' })).toEqual({ kind: 'plans', soldOut: false, leftTeam: true });
    expect(webScreen(noPlan({ teams: [team('one', 'none')] }), local, { saved: 'cloud:one' })).not.toHaveProperty('leftTeam');
    expect(webScreen(noPlan(), local, { saved: 'cloud' })).toEqual({ kind: 'plans', soldOut: false });
  });

  it('shows the plans to someone with none', () => {
    expect(webScreen(noPlan(), local)).toEqual({ kind: 'plans', soldOut: false });
    expect(webScreen(noPlan({ account: { signupsOpen: false } }), local)).toEqual({ kind: 'plans', soldOut: true });
  });

  it('opens the cloud computer by itself, then is the window', () => {
    for (const v of [view(), view({ state: 'running' }), view({ sub: { status: 'past_due' } }), view({ sub: { cancelAtPeriodEnd: true } }), view({ account: home('cloud') })]) {
      expect(webScreen(v, local)).toEqual({ kind: 'open' });
      expect(webScreen(v, cloud)).toEqual({ kind: 'app' });
    }
  });

  it('opens a team’s computer for someone who has only that, the one used last first', () => {
    const v = noPlan({ teams: [team('one'), team('two')] });
    expect(webScreen(v, local)).toEqual({ kind: 'open', team: 'one' });
    expect(webScreen(v, local, { saved: 'cloud:two' })).toEqual({ kind: 'open', team: 'two' });
    expect(webScreen(v, { computer: 'cloud', team: 'two' })).toEqual({ kind: 'app' });
  });

  it('says a plan ended or on hold, until when everything is kept, also from inside the window', () => {
    const until = now + 40 * DAY;
    const ended = view({ state: 'export-only', sub: { status: 'ended' }, computer: { exportUntil: until }, account: home('cloud') });
    for (const on of [local, cloud]) expect(webScreen(ended, on)).toEqual({ kind: 'stopped', why: 'ended', until, home: 'cloud', planName: 'Pro' });
    expect(webScreen(view({ state: 'on-hold', sub: { status: 'on_hold' }, computer: { exportUntil: until } }), cloud)).toEqual({ kind: 'stopped', why: 'hold', until, planName: 'Pro' });
    // a failed payment before the computer itself has stopped
    // never on a computer, and it comes to the first one they install Labib on
    expect(webScreen(view({ sub: { status: 'on_hold' }, account: { exportUntil: until, sync: true } }), local)).toMatchObject({ kind: 'stopped', comes: true });
    expect(webScreen(view({ sub: { status: 'on_hold' }, account: { exportUntil: until } }), local)).toEqual({ kind: 'stopped', why: 'hold', until, planName: 'Pro' });
  });

  it('says Labib works on their computer, and never opens an empty one in the cloud', () => {
    const v = view({ account: home('computer', 'Sara’s PC') });
    for (const on of [local, cloud]) expect(webScreen(v, on)).toEqual({ kind: 'on-computer', name: 'Sara’s PC' });
    expect(webScreen(view({ account: home('computer') }), local)).toEqual({ kind: 'on-computer' });
    // a team's computer is not their own Labib: it opens
    expect(webScreen(view({ account: home('computer'), teams: [team('one')] }), local)).toEqual({ kind: 'open', team: 'one' });
    // no plan any more, after Labib moved back: the plans, and that it works on their computer
    expect(webScreen(noPlan({ account: home('computer', 'PC') }), local)).toEqual({ kind: 'plans', soldOut: false, onComputer: true });
    expect(webScreen(view({ state: 'export-only', sub: { status: 'ended' }, account: home('computer') }), local)).toMatchObject({ kind: 'stopped', why: 'ended', home: 'computer' });
  });

  it('says a computer is being set up: paid, and none to open yet', () => {
    expect(webScreen(view({ state: 'provisioning', computer: null }), local)).toEqual({ kind: 'setting-up' });
    expect(webScreen(view({ state: 'none' }), local)).toEqual({ kind: 'setting-up' });
    // back from the payment page before the payment is known here
    expect(webScreen(noPlan(), local, { paid: true })).toEqual({ kind: 'setting-up' });
    // not confirmed yet: that is what it says, until the plan is there
    expect(webScreen(noPlan(), local, { paid: 'confirming' })).toEqual({ kind: 'confirming' });
    expect(webScreen(view({ state: 'provisioning' }), local, { paid: 'confirming' })).toEqual({ kind: 'setting-up' });
  });

  it('says suspended and failed as they are', () => {
    expect(webScreen(view({ state: 'suspended' }), local)).toEqual({ kind: 'suspended' });
    expect(webScreen(view({ state: 'failed' }), local)).toEqual({ kind: 'failed' });
  });
});

describe('what agents made, in the web version', () => {
  it('is never a document of this site: HTML and XML files are text', () => {
    for (const t of ['text/html', 'TEXT/HTML; charset=utf-8', 'application/xhtml+xml', 'text/xml', 'application/xml', 'application/rss+xml']) expect(inertType(t), t).toBe('text/plain;charset=utf-8');
    for (const t of ['image/png', 'image/svg+xml', 'application/pdf', 'text/plain', 'video/mp4', '']) expect(inertType(t), t).toBe(t);
  });
  it('links out, never to a path on this site', () => {
    for (const h of ['https://example.com/a', 'mailto:a@b.co', '#top']) expect(webHref(h)).toBe(h);
    for (const h of ['/panel', '/account', 'account/sign-out', '//evil.example', 'javascript:alert(1)', 'data:text/html,x', '', undefined]) expect(webHref(h)).toBeUndefined();
  });
});

describe('while the cloud computer hasn’t answered', () => {
  const o = { on: true, there: false, conn: 'connecting', asleep: false, late: false, veryLate: false };
  it('says opening, or waking for one that was asleep, and gives that one longer before it failed', () => {
    expect(comingUp(o)).toBe('opening');
    expect(comingUp({ ...o, late: true })).toBe('failed');
    expect(comingUp({ ...o, asleep: true })).toBe('waking');
    expect(comingUp({ ...o, asleep: true, late: true })).toBe('waking');
    expect(comingUp({ ...o, asleep: true, late: true, veryLate: true })).toBe('failed');
  });
  it('leaves the window alone once it answered, off the cloud, and for a refusal the window explains', () => {
    for (const x of [{ there: true }, { on: false }, { conn: 'unauthorized' }, { conn: 'incompatible' }]) expect(comingUp({ ...o, late: true, ...x })).toBeNull();
  });
});

describe('a new company is asked to invite its people', () => {
  it('only its manager, only while nobody else is on it or invited, and only with room', () => {
    expect(asksToInvite({ role: 'admin', used: 1, seats: 5 })).toBe(true);
    expect(asksToInvite({ role: 'member', used: 1, seats: 5 })).toBe(false);
    expect(asksToInvite({ role: 'admin', used: 2, seats: 5 })).toBe(false);
    expect(asksToInvite({ role: 'admin', used: 1, seats: 1 })).toBe(false);
    expect(asksToInvite({ role: 'admin', used: 1, seats: 5, status: 'ended' })).toBe(false);
  });
});
