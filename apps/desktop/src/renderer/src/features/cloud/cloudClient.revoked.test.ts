/**
 * LABIB: a cloud computer that refuses this Mac as revoked (it made room for another device, or the device was removed)
 * is paired with again, once: the stored link is forgotten, the Mac pairs anew and connects. A second refusal in the same
 * run is shown, not retried.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Snapshot } from '@appubot/protocol';

(globalThis as { document?: unknown }).document ??= { visibilityState: 'visible', hasFocus: () => true, addEventListener() {}, removeEventListener() {} };

const localCalls: { method: string; params: unknown }[] = [];
const { paired, forgot } = vi.hoisted(() => ({ paired: vi.fn(async () => true), forgot: vi.fn(async () => ({ ok: true as const })) }));

vi.mock('../../lib/native', () => ({ native: () => ({ version: 'test' }) }));
vi.mock('../../lib/macName', () => ({ macName: () => 'Test Mac' }));
vi.mock('../../lib/gateway', async (orig) => {
  const real = await orig<typeof import('../../lib/gateway')>();
  return {
    ...real,
    localGateway: () => ({
      state: 'connected',
      call: async (method: string, params: unknown) => { localCalls.push({ method, params }); return method === 'cloudAccount.cacheGet' ? null : {}; },
      close() {}, connect() {},
    }),
  };
});
vi.mock('./cloudAccount', async (orig) => {
  const real = await orig<typeof import('./cloudAccount')>();
  return {
    ...real,
    cloudConnection: async () => ({ publicUrl: 'https://x.agent37.app', token: 't', key: 'k', deviceId: 'd', hostName: 'Cloud' }),
    forgetCloudLink: forgot,
    loadCloud: async () => real.useCloud.getState().view,
    pairCloud: paired,
  };
});
vi.mock('./cloudView', async (orig) => {
  const real = await orig<typeof import('./cloudView')>();
  return { ...real, canWork: () => true, cloudPhase: () => 'running' };
});

import { setState } from '../../lib/store';
import { setCloudClientFactory, switchComputer, useCloudLink } from './cloudClient';
import { useCloud } from './cloudAccount';
import type { GatewayLike } from '../../lib/gateway';

/** a cloud client that refuses the Mac as `refusal` when told */
function fakeClient() {
  const states: ((s: string, err?: string) => void)[] = [];
  const snapshot = { bots: [], threads: [], providers: [], devices: [], settings: {}, computer: null, skills: [], routines: [], channels: [], system: {}, pendingPermissions: [] } as unknown as Snapshot;
  const client = {
    state: 'idle' as string, snapshot, refusal: null as 'unauthorized' | 'revoked' | null,
    onAny: () => () => {},
    onState: (fn: (s: string, err?: string) => void) => { states.push(fn); return () => {}; },
    connect() { this.state = 'connecting'; for (const f of states) f('connecting'); },
    refuse(why: 'unauthorized' | 'revoked') { this.refusal = why; this.state = 'unauthorized'; for (const f of states) f('unauthorized', 'This device was removed from Labib. Pair again.'); },
    close() { this.state = 'closed'; for (const f of states) f('closed'); },
    call: vi.fn(async () => ({ messages: [], hasMore: false })),
  };
  return client as unknown as GatewayLike & typeof client;
}

const flush = async () => { for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0)); };

beforeEach(() => {
  localCalls.length = 0;
  paired.mockClear();
  forgot.mockClear();
  useCloud.setState({ view: { signedIn: true, paired: true, computer: { state: 'running' } } as never, supported: true });
  setState({ hydrated: true, conn: 'connected', bots: [], threads: [], convo: {}, convoLru: [], selectedBotId: null, selectedThreadId: null, threadPick: {} });
});
afterEach(() => { setCloudClientFactory(null); });

describe('a cloud computer that refused this Mac as revoked', () => {
  it('forgets the link and connects again with a fresh client, once; the second refusal is left showing', async () => {
    const made: ReturnType<typeof fakeClient>[] = [];
    setCloudClientFactory(() => { const c = fakeClient(); made.push(c); return c; });
    await switchComputer('cloud');
    expect(made).toHaveLength(1);

    // a refusal for any other reason touches nothing
    made[0]!.refuse('unauthorized');
    await flush();
    expect(forgot).not.toHaveBeenCalled();

    // revoked: the link is forgotten and a new client is made (it pairs through `ensureClient` when the link is gone)
    made[0]!.refuse('revoked');
    await flush();
    expect(forgot).toHaveBeenCalledTimes(1);
    expect(made).toHaveLength(2);
    expect(useCloudLink.getState().error).toBeUndefined();

    // revoked again in the same run: not tried again, the error stays
    made[1]!.refuse('revoked');
    await flush();
    expect(forgot).toHaveBeenCalledTimes(1);
    expect(made).toHaveLength(2);
    expect(useCloudLink.getState().error).toMatch(/removed from Labib/);
  });
});
