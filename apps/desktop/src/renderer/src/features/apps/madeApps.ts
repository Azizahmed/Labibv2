// LABIB: the apps agents made in Jadawel, as its page lists them, and the one open inside this window (JadawelPage.tsx).
import { useEffect } from 'react';
import { create } from 'zustand';
import type { MadeApp } from '@appubot/protocol';
import { isJadawelPage, type OpenApp } from '@labib/ui/jadawel';
import { GatewayError, rpc } from '../../lib/gateway';
import { native } from '../../lib/native';
import { getState, ui, useStore } from '../../lib/store';
import { useCloudLink } from '../cloud/cloudClient';

interface MadeUi {
  /** undefined: a computer whose Labib is older and has no list */
  apps: MadeApp[] | 'loading' | 'failed' | undefined;
  open: (OpenApp & { fromChat?: string }) | null;
  /** the chat with the agent (AppChat.tsx) is open, and words put there for the person to send */
  chat: boolean; draft: string | null;
  /**
   * What was asked there: its chat, and the messages and app cards already in it then. `watching`: a new app, drawn where
   * it will open while the agent builds it (back leaves it to its work).
   */
  asked: { threadId: string; messages: readonly string[]; cards: readonly string[]; watching: boolean } | null;
}
const CLOSED = { open: null, chat: false, draft: null } as const;
export const useMadeApps = create<MadeUi>()(() => ({ apps: 'loading', ...CLOSED, asked: null }));

// another computer on screen has its own apps; the page left, the next visit starts at all of them
useCloudLink.subscribe((now, before) => { if (now.computer !== before.computer || now.team !== before.team) useMadeApps.setState({ apps: 'loading', ...CLOSED, asked: null }); });
useStore.subscribe((now, before) => { if (before.sideView === 'jadawel' && now.sideView !== 'jadawel') closeApp(); });

export async function loadMadeApps(): Promise<void> {
  const at = useCloudLink.getState().computer;
  try {
    const apps = await rpc('apps.made');
    if (useCloudLink.getState().computer === at) useMadeApps.setState({ apps });
  } catch (e) {
    if (useCloudLink.getState().computer !== at) return;
    // what was listed before stays
    const old = e instanceof GatewayError && ['unknown_method', 'forbidden'].includes(e.code);
    useMadeApps.setState((s) => (Array.isArray(s.apps) && s.apps.length ? s : { apps: old ? undefined : 'failed' }));
  }
}

const AGAIN_MS = 30_000;

/** Keeps the list current while the page shows it: as it opens, as the window is come back to, and every so often. */
export function useMadeAppsLive(on: boolean): void {
  const changed = useStore((s) => s.apps);
  useEffect(() => {
    if (!on) return;
    void loadMadeApps();
    const look = () => { if (document.visibilityState === 'visible') void loadMadeApps(); };
    const timer = setInterval(look, AGAIN_MS);
    window.addEventListener('focus', look);
    return () => { clearInterval(timer); window.removeEventListener('focus', look); };
  }, [on, changed]);
}

/** Opens an app inside this window; in a browser, which can't, in a tab of its own. `fromChat`: the chat its card is in. */
export function openApp(app: OpenApp, fromChat?: string): void {
  if (!native().appView || !isJadawelPage(app.url)) { void native().openExternal(app.url); return; }
  useMadeApps.setState({ ...CLOSED, open: { ...app, ...(fromChat ? { fromChat } : {}) } });
  if (getState().sideView !== 'jadawel') ui.openPage('jadawel');
}
/** Back from an app: to the chat its card was in, else to all of them. */
export function leaveApp(): void {
  const back = useMadeApps.getState().open?.fromChat;
  closeApp();
  if (back) ui.closePage();
}
export function closeApp(): void { if (useMadeApps.getState().open) useMadeApps.setState(CLOSED); }

/** An app to ask for: its words wait in the chat of this page, for the person to send or change. */
export function askForApp(words: string): void { useMadeApps.setState({ chat: true, draft: words }); }

/** An app the agent just made, with the chat it was made in beside it; a browser only lists it. */
export function showBuilt(app: OpenApp): void {
  void loadMadeApps();
  if (native().appView && isJadawelPage(app.url)) useMadeApps.setState((s) => ({ open: app, chat: true, draft: null, asked: s.asked ? { ...s.asked, watching: false } : null }));
}
