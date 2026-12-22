/** LABIB: the home in the window (docs/HOME-DESIGN.md, "The window"): where it goes, what it may only read, which line shows. */
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { CloudAccountView, StorageSummary, SyncStatus } from '@appubot/protocol';
import { TRANSLATIONS, addTranslations, cloudOnlyInEffect, cloudOnlyOffered, launchComputer, listsThisComputer, setLocale } from '@appubot/chat-core';
import { dateWords } from '@labib/ui/accountPages';
import { installTranslations } from '@labib/ui/i18n';
import { mergeNotice } from './OneLabibNotice';
import { cloudOutOfReach, copyOnly, dataBytes, homeAccountLine, homeFollow, homeInCloud, homeMemo, moveLine, needsSignIn, planFitWords, refusedLine, seenHome, tooBigLeft, tooBigWords, type HomeMemo } from './homeView';

const NOW = Date.now();
const DAY = 86_400_000;
const view = (o: { status?: 'active' | 'on_hold' | 'past_due'; state?: 'running' | 'asleep' | 'on-hold' | 'export-only' } = {}): CloudAccountView => ({
  signedIn: true, paired: true,
  account: { id: 'acc', email: 'a@b.co', createdAt: 0, signupsOpen: true, subscription: { status: o.status ?? 'active', plan: 'pro', interval: 'monthly', periodStart: NOW - DAY, periodEnd: NOW + DAY, cancelAtPeriodEnd: false } },
  computer: { state: o.state ?? 'running', noticeSeq: 0, computer: { id: 'i1', region: 'us', publicUrl: 'https://x.example', hostName: 'Cloud', recentWakes: [] } },
}) as CloudAccountView;
const st = (extra: Partial<SyncStatus> = {}): SyncStatus => ({ on: true, one: true, ...extra });
const inCloud = st({ home: { where: 'cloud', here: false } });
const here = st({ home: { where: 'computer', here: true } });

beforeAll(() => { installTranslations(); addTranslations(TRANSLATIONS); });
afterEach(() => setLocale('en'));

describe('where the window belongs', () => {
  it('is the cloud computer while the home is there and the plan works, a failed payment’s days too', () => {
    expect(homeInCloud(inCloud, view())).toBe(true);
    expect(homeInCloud(inCloud, view({ status: 'past_due' }))).toBe(true);
    expect(homeInCloud(inCloud, view({ state: 'asleep' }))).toBe(true);
    expect(homeInCloud(inCloud, view({ status: 'on_hold' }))).toBe(false);
    expect(homeInCloud(inCloud, view({ state: 'export-only' }))).toBe(false);
    expect(homeInCloud(inCloud, null)).toBe(false);
    expect(homeInCloud(here, view())).toBe(false);
    expect(homeInCloud(st(), view())).toBe(false);
  });

  it('opens there at launch whatever was used last, and leaves this computer out of the switcher', () => {
    const usable = [{}, { team: 'acme' }];
    expect(launchComputer('cloud:acme', { chosen: false, usable, home: 'cloud' })).toEqual({});
    expect(launchComputer('local', { chosen: false, usable, home: 'cloud' })).toEqual({});
    // the home back on this computer: never their own cloud computer
    expect(launchComputer('cloud', { chosen: false, usable, home: 'computer' })).toEqual({ team: 'acme' });
    expect(launchComputer('local', { chosen: false, usable: [{}], home: 'computer' })).toBeNull();
    // no home: as before
    expect(launchComputer('cloud:acme', { chosen: false, usable })).toEqual({ team: 'acme' });
    expect(listsThisComputer({ inEffect: false, onThis: false, late: true, homeCloud: true })).toBe(false);
    expect(listsThisComputer({ inEffect: false, onThis: true, late: false, homeCloud: true })).toBe(true);
    expect(listsThisComputer({ inEffect: false, onThis: false, late: false })).toBe(true);
  });

  it('“Only in the cloud” has no effect and isn’t offered once there is a home', () => {
    const s = { chosen: true, usable: [{}] };
    for (const home of ['cloud', 'computer'] as const) {
      expect(cloudOnlyInEffect({ ...s, home })).toBe(false);
      expect(cloudOnlyOffered({ ...s, home })).toBe(false);
    }
    expect(cloudOnlyInEffect(s)).toBe(true);
    expect(cloudOnlyOffered(s)).toBe(true);
  });

  it('goes over by itself when the home gets to the cloud, and back when it comes back', () => {
    const local = { computer: 'local' as const };
    const cloud = { computer: 'cloud' as const };
    const before = seenHome(here, view());
    expect(homeFollow(before, seenHome(inCloud, view()), local)).toBe('cloud');
    expect(homeFollow(null, seenHome(inCloud, view()), local)).toBe('cloud');
    expect(homeFollow(null, seenHome(inCloud, view()), { computer: 'cloud', team: 'acme' })).toBeNull();
    // already seen there: the person reading the copy is not thrown back
    expect(homeFollow(seenHome(inCloud, view()), seenHome(inCloud, view()), local)).toBeNull();
    expect(homeFollow(seenHome(inCloud, view()), seenHome(here, view()), cloud)).toBe('local');
    expect(homeFollow(seenHome(inCloud, view()), seenHome(here, view()), { computer: 'cloud', team: 'acme' })).toBeNull();
    // the plan ended, nothing moved yet: the window stays where it is
    expect(homeFollow(seenHome(inCloud, view()), seenHome(inCloud, view({ state: 'export-only' })), cloud)).toBeNull();
    expect(homeFollow(null, seenHome(here, view()), cloud)).toBeNull();
  });

  it('shows this computer’s data to read only while Labib works elsewhere', () => {
    expect(copyOnly(inCloud, 'local')).toBe(true);
    expect(copyOnly(inCloud, 'cloud')).toBe(false);
    expect(copyOnly(st({ home: { where: 'computer', here: false, name: 'iMac' } }), 'local')).toBe(true);
    expect(copyOnly(here, 'local')).toBe(false);
    expect(copyOnly(st(), 'local')).toBe(false);
    expect(copyOnly(null, 'local')).toBe(false);
  });

  it('counts the cloud out of reach while it doesn’t answer, not while its socket rests', () => {
    expect(cloudOutOfReach({ conn: 'reconnecting', ready: true })).toBe(true);
    expect(cloudOutOfReach({ conn: 'connecting', ready: false })).toBe(true);
    expect(cloudOutOfReach({ conn: 'unauthorized', ready: false })).toBe(true);
    expect(cloudOutOfReach({ conn: 'closed', ready: false })).toBe(true);
    expect(cloudOutOfReach({ conn: 'closed', ready: true })).toBe(false);
    expect(cloudOutOfReach({ conn: 'idle', ready: false })).toBe(false);
    expect(cloudOutOfReach({ conn: 'connected', ready: true })).toBe(false);
  });
});

