// LABIB: where the sign-in of an app on its own server (Jadawel) comes back to on the web (`/app/apps/signed-in`,
// web/entry.ts). The tab that asked is listening (features/apps/cloudApps.ts): what came back is posted to it and this tab
// closes. A tab the browser won't close goes on to the app.
import { APPS_RETURN_PATH } from '@appubot/protocol';

/** the channel what came back is posted on */
export const APPS_CHANNEL = 'appubot-apps';

export function handAppsBack(): void {
  if (!location.pathname.endsWith(APPS_RETURN_PATH)) return;
  const query = new URLSearchParams(location.search);
  const back = Object.fromEntries(['code', 'state', 'error'].flatMap((key) => { const v = query.get(key); return v === null ? [] : [[key, v]]; }));
  // the code leaves the address before anything else reads it
  history.replaceState(null, '', location.pathname.slice(0, -APPS_RETURN_PATH.length));
  if (!Object.keys(back).length) return;
  new BroadcastChannel(APPS_CHANNEL).postMessage(back);
  window.close();
}
