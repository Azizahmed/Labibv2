/**
 * A big account on a slow link, as the phone's own connection to a computer (platform/link.ts) sees it: after a drop it
 * looks for a route again every few seconds while it isn't connected, and must not start a hello over that is on its way.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RelaySession } from '@appubot/client';
import { ComputerLink } from '../platform/link';
import type { Computer } from './computers';
import type { RouteDeps } from './route';

interface Sock { heardAt: number; readyState: number; closed: boolean; onopen: (() => void) | null; onmessage: ((e: { data: string }) => void) | null; onerror: null; onclose: ((e: { code: number; reason: string }) => void) | null; send(): void; close(): void }

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

const HELLO = JSON.stringify({ type: 'hello', ok: true, snapshot: {}, deviceId: 'd', role: 'full', serverVersion: '1', seq: 1 });

async function connected() {
  const socks: Sock[] = [];
  const session = { openSocket: () => {
    const s: Sock = { heardAt: 0, readyState: 1, closed: false, onopen: null, onmessage: null, onerror: null, onclose: null, send: () => undefined, close() { this.closed = true; } };
    socks.push(s);
    return s;
  } } as unknown as RelaySession;
  const deps: RouteDeps = { direct: () => session, relay: () => session, cloud: () => session, plainFetch: fetch, probe: async () => ({ host: '192.168.1.5', baseUrl: 'http://192.168.1.5:7890' }) };
  let hellos = 0;
  const computer = { id: 'c', name: 'pc', hosts: ['192.168.1.5'], port: 7890, connectKey: 'A'.repeat(43) } as unknown as Computer;
  const link = new ComputerLink(computer, 'tok', { id: 'd', name: 'n', platform: 'android', appVersion: '1' }, { onConn: () => undefined, onEvent: () => undefined, onHello: () => { hellos += 1; }, onHost: () => undefined }, deps);
  await link.start();
  socks[0]!.onmessage!({ data: HELLO });
  // the line drops, and the client tries again within a moment
  socks[0]!.onclose!({ code: 1006, reason: '' });
  await vi.advanceTimersByTimeAsync(4000);
  expect(socks).toHaveLength(2);
  return { link, socks, hellos: () => hellos };
}

describe('coming back to a big account on a slow link', () => {
  it('the same socket is kept while its answer arrives, also when the app comes to the front or the person taps Retry', async () => {
    const { link, socks, hellos } = await connected();
    for (let i = 0; i < 20; i++) {
      socks[1]!.heardAt = Date.now();
      if (i === 5) link.setForeground(true);
      if (i === 8) link.retryNow();
      await vi.advanceTimersByTimeAsync(3000);
    }
    expect(socks).toHaveLength(2);
    socks[1]!.onmessage!({ data: HELLO });
    expect(hellos()).toBe(2);
    link.stop();
  });

  it('a computer that says nothing is still looked for again within a few seconds', async () => {
    const { link, socks } = await connected();
    await vi.advanceTimersByTimeAsync(6000);
    expect(socks.length).toBeGreaterThan(2);
    link.stop();
  });
});