describe('Settings › Account', () => {
  it('says in one line where Labib works and when the last copy came', () => {
    setLocale('en');
    expect(homeAccountLine(st())).toBe('');
    expect(homeAccountLine(st({ home: { where: 'cloud', here: false } }))).toMatch(/^Labib works in the cloud\. A copy comes to this /);
    expect(homeAccountLine(st({ home: { where: 'cloud', here: false }, lastAt: Date.UTC(2026, 11, 21) }))).toContain(dateWords(Date.UTC(2026, 11, 21)));
    // the plan stopped: it doesn't work in the cloud any more
    expect(homeAccountLine(st({ home: { where: 'cloud', here: false } }), false)).toMatch(/^Bringing everything back/);
    expect(homeAccountLine(here)).toMatch(/^Labib works on this /);
    expect(homeAccountLine(st({ home: { where: 'computer', here: false, name: 'iMac' } }))).toContain('iMac');
  });
});

it('what can’t start here says why: a move, or that Labib works elsewhere', () => {
  setLocale('en');
  expect(refusedLine(inCloud)).toMatch(/somewhere else/);
  expect(refusedLine(st({ move: { to: 'computer', step: 'copying' } }))).toMatch(/^Labib is moving/);
  expect(refusedLine(st({ home: { where: 'computer', here: false }, move: { to: 'computer', step: 'ask' } }))).toMatch(/somewhere else/);
});

