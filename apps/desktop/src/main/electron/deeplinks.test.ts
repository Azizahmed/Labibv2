import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  ready: false,
  sent: [] as { channel: string; payload: unknown }[],
  cloudLinks: [] as string[],
  shown: 0,
  registered: [] as unknown[][],
  packaged: true,
  handlers: new Set<string>(),
  taken: [] as string[],
  given: [] as string[],
  listeners: new Map<string, (...args: unknown[]) => void>(),
}));

vi.mock('electron', () => ({
  app: {
    isReady: () => h.ready,
    get isPackaged() { return h.packaged; },
    on: (event: string, fn: (...args: unknown[]) => void) => { h.listeners.set(event, fn); },
    whenReady: () => new Promise(() => undefined),
    isDefaultProtocolClient: (scheme: string) => h.handlers.has(scheme),
    setAsDefaultProtocolClient: (...args: unknown[]) => { h.registered.push(args); const scheme = args[0] as string; h.taken.push(scheme); h.handlers.add(scheme); return true; },
    removeAsDefaultProtocolClient: (scheme: string) => { h.given.push(scheme); h.handlers.delete(scheme); return true; },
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

  // LABIB: the website's "Hire the team"
  it('opens the Marketplace on a team’s link, and on nothing else', () => {
    handle('labib://hire?team=founding-team', () => undefined);
    expect(h.shown).toBe(1);
    expect(h.sent).toEqual([{ channel: 'appubot:navigate', payload: { to: 'team', id: 'founding-team' } }]);
    h.sent.length = 0;
    for (const bad of ['labib://hire', 'labib://hire?team=', 'labib://hire?team=../x', 'labib://hire?team=A%20B', 'labib://hire/now?team=founding-team']) handle(bad, () => undefined);
    expect(h.sent).toEqual([]);
    expect(h.cloudLinks).toEqual([]);
  });

  it('still takes the cloud’s own links to the core and Settings › Cloud', () => {
    handle('labib://cloud/checkout-done', () => undefined);
    expect(h.cloudLinks).toEqual(['labib://cloud/checkout-done']);
    expect(h.sent).toEqual([{ channel: 'appubot:navigate', payload: { to: 'settings', id: 'cloud' } }]);
  });
});

describe('which scheme a build answers', async () => {
  const { schemePlan, asAppLink } = await import('./deeplinks');
  it('the installed app takes labib on every OS', () => {
    for (const os of ['darwin', 'win32', 'linux'] as const) expect(schemePlan(true, os)).toEqual({ scheme: 'labib', claim: true });
  });
  it('a dev build never takes labib: it answers labib-dev and gives labib back', () => {
    expect(schemePlan(false, 'darwin')).toEqual({ scheme: 'labib-dev', claim: true, release: 'labib' });
    expect(schemePlan(false, 'win32')).toEqual({ scheme: 'labib-dev', claim: true, release: 'labib' });
    // Linux's handler is the installed app's .desktop entry, never the dev build
    expect(schemePlan(false, 'linux')).toEqual({ scheme: 'labib-dev', claim: false });
  });
  it('reads a link in its own scheme as the labib link it stands for, and no other', () => {
    expect(asAppLink('labib://cloud/checkout-done', 'labib')).toBe('labib://cloud/checkout-done');
    expect(asAppLink('labib-dev://cloud/checkout-done', 'labib-dev')).toBe('labib://cloud/checkout-done');
    expect(asAppLink('Labib-Dev://cloud/checkout-done', 'labib-dev')).toBe('labib://cloud/checkout-done');
    expect(asAppLink('labib-dev://cloud/checkout-done', 'labib')).toBeNull();
    expect(asAppLink('labib://cloud/checkout-done', 'labib-dev')).toBeNull();
    expect(asAppLink('https://labib.bot/app', 'labib')).toBeNull();
  });
});

describe('registering the scheme', async () => {
  const { registerDeepLinks } = await import('./deeplinks');
  const platform = process.platform;
  const setPlatform = (os: NodeJS.Platform) => Object.defineProperty(process, 'platform', { value: os, configurable: true });
  beforeEach(() => {
    h.ready = true; h.sent.length = 0; h.shown = 0; h.taken.length = 0; h.given.length = 0; h.registered.length = 0; h.handlers.clear(); h.listeners.clear();
  });
  afterEach(() => { setPlatform(platform); h.packaged = true; });

  it('the installed app takes labib when it isn\u2019t the handler, and leaves it when it is', () => {
    setPlatform('darwin');
    registerDeepLinks(() => undefined);
    expect(h.taken).toEqual(['labib']);
    registerDeepLinks(() => undefined);
    expect(h.taken).toEqual(['labib']);
    expect(h.given).toEqual([]);
  });

  // LABIB: a built copy tried beside the installed app (its own data folder) leaves the installed app's links alone
  it('a built copy run apart never takes labib', () => {
    setPlatform('win32');
    registerDeepLinks(() => undefined, false);
    expect(h.taken).toEqual([]);
  });

  for (const os of ['darwin', 'win32', 'linux'] as const) {
    it(`a dev build on ${os} never takes labib`, () => {
      setPlatform(os);
      h.packaged = false;
      registerDeepLinks(() => undefined);
      expect(h.taken).not.toContain('labib');
      expect(h.taken).toEqual(os === 'linux' ? [] : ['labib-dev']);
    });
  }

  it('a dev build gives back the labib an older dev build took', () => {
    setPlatform('darwin');
    h.packaged = false;
    h.handlers.add('labib');
    registerDeepLinks(() => undefined);
    expect(h.given).toEqual(['labib']);
    expect(h.handlers.has('labib')).toBe(false);
  });

  it('resolves relative argv[1] to an absolute path in Electron dev mode', () => {
    setPlatform('win32');
    h.packaged = false;
    const origDefaultApp = process.defaultApp;
    const origArgv = [...process.argv];
    Object.defineProperty(process, 'defaultApp', { value: true, configurable: true });
    process.argv = [process.execPath, '.'];
    try {
      registerDeepLinks(() => undefined);
      expect(h.registered).toEqual([['labib-dev', process.execPath, [resolve('.')]]]);
    } finally {
      Object.defineProperty(process, 'defaultApp', { value: origDefaultApp, configurable: true });
      process.argv = origArgv;
    }
  });
});
