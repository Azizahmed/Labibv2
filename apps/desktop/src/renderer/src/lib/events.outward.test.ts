/**
 * LABIB: on `hello` the window asks the computer what is counting down (`outward.list`) and shows it again. The answer
 * comes over the wire from a computer of any version, unchecked by a packaged core: one without the list of holds threw
 * "items is not iterable" inside the promise, past its rejection handler, as an unhandled rejection (it ended the
 * desktop's test run with exit 1, through cloudClient.switch.test.ts's client that answers {} to everything).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Snapshot } from '@appubot/protocol';
import { netHoldOn, outwardNoticeId } from '@labib/ui/notices';

vi.mock('./native', () => ({ native: () => ({ version: '1' }) }));
vi.mock('./platform', () => ({ MACHINE: 'Mac' }));

let answer: (method: string) => unknown = () => ({});
vi.mock('./gateway', async (orig) => ({
  ...(await orig<typeof import('./gateway')>()),
  rpc: async (method: string) => answer(method),
}));

const snapshot = {
  bots: [], threads: [], providers: [], pendingPermissions: [], devices: [], routines: [], channels: [], skills: [], computer: null, settings: {}, system: {},
} as unknown as Snapshot;
const hold = { id: 'h1', threadId: 't1', botId: 'b1', kind: 'send', tools: ['gmail_send'], labels: ['Gmail · send email'], createdAt: 1, delayMs: 8000, leftMs: 3000 };

const unhandled: unknown[] = [];
const onUnhandled = (e: unknown): void => { unhandled.push(e); };
/** long enough for the hello's own promise chain, and for Node to report a rejection nobody handled */
const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 20));

beforeEach(() => { unhandled.length = 0; process.on('unhandledRejection', onUnhandled); });
afterEach(() => { process.off('unhandledRejection', onUnhandled); });

describe('what is counting down, asked on hello', () => {
  it('shows nothing and throws nothing when the computer answers without a list of holds', async () => {
    const { getState, setState } = await import('./store');
    const { applyEvent } = await import('./events');
    for (const odd of [{}, null, { items: null }, { items: 'none' }, 'ok']) {
      setState({ toasts: [] });
      answer = () => odd;
      applyEvent('hello', snapshot);
      await settle();
      expect(unhandled, JSON.stringify(odd)).toEqual([]);
      expect(getState().toasts).toEqual([]);
      expect(netHoldOn()).toBe(false);
    }
  });

  it('shows again the holds that fit the protocol, with the network hold as the computer says it', async () => {
    const { getState, setState } = await import('./store');
    const { applyEvent } = await import('./events');
    setState({ toasts: [] });
    answer = (method) => (method === 'outward.list' ? { items: [hold, { id: 'broken' }], netHold: true } : {});
    applyEvent('hello', snapshot);
    await settle();
    expect(unhandled).toEqual([]);
    expect(getState().toasts.map((t) => t.id)).toEqual([outwardNoticeId('h1')]);
    expect(netHoldOn()).toBe(true);
  });

  it('leaves a computer that has no such method alone', async () => {
    const { getState, setState } = await import('./store');
    const { applyEvent } = await import('./events');
    setState({ toasts: [] });
    answer = () => { throw new Error('unknown_method'); };
    applyEvent('hello', snapshot);
    await settle();
    expect(unhandled).toEqual([]);
    expect(getState().toasts).toEqual([]);
  });
});