describe('files too big to copy', () => {
  const big = (count: number, names: string[] = ['a.mov']) => st({ tooBig: { count, names, limit: 256 * 2 ** 20 } });

  it('are one line with their names, and how many more there are', () => {
    setLocale('en');
    expect(tooBigWords(st())).toEqual([]);
    expect(tooBigWords(big(0, []))).toEqual([]);
    expect(tooBigWords(big(1))[0]).toMatchObject({ names: ['a.mov'], more: '', text: expect.stringMatching(/^1 file is too big to copy \(over .*256 MB.*\) and stays on this /) });
    expect(tooBigWords(big(5, ['a.mov', 'b.mov']))[0]).toMatchObject({ more: 'and 3 more', text: expect.stringContaining('5 files are') });
  });

  it('that only the cloud has are said to be there, and to be downloaded before it is deleted', () => {
    setLocale('en');
    const away = (where: 'cloud' | 'computer') => st({ home: { where, here: where === 'computer' }, tooBig: { count: 3, names: ['a.mov', 'a.mov', 'b.mov'], limit: 256 * 2 ** 20, away: { count: 2, names: ['a.mov', 'b.mov'] } } });
    const [here, there, ...none] = tooBigWords(away('cloud'));
    expect(none).toEqual([]);
    expect(here).toMatchObject({ names: ['a.mov'], text: expect.stringMatching(/^1 file .* stays on this /) });
    expect(there).toMatchObject({ names: ['a.mov', 'b.mov'], text: expect.stringMatching(/^2 files .* stay in the cloud\.$/) });
    expect(tooBigWords(away('computer'), true)[1]!.text).toMatch(/^2 files .*Download them from Settings › Billing/);
    expect(tooBigLeft(away('computer'), true)).toBe(tooBigWords(away('computer'), true)[1]!.text);
    // deleted: nothing left to say about them
    expect(tooBigWords(away('computer'))).toHaveLength(1);
    expect(tooBigLeft(away('computer'), false)).toBe('');
    expect(tooBigLeft(big(1), true)).toBe('');
  });

  it('are said in Arabic too', async () => {
    setLocale('ar');
    await new Promise((r) => setTimeout(r, 50));
    for (const n of [1, 2, 5, 40]) expect(tooBigWords(big(n))[0]!.text).not.toMatch(/too big/);
    expect(tooBigWords(big(2))[0]!.text).toContain('ملفان');
  });
});

describe('the card after both places’ agents stayed', () => {
  const merged = (changed?: NonNullable<SyncStatus['merged']>['changed']) => st({ merged: { at: 1, kept: 'both', ...(changed ? { changed } : {}) } });

  it('lists only what changed, a few names a line', () => {
    setLocale('en');
    expect(mergeNotice(merged())).toBeNull();
    expect(mergeNotice(merged({}))).toMatchObject({ body: 'Agents from both places are here.', lines: [] });
    const lines = mergeNotice(merged({ agents: [{ from: 'Scout', to: 'Scout 2' }], routines: ['a', 'b', 'c', 'd', 'e'], keys: [] }))!.lines!;
    expect(lines).toHaveLength(2);
    expect(lines[0]!.replace(/[\u2068\u2069]/g, '')).toBe('New names: Scout is now Scout 2.');
    expect(lines[1]!.replace(/[\u2068\u2069]/g, '')).toBe('Switched off, as the cloud already runs them: a, b, c, and 2 more.');
  });
});

describe('a move', () => {
  const up = (step: NonNullable<SyncStatus['move']>['step'], extra = {}) => st({ move: { to: 'cloud', step, ...extra } });
  const back = (step: NonNullable<SyncStatus['move']>['step'], extra = {}) => st({ home: { where: 'cloud', here: false }, move: { to: 'computer', step, ...extra } });

  it('is one line with how far it is', () => {
    setLocale('en');
    expect(moveLine(st())).toBeNull();
    expect(moveLine(up('copying'))?.text).toBe('Your agents are moving to the cloud. Keep working.');
    expect(moveLine(up('copying', { part: 0.428 }))?.text).toContain('42%');
    expect(moveLine(up('waiting'))?.text).toContain('once they finish');
    expect(moveLine(up('checking'))?.text).toContain('Checking');
    expect(moveLine(back('copying'))?.text).toMatch(/^Bringing everything back to this /);
    expect(moveLine(back('waiting'))?.text).toMatch(/^Bringing everything back/);
    expect(moveLine(up('copying'))?.action).toBeUndefined();
  });

  it('says it failed only when it has for a while, with Try again', () => {
    expect(moveLine(up('failed'))).toEqual(moveLine(up('copying')));
    expect(moveLine(up('failed'), { failedLong: true })).toMatchObject({ action: 'retry' });
    expect(moveLine(back('failed'), { failedLong: true })?.text).toContain('Nothing is lost');
  });

  it('says how much room is needed', () => {
    expect(moveLine(back('room', { needs: 3 * 2 ** 30 }))).toMatchObject({ action: 'retry', text: expect.stringContaining('3.0 GB') });
    expect(moveLine(up('room', { needs: 30 * 2 ** 30 }))).toMatchObject({ action: 'plans', text: expect.stringContaining('30 GB') });
  });

  it('asks once whether this computer is the home, until “not now”', () => {
    const asking = st({ home: { where: 'computer', here: false, name: 'iMac' }, move: { to: 'computer', step: 'ask' } });
    const line = moveLine(asking)!;
    expect(line.action).toBe('ask');
    expect(line.text).toMatch(/Labib’s home\?$/);
    expect(line.more).toContain('iMac');
    expect(moveLine(asking, { notNow: true })).toBeNull();
  });

  it('is said in Arabic too', async () => {
    setLocale('ar');
    await new Promise((r) => setTimeout(r, 50));
    for (const s of [up('copying'), up('waiting'), up('checking'), back('copying', { part: 0.5 }), up('room', { needs: 1 })]) expect(moveLine(s)!.text).toMatch(/[\u0600-\u06ff]/);
    expect(moveLine(back('failed'), { failedLong: true })!.text).toMatch(/[\u0600-\u06ff]/);
  });
});

