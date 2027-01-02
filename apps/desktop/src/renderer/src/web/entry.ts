// The web build's start (appu.bot/app, vite.web.config.ts): the browser's stand-in for the preload bridge goes in
// before anything reads it, then the same window as the desktop app's.
import { paintSavedScheme } from '../lib/scheme'; // LABIB
import { createWebNative } from './webNative';
import { handImessageBack } from './imessageReturn'; // LABIB
import { handAppsBack } from './appsReturn'; // LABIB
import { takeSiteChoice } from '../features/cloud/siteChoice'; // LABIB

// Safari has no idle callbacks (the window uses them for work that can wait, after the first paint): a short timer
// stands in
if (typeof window.requestIdleCallback !== 'function') {
  window.requestIdleCallback = (cb, opts) => {
    const start = Date.now();
    return window.setTimeout(() => cb({ didTimeout: false, timeRemaining: () => Math.max(0, 50 - (Date.now() - start)) }), Math.min(opts?.timeout ?? 300, 300));
  };
  window.cancelIdleCallback = (id) => window.clearTimeout(id);
}

// LABIB: a tab left open while a new version went out asks for a file that is gone: the page is loaded again, once a minute at most
window.addEventListener('vite:preloadError', () => {
  const KEY = 'appubot:staleReload';
  try {
    if (!navigator.onLine || Date.now() - Number(sessionStorage.getItem(KEY) ?? 0) < 60_000) return;
    sessionStorage.setItem(KEY, String(Date.now()));
  } catch { return; }
  location.reload();
});

paintSavedScheme(); // LABIB: the page's first paint is light; a dark chosen here before shows now, not once the app has loaded
handImessageBack(); // LABIB: Photon's sign-in comes back to its own address
handAppsBack(); // LABIB: and Jadawel's to its own
takeSiteChoice(location.search); // LABIB: the plans the website's pricing page was showing
window.appubot = createWebNative(import.meta.env.VITE_APPUBOT_VERSION ?? '0.0.0');
void import('../main');
