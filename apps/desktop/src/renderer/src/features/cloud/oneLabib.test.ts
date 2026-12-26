/** One Labib on the person's computers, as the window shows it (docs/SYNC-PLAN.md, Phase 5). */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SyncStatus } from '@appubot/protocol';

(globalThis as { document?: unknown }).document ??= { visibilityState: 'visible', hasFocus: () => true, addEventListener() {}, removeEventListener() {} };
const mac = vi.hoisted(() => ({ status: { on: true, one: false } as unknown, handler: null as null | ((event: string, payload: unknown) => void) }));
vi.mock('../../lib/native', () => ({ native: () => ({ version: 'test' }) }));
vi.mock('../../lib/macName', () => ({ macName: () => 'Test Mac' }));
vi.mock('../../lib/gateway', async (orig) => {
  const real = await orig<typeof import('../../lib/gateway')>();
  return {
    ...real,
    localGateway: () => ({ state: 'connected', snapshot: null, call: async (m: string) => (m === 'sync.status' ? mac.status : {}), close() {}, connect() {}, onAny: (h: typeof mac.handler) => { mac.handler = h; return () => { mac.handler = null; }; } }),
  };
});
vi.mock('./cloudAccount', async (orig) => {
  const real = await orig<typeof import('./cloudAccount')>();
  return { ...real, cloudConnection: async () => ({ publicUrl: 'https://x.example', token: 't', key: 'k', deviceId: 'd', hostName: 'Cloud' }), loadCloud: async () => real.useCloud.getState().view, pairCloud: async () => true };
});

import { setLocale } from '@appubot/chat-core';
import { setState } from '../../lib/store';
import type { GatewayLike } from '../../lib/gateway';
import { moveTargets } from '../bots/MoveBotDialog';
import { mergeNotice } from './OneLabibNotice';
import { useCloud } from './cloudAccount';
import { reopenLastComputer, setCloudClientFactory, useCloudLink } from './cloudClient';
import { runsWords, sameAsHere, syncStatusNow, useSync, watchSync } from './oneLabib';

const one = (extra: Partial<SyncStatus> = {}): SyncStatus => ({ on: true, one: true, ...extra });
afterEach(() => { useSync.setState({ status: null }); setCloudClientFactory(null); });

describe('one Labib in the window', () => {
  it('follows this computer’s own status, whichever computer is on screen', async () => {
    const off = watchSync();
    await vi.waitFor(() => expect(useSync.getState().status).toEqual({ on: true, one: false }));
    mac.handler!('sync.updated', one());
    expect(useSync.getState().status).toEqual(one());
    off();
    expect(mac.handler).toBeNull();
  });

  it('says where the agents run now, and nothing while it isn’t one or isn’t known', () => {
    setLocale('en');
    expect(runsWords(one({ runs: { where: 'computer', here: true, name: 'PC' } }))).toBe('Your agents run on this computer now');
    expect(runsWords(one({ runs: { where: 'cloud', here: false } }))).toBe('Your agents run in the cloud now');
    expect(runsWords(one({ runs: { where: 'computer', here: false, name: 'iMac' } }))).toBe('Your agents run on iMac now');
    expect(runsWords(one())).toBe('');
    expect(runsWords({ on: true, one: false, runs: { where: 'cloud', here: false } })).toBe('');
    expect(runsWords(null)).toBe('');
  });

  it('is no place to go to, copy or move to, unless the person works only in the cloud; a team’s computer stays one', () => {
    expect(sameAsHere(one(), false)).toBe(true);
    expect(sameAsHere(one(), true)).toBe(false);
    expect(sameAsHere({ on: true, one: false }, false)).toBe(false);
    const view = { paired: true, teams: [{ team: { id: 'acme', name: 'Acme' } }] };
    expect(moveTargets('local', view).map((x) => x.key)).toEqual(['cloud', 'cloud:acme']);
    expect(moveTargets('local', view, true).map((x) => x.key)).toEqual(['cloud:acme']);
    expect(moveTargets('cloud', view, true).map((x) => x.key)).toEqual(['cloud:acme']);
  });

  it('tells once what became of this computer’s agents', () => {
    const backup = { path: '/b', agents: 2, groups: 0 };
    expect(mergeNotice(one({ merged: { at: 1, kept: 'cloud', backup } }))).toMatchObject({ backup: true });
    expect(mergeNotice(one({ merged: { at: 1, kept: 'cloud' } }))).toMatchObject({ backup: false });
    expect(mergeNotice(one({ merged: { at: 1, kept: 'computer' } }))).toMatchObject({ backup: false });
    expect(mergeNotice(one({ merged: { at: 1, kept: 'cloud', backup, seen: true } }))).toBeNull();
    expect(mergeNotice(one({ merged: { at: 1, kept: 'both' } }))).toBeNull();
    expect(mergeNotice(one())).toBeNull();
  });

  it('opens on this computer once sync is on, before the first merge too', async () => {
    const now = Date.now();
    useCloud.setState({
      supported: true,
      view: {
        signedIn: true, paired: true,
        account: { id: 'acc', email: 'a@b.co', createdAt: 0, signupsOpen: true, subscription: { status: 'active', plan: 'pro', interval: 'monthly', periodStart: now, periodEnd: now + 1e9, cancelAtPeriodEnd: false } },
        computer: { state: 'running', noticeSeq: 0, computer: { id: 'i1', region: 'us', publicUrl: 'https://x.example', hostName: 'Cloud', recentWakes: [] } },
      } as never,
    });
    setState({ hydrated: true, conn: 'connected' });
    const made = vi.fn(() => ({ state: 'idle', snapshot: null, onAny: () => () => {}, onState: () => () => {}, connect() {}, close() {}, call: async () => ({}) }) as unknown as GatewayLike);
    setCloudClientFactory(made);
    expect(await syncStatusNow()).toEqual({ on: true, one: false });
    await reopenLastComputer();
    expect(useCloudLink.getState()).toMatchObject({ computer: 'local', placing: false });
    expect(made).not.toHaveBeenCalled();
  });
});
