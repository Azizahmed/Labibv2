import { describe, expect, test } from 'vitest';
import type { CloudAccountView } from '@appubot/protocol';
import {
  CONFIRM_WAIT_MS, checkoutFromParams, cloudErrorKey, isEmail, lookAgainMs, pairedWith, pairInfoOf, pathOf, payingAfter, payingIsOver, signedInFromParams, startScreen, startSpots, stepsDone,
  type Paying, type StartFacts,
} from './cloudStart';
import type { Computer } from './computers';
import { en } from './strings';

const NOW = 1_800_000_000_000;
const account = (o: object = {}) => ({ id: 'acc_1', email: 'you@example.com', createdAt: 1, signupsOpen: true, emailVerified: true, teams: [], ...o });
const view = (o: object = {}): CloudAccountView => ({ signedIn: true, paired: false, account: account(), computer: { state: 'none', noticeSeq: 0 }, teams: [], ...o }) as unknown as CloudAccountView;
const live = { account: account({ plan: 'starter', subscription: { status: 'active' } }), computer: { state: 'running', noticeSeq: 0, computer: { publicUrl: 'https://c1.c.labib.bot' } } };
const team = (id: string, state = 'running') => ({ team: { id, name: `Team ${id}`, role: 'member', subscription: { status: 'active', plan: 'team' } }, paired: false, computer: { state, noticeSeq: 0, computer: { publicUrl: `https://${id}.c.labib.bot` } } });
const paying = (o: Partial<Paying> = {}): Paying => ({ order: 'ord_1', openedAt: NOW, ...o });
const at = (o: Partial<StartFacts>) => startScreen({ signedIn: true, view: view(), paying: null, now: NOW, ...o });

describe('what the start screen shows', () => {
  test('follows a person from nothing to their computer', () => {
    expect(at({ signedIn: false, view: null })).toEqual({ kind: 'sign-in' });
    expect(at({ view: null })).toEqual({ kind: 'wait' });
    expect(at({ view: { signedIn: true, paired: false, error: 'network' } as CloudAccountView })).toEqual({ kind: 'error' });
    expect(at({})).toMatchObject({ kind: 'plans', soldOut: false });
    expect(at({ paying: paying({ back: 'success', backAt: NOW }) })).toEqual({ kind: 'confirming' });
    expect(at({ view: view({ account: account({ plan: 'starter', subscription: { status: 'active' } }), computer: { state: 'provisioning', noticeSeq: 0 } }) })).toEqual({ kind: 'setting-up' });
    expect(at({ view: view(live) })).toEqual({ kind: 'open' });
  });

  test('a closed or refused payment page leaves the plans, and an unconfirmed one is waited for an hour', () => {
    for (const p of [paying(), paying({ back: 'failure', backAt: NOW }), paying({ back: 'refunded', backAt: NOW })]) expect(at({ paying: p }).kind).toBe('plans');
    const p = paying({ back: 'success', backAt: NOW });
    expect(at({ paying: p, now: NOW + CONFIRM_WAIT_MS - 1 }).kind).toBe('confirming');
    expect(at({ paying: p, now: NOW + CONFIRM_WAIT_MS }).kind).toBe('plans');
  });

  test('asks which computer when there are several, and opens the one picked', () => {
    const v = view({ ...live, teams: [team('t1'), team('t2', 'none')] });
    expect(startSpots(v)).toEqual([{}, { team: 't1', name: 'Team t1' }]);
    expect(at({ view: v }).kind).toBe('choose');
    expect(at({ view: v, chosen: '' })).toEqual({ kind: 'open' });
    expect(at({ view: v, chosen: 't1' })).toEqual({ kind: 'open', team: 't1' });
    // one that can't be opened any more is asked about again
    expect(at({ view: v, chosen: 't2' }).kind).toBe('choose');
  });

  test('never opens the empty cloud computer of a Labib that works on a computer of theirs', () => {
    const v = view({ ...live, account: account({ plan: 'starter', subscription: { status: 'active' }, home: { where: 'computer', name: 'Sara’s Mac' } }) });
    expect(startSpots(v)).toEqual([]);
    expect(at({ view: v })).toEqual({ kind: 'on-computer', name: 'Sara’s Mac' });
  });

  test('an invitation comes before the plans, until it is put aside', () => {
    const v = view({ account: account({ invites: [{ id: 'i1', teamId: 't1', teamName: 'Acme', role: 'member', expiresAt: NOW }] }) });
    expect(at({ view: v }).kind).toBe('invited');
    expect(at({ view: v, notNow: true }).kind).toBe('plans');
  });

  test('a company plan being set up is not the plans again', () => {
    expect(at({ view: view({ teams: [team('t9', 'provisioning')] }) })).toEqual({ kind: 'setting-up' });
  });

  test('counts the steps', () => {
    expect([{ kind: 'confirming' }, { kind: 'setting-up' }, { kind: 'open' }].map((s) => stepsDone(s as never))).toEqual([0, 1, 2]);
  });
});

