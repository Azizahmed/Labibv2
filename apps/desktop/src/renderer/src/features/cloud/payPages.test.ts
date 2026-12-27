// @vitest-environment happy-dom
/**
 * LABIB: a payment page opens once. On a computer its core opens it before it answers (`services/cloudAccount.ts`), so
 * the window opens nothing; in the web version there is no such core, so the page goes there itself.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CloudAccountView } from '@appubot/protocol';

const PAGE = 'https://pay.example.test/p';
const opened: string[] = [];
const went: string[] = [];

/** the window's cloud actions, as the desktop app's or the web version's */
async function windowOf(web: boolean) {
  vi.resetModules();
  opened.length = 0; went.length = 0;
  vi.doMock('../../lib/platform', async (orig) => ({ ...await orig<object>(), IS_WEB: web }));
  vi.doMock('../../lib/native', async (orig) => ({ ...await orig<object>(), native: () => ({ openExternal: async (url: string) => { opened.push(url); } }) }));
  vi.doMock('../../lib/gateway', async (orig) => ({
    ...await orig<object>(),
    localGateway: () => ({ call: async (method: string) => (method === 'cloudAccount.portal' || method === 'cloudAccount.accountPage' ? { url: PAGE, expiresAt: 0 } : { checkoutUrl: PAGE, sessionId: 's' }), onAny: () => () => undefined }),
  }));
  vi.stubGlobal('location', { assign: (url: string) => { went.push(url); } });
  const m = await import('./cloudAccount');
  m.useCloud.setState({ view: { signedIn: true, paired: false } as CloudAccountView, supported: true, busy: {} });
  return m;
}

afterEach(() => { vi.unstubAllGlobals(); vi.doUnmock('../../lib/platform'); vi.doUnmock('../../lib/native'); vi.doUnmock('../../lib/gateway'); });

const PRESSES: [string, (m: Awaited<ReturnType<typeof windowOf>>) => Promise<unknown>][] = [
  ['buying a plan', (m) => m.buyCloud('starter', 'monthly')],
  ['buying photos', (m) => m.buyExtra('photos')],
  ['buying an hour of voice', (m) => m.buyExtra('voice')],
  ['starting a team again', (m) => m.startTeamAgain('team_acme')],
  ['managing billing', (m) => m.openBilling()],
  ['managing a team’s billing', (m) => m.openBilling('team_acme')],
  ['deleting the account', (m) => m.openDeleteAccount()],
];

describe('a page of the account opens once', () => {
  it.each(PRESSES)('%s: the desktop window opens nothing itself', async (_what, press) => {
    await press(await windowOf(false));
    expect([...opened, ...went]).toEqual([]);
  });

  it.each(PRESSES)('%s: the web version goes there', async (_what, press) => {
    await press(await windowOf(true));
    expect([...opened, ...went]).toEqual([PAGE]);
  });
});