describe('the card when a move ends', () => {
  const run = (...all: SyncStatus[]): HomeMemo | null => all.reduce<HomeMemo | null>((m, s) => homeMemo(m, s), null);
  const movingUp = st({ move: { to: 'cloud', step: 'copying' } });
  const movingBack = st({ home: { where: 'cloud', here: false }, move: { to: 'computer', step: 'copying' } });

  it('comes once the move up or back is over', () => {
    expect(run(movingUp)?.card).toBeUndefined();
    expect(run(movingUp, inCloud)?.card).toBe('cloud');
    expect(run(inCloud, movingBack, here)?.card).toBe('computer');
    // missed while Labib was shut: what was known before tells
    expect(run(st(), inCloud)?.card).toBe('cloud');
    expect(run(inCloud, here)?.card).toBe('computer');
  });

  it('stays until read, and doesn’t come for what was never a move here', () => {
    expect(run(movingUp, inCloud, inCloud)?.card).toBe('cloud');
    expect(run(inCloud, inCloud)?.card).toBeUndefined();
    expect(run(here, here)?.card).toBeUndefined();
    // another computer is the home
    expect(run(inCloud, st({ home: { where: 'computer', here: false } }))?.card).toBeUndefined();
    // a back move given up (they paid again): nothing to tell
    expect(run(inCloud, movingBack, inCloud)?.card).toBeUndefined();
    // a card no longer true goes
    expect(run(movingUp, inCloud, here)?.card).toBe('computer');
    // sync off (the web): nothing changes
    expect(homeMemo({ home: 'cloud', card: 'cloud' }, { on: false, one: false })).toEqual({ home: 'cloud', card: 'cloud' });
  });

  it('points at the sign-ins only when an agent there needs one', () => {
    const providers = [{ id: 'claude-code', auth: { state: 'logged_out' as const }, authStatus: 'unknown' as const }, { id: 'codex', auth: { state: 'logged_in' as const }, authStatus: 'authenticated' as const }] as never;
    expect(needsSignIn([{ providerId: 'codex' }], providers)).toBe(false);
    expect(needsSignIn([{ providerId: 'codex' }, { providerId: 'claude-code' }], providers)).toBe(true);
    expect(needsSignIn([], providers)).toBe(false);
  });
});

describe('before paying', () => {
  const GB = 2 ** 30;
  const plans = [{ id: 'starter', name: 'Starter', shape: { cpu: 2, memory: 4, disk: 12 } }, { id: 'pro', name: 'Pro', shape: { cpu: 4, memory: 8, disk: 20 } }, { id: 'max', name: 'Max', shape: { cpu: 4, memory: 16, disk: 40 } }] as never;

  it('counts what goes to the cloud', () => {
    const s = { items: [{ id: 'files', bytes: 1, path: '' }, { id: 'agents', bytes: 2, path: '' }, { id: 'logs', bytes: 100, path: '' }, { id: 'voice', bytes: 100, path: '' }], threads: { bytes: 4, path: '' }, caches: { bytes: 100, path: '' } } as unknown as StorageSummary;
    expect(dataBytes(s)).toBe(7);
  });

  it('says on each plan too small which one has room', () => {
    setLocale('en');
    const words = planFitWords(25 * GB, plans, (p) => p.name);
    expect(Object.keys(words)).toEqual(['starter', 'pro']);
    expect(words.pro).toContain('25 GB');
    expect(words.pro).toContain('Max has room');
    expect(planFitWords(GB, plans, (p) => p.name)).toEqual({});
    expect(planFitWords(99 * GB, plans, (p) => p.name).max).toContain('more than any plan holds');
  });
});
