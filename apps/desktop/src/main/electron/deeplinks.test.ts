import { resolve } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  ready: false,
  sent: [] as { channel: string; payload: unknown }[],
  cloudLinks: [] as string[],
  shown: 0,
  registered: [] as unknown[][],
}));

vi.mock('electron', () => ({
  app: {
    isReady: () => h.ready,
    on: () => undefined,
    whenReady: () => new Promise(() => undefined),
    setAsDefaultProtocolClient: (...args: unknown[]) => { h.registered.push(args); return true; },
  },
}));
vi.mock('./window', () => ({
  mainWindow: () => (h.ready ? { webContents: { isLoading: () => false, send: (channel: string, payload: unknown) => { h.sent.push({ channel, payload }); } } } : null),
  showMainWindow: () => { h.shown++; },
}));
vi.mock('./cloudLinks', () => ({ handleCloudLink: (url: string) => { h.cloudLinks.push(url); return true; } }));

describe('parseCloudLink', async () => {
  const { parseCloudLink } = await import('./deeplinks');
  it('reads the sign-in’s code and state', () => {
    expect(parseCloudLink('labib://cloud/signed-in?code=abc_DEF-123&state=s1234567')).toEqual({ kind: 'signed-in', code: 'abc_DEF-123', state: 's1234567' });
    expect(parseCloudLink('labib://cloud/signed-in?error=access_denied&state=s1')).toEqual({ kind: 'signed-in', error: 'access_denied', state: 's1' });
  });
  it('reads the checkout’s return', () => {
    expect(parseCloudLink('labib://cloud/checkout-done')).toEqual({ kind: 'checkout-done' });
    expect(parseCloudLink('labib://cloud/invite?token=inv_abcdefghijklmnop')).toEqual({ kind: 'invite' });
    expect(parseCloudLink('labib://cloud/checkout-done?status=succeeded')).toEqual({ kind: 'checkout-done', status: 'succeeded' });
  });
  it('ignores anything else', () => {
    for (const bad of ['labib://pair?h=1&p=2&c=3', 'https://cloud/signed-in?code=a&state=b', 'labib://cloud/signed-in', 'labib://cloud/signed-in?code=a%20b&state=c', 'labib://cloud/other', 'labib://apps/signed-in?code=a&state=b', 'not a url']) {
      expect(parseCloudLink(bad), bad).toBeNull();
    }
  });
});

describe('parseAppsLink', async () => {
  const { parseAppsLink } = await import('./deeplinks');
  const state = '0123456789abcdef0123456789abcdef';
  it('reads a Composio sign-in’s code and state, or its refusal', () => {
    expect(parseAppsLink(`labib://apps/signed-in?code=ac_Zx9.k~-1&state=${state}`)).toEqual({ code: 'ac_Zx9.k~-1', state });
    expect(parseAppsLink(`labib://apps/signed-in/?state=${state}&code=abc`)).toEqual({ code: 'abc', state });
    expect(parseAppsLink(`labib://apps/signed-in?error=access_denied&state=${state}`)).toEqual({ error: 'access_denied', state });
    // a refusal with markup in it keeps only plain words
    expect(parseAppsLink('labib://apps/signed-in?error=%3Cscript%3Ebad')).toEqual({ error: 'scriptbad' });
  });
  it('drops anything that isn’t one', () => {
    for (const bad of [
      'labib://apps/signed-in',
      'labib://apps/signed-in?code=abc',
      `labib://apps/signed-in?code=a%20b&state=${state}`,
      `labib://apps/signed-in?code=a%3Cb&state=${state}`,
      `labib://apps/signed-in?code=${'a'.repeat(2001)}&state=${state}`,
      'labib://apps/signed-in?code=abc&state=short',
      `https://apps/signed-in?code=abc&state=${state}`,
      `labib://apps/other?code=abc&state=${state}`,
      `labib://cloud/signed-in?code=abc&state=${state}`,
      'not a url',
    ]) expect(parseAppsLink(bad), bad).toBeNull();
  });
});

describe('handling a link', async () => {
  const { handle } = await import('./deeplinks');
  const state = '0123456789abcdef0123456789abcdef';
  beforeEach(() => { h.ready = true; h.sent.length = 0; h.cloudLinks.length = 0; h.shown = 0; });

  it('hands a Composio sign-in to the window, which finishes it on the cloud computer', () => {
    handle(`labib://apps/signed-in?code=abc&state=${state}`, () => undefined);
    expect(h.shown).toBe(1);
    expect(h.sent).toEqual([{ channel: 'appubot:appsSignedIn', payload: { code: 'abc', state } }]);
    // never the core's cloud links
    expect(h.cloudLinks).toEqual([]);
  });

  it('sends a malformed one nowhere', () => {
    handle('labib://apps/signed-in?code=a%3Cb', () => undefined);
    expect(h.sent).toEqual([]);
    expect(h.cloudLinks).toEqual([]);
  });

  // LABIB: a shared agent's page's "Add to Labib"
  it('opens Add a shared agent on a shared agent’s link, and on nothing else', () => {
    const link = `https://ab12cd34ef.c.labib.bot/p/${'K'.repeat(43)}`;
    handle(`labib://agent/add?link=${encodeURIComponent(link)}`, () => undefined);
    expect(h.sent).toEqual([{ channel: 'appubot:navigate', payload: { to: 'agent', id: link } }]);
    h.sent.length = 0;
    for (const bad of [`labib://agent/add?link=${encodeURIComponent('https://evil.example/p/' + 'K'.repeat(43))}`, `labib://agent/add?link=${encodeURIComponent('http://ab12.c.labib.bot/p/' + 'K'.repeat(43))}`, 'labib://agent/add', 'labib://agent/remove?link=x']) {
      handle(bad, () => undefined);
    }
    expect(h.sent).toEqual([]);
    expect(h.cloudLinks).toEqual([]);
  });

  it('still takes the cloud’s own links to the core and Settings › Cloud', () => {
    handle('labib://cloud/checkout-done', () => undefined);
    expect(h.cloudLinks).toEqual(['labib://cloud/checkout-done']);
    expect(h.sent).toEqual([{ channel: 'appubot:navigate', payload: { to: 'settings', id: 'cloud' } }]);
  });
});

describe('registerDeepLinks', async () => {
  const { registerDeepLinks } = await import('./deeplinks');

  it('resolves relative argv[1] to an absolute path in Electron dev mode', () => {
    h.registered.length = 0;
    const origDefaultApp = process.defaultApp;
    const origArgv = [...process.argv];
    Object.defineProperty(process, 'defaultApp', { value: true, configurable: true });
    process.argv = [process.execPath, '.'];
    try {
      registerDeepLinks(() => undefined);
      expect(h.registered).toEqual([['labib', process.execPath, [resolve('.')]]]);
    } finally {
      Object.defineProperty(process, 'defaultApp', { value: origDefaultApp, configurable: true });
      process.argv = origArgv;
    }
  });
});
