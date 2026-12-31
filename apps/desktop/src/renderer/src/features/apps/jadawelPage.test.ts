// LABIB: Jadawel's own page in the rail: its place in the app, its words in both languages, and an app asked for from it
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

describe('Jadawel in the rail', async () => {
  beforeAll(() => { (globalThis as { window?: unknown }).window ??= { addEventListener() {}, removeEventListener() {} }; });
  (await import('@labib/ui/i18n')).installTranslations();
  const { TRANSLATIONS, addTranslations, setLocale, t } = await import('@appubot/chat-core');
  addTranslations(TRANSLATIONS);
  const { JADAWEL_IDEAS } = await import('@labib/ui/jadawel');
  const { getState, ui } = await import('../../lib/store');
  const { findActions } = await import('../../components/layout/QuickSwitcher');

  beforeEach(() => { setLocale('en'); ui.closePage(); });

  it('opens from the search in either language', () => {
    for (const q of ['jadawel', 'جداول']) expect(findActions(q).map((r) => r.key), q).toContain('action:jadawel');
    findActions('jadawel')[0]!.run!();
    expect(getState().sideView).toBe('jadawel');
  });

  it('offers its apps in both languages', async () => {
    const said = () => JADAWEL_IDEAS.flatMap((x) => [x, `${x}.line`, `${x}.ask`]).map((k) => t(`labib.jadawel.idea.${k}`));
    const en = said();
    setLocale('ar');
    await vi.waitFor(() => expect(t('labib.jadawel.name')).toBe('جداول'));
    const ar = said();
    for (const [i, words] of ar.entries()) {
      expect(en[i]).not.toContain('labib.jadawel');
      expect(words).toMatch(/[\u0600-\u06ff]/);
      expect(words).not.toMatch(/[\u064b-\u064d]/); // tanween is never written (the owner's rule)
    }
    setLocale('en');
  });

  it('knows the sign-in to Labib that its Connect started, before and just after it comes back', async () => {
    const { signInIsForJadawel, startConnect } = await import('./appsData');
    const { useCloud } = await import('../cloud/cloudAccount');
    const { JADAWEL_SLUG } = await import('@labib/jadawel');
    expect(signInIsForJadawel()).toBe(false);
    useCloud.setState({ view: { signedIn: false } as never });
    await startConnect({ slug: JADAWEL_SLUG, name: 'Jadawel', categories: [], authKind: 'other' }).catch(() => undefined);
    expect(signInIsForJadawel()).toBe(true);
    useCloud.setState({ view: { signedIn: true } as never });
    expect(signInIsForJadawel()).toBe(true);
    const now = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 11_000);
    expect(signInIsForJadawel()).toBe(false);
    now.mockRestore();
  });

  it('opens an app inside the window, and goes back to where it was opened from', async () => {
    const { native } = await import('../../lib/native');
    const { leaveApp, openApp, useMadeApps } = await import('./madeApps');
    const n = native() as { appView?: unknown; openExternal: (url: string) => Promise<void> };
    const outside = vi.spyOn(n, 'openExternal').mockResolvedValue(undefined);
    const had = n.appView;
    const app = { name: 'Invoices', url: 'https://app.jadawl.site/page/7' };
    const now = () => useMadeApps.getState().open;
    try {
      n.appView = undefined; // a browser: a tab of its own
      openApp(app);
      expect(now()).toBeNull();
      expect(outside).toHaveBeenLastCalledWith(app.url);
      n.appView = { call: vi.fn(), onState: () => () => undefined };
      openApp({ ...app, url: 'https://elsewhere.example/page/7' });
      expect(now()).toBeNull();
      openApp(app); // from all of them
      expect(getState().sideView).toBe('jadawel');
      expect(now()).toMatchObject(app);
      leaveApp();
      expect(now()).toBeNull();
      expect(getState().sideView).toBe('jadawel');
      ui.closePage();
      openApp(app, 'thr_1'); // from its card in the chat
      leaveApp();
      expect(getState().sideView).toBeNull();
      openApp(app); // the page left: the next visit starts at all of them
      ui.closePage();
      expect(now()).toBeNull();
    } finally { n.appView = had; outside.mockRestore(); }
  });

  it('puts an app picked from the ideas in this page’s chat, and sends nothing', async () => {
    const { askForApp, useMadeApps } = await import('./madeApps');
    ui.openPage('jadawel');
    askForApp('An app for invoices');
    expect(useMadeApps.getState()).toMatchObject({ chat: true, draft: 'An app for invoices', asked: null });
    expect(getState().sideView).toBe('jadawel');
  });

  it('opens an app the agent just made with its chat beside it, and only lists it in a browser', async () => {
    const { native } = await import('../../lib/native');
    const { closeApp, showBuilt, useMadeApps } = await import('./madeApps');
    const n = native() as { appView?: unknown };
    const had = n.appView, app = { name: 'Invoices', url: 'https://app.jadawl.site/page/7' };
    const asked = { threadId: 't1', messages: [], cards: [], watching: true };
    try {
      n.appView = undefined;
      useMadeApps.setState({ asked });
      showBuilt(app);
      expect(useMadeApps.getState()).toMatchObject({ open: null, asked });
      n.appView = { call: vi.fn(), onState: () => () => undefined };
      showBuilt(app);
      expect(useMadeApps.getState()).toMatchObject({ open: app, chat: true, asked: { watching: false } });
    } finally { n.appView = had; closeApp(); useMadeApps.setState({ asked: null }); }
  });
});