describe('reading the account again', () => {
  test('often while a computer is made, less after a while, and not when nothing is on its way', () => {
    expect(lookAgainMs({ kind: 'setting-up' }, paying(), NOW + 1000)).toBe(4_000);
    expect(lookAgainMs({ kind: 'setting-up' }, null, NOW)).toBe(10_000);
    expect(lookAgainMs({ kind: 'confirming' }, paying({ back: 'success', backAt: NOW }), NOW + 10 * 60_000)).toBe(10_000);
    expect(lookAgainMs({ kind: 'plans', soldOut: false }, null, NOW)).toBeNull();
    // paid on the page, and never came back here
    expect(lookAgainMs({ kind: 'plans', soldOut: false }, paying(), NOW + 60_000)).toBe(8_000);
    expect(lookAgainMs({ kind: 'plans', soldOut: false }, paying(), NOW + 16 * 60_000)).toBeNull();
    expect(lookAgainMs({ kind: 'plans', soldOut: false }, paying({ back: 'failure' }), NOW)).toBeNull();
  });

  test('a payment is over once its plan is there, or a team more is', () => {
    expect(payingIsOver(view(), paying(), NOW)).toBe(false);
    expect(payingIsOver(view(live), paying(), NOW)).toBe(true);
    expect(payingIsOver(view({ teams: [team('t1')] }), paying({ teams: ['t1'] }), NOW)).toBe(false);
    expect(payingIsOver(view({ teams: [team('t1'), team('t2', 'provisioning')] }), paying({ teams: ['t1'] }), NOW)).toBe(true);
    expect(payingIsOver(view(), paying(), NOW + CONFIRM_WAIT_MS + 1)).toBe(true);
  });
});

describe('what the browser brings back', () => {
  test('a sign-in only whole, a payment only of the known kinds', () => {
    expect(signedInFromParams({ code: 'c'.repeat(32), state: 's'.repeat(16) })).toEqual({ code: 'c'.repeat(32), state: 's'.repeat(16) });
    for (const q of [{}, { code: 'c'.repeat(32) }, { code: 'short', state: 's'.repeat(16) }, { code: 'c'.repeat(32), state: 's'.repeat(16), error: 'denied' }, { code: '../../x?y=1&zzzzzzzzz', state: 's'.repeat(16) }]) expect(signedInFromParams(q)).toBeNull();
    expect(checkoutFromParams({ status: 'success', order: 'ord_a1' })).toEqual({ status: 'success', order: 'ord_a1' });
    for (const q of [{}, { status: 'paid', order: 'ord_a1' }, { status: 'success', order: 'x' }]) expect(checkoutFromParams(q)).toBeNull();
  });

  test('a link about another payment changes nothing', () => {
    expect(payingAfter(paying(), { status: 'success', order: 'ord_2' }, NOW)).toEqual(paying());
    expect(payingAfter(null, { status: 'success', order: 'ord_2' }, NOW)).toBeNull();
    expect(payingAfter(paying(), { status: 'failure', order: 'ord_1' }, NOW + 5)).toEqual(paying({ back: 'failure', backAt: NOW + 5 }));
  });
});

describe('the computer', () => {
  test('pairs under this phone’s own id, and finds the pairing it has', () => {
    expect(pairInfoOf({ hosts: ['c1.labib.bot'], port: 443, code: '123456', hostName: 'Labib', key: 'K' }, 'dev_1')).toEqual({ hosts: ['c1.labib.bot'], port: 443, code: '123456', hostName: 'Labib', connectKey: 'K', deviceId: 'dev_1' });
    const c = (id: string, host: string): Computer => ({ id, name: id, hosts: [host], port: 443, connectKey: 'K', deviceId: 'd', role: 'owner', pairedAt: 1 }) as unknown as Computer;
    const mine = [c('a', 'other.c.labib.bot'), c('b', 'c1.c.labib.bot')];
    expect(pairedWith(view(live), undefined, mine)?.id).toBe('b');
    expect(pairedWith(view({ ...live, teams: [team('other')] }), 'other', mine)?.id).toBe('a');
    expect(pairedWith(view(), undefined, mine)).toBeUndefined();
    expect(pairedWith(null, undefined, mine)).toBeUndefined();
  });
});

test('every refusal has its words, and an unknown one too', () => {
  const codes = ['network', 'timeout', 'rate_limited', 'signups_closed', 'provider_error', 'conflict', 'on_hold', 'suspended', 'not_ready', 'unauthorized', 'invite_invalid', 'stale', 'limit', 'unreachable', 'bad_code', 'what_is_this'];
  for (const code of codes) expect(en[cloudErrorKey({ code })]).toBeTruthy();
  expect(cloudErrorKey({ code: 'bad_request', reason: 'expired' })).toBe('start.err.code');
  expect(cloudErrorKey(undefined)).toBe('start.err.generic');
});

test('an email that can be written to', () => {
  for (const ok of ['a@b.co', 'sara+x@mail.example.com']) expect(isEmail(ok)).toBe(true);
  for (const no of ['', 'a', 'a@b', 'a b@c.com', 'a@b.c', 'a@b.com,c@d.com']) expect(isEmail(no)).toBe(false);
  expect([pathOf('new'), pathOf('existing'), pathOf('x'), pathOf(undefined)]).toEqual(['new', 'existing', null, null]);
});
