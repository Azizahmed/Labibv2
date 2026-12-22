// LABIB: where Photon's sign-in comes back to on the web (`/app/imessage/signed-in`, web/entry.ts). The tab that asked
// is listening (features/settings/imessageSignIn.ts): what came back is posted to it and this tab closes. A tab the
// browser won't close goes on to the app.
import { IMESSAGE_SIGNED_IN_PATH } from '@appubot/protocol';

/** the channel what came back is posted on */
export const IMESSAGE_CHANNEL = 'appubot-imessage';

export function handImessageBack(): void {
  if (!location.pathname.endsWith(IMESSAGE_SIGNED_IN_PATH)) return;
  const query = new URLSearchParams(location.search);
  const back = Object.fromEntries(['code', 'state', 'error'].flatMap((key) => { const v = query.get(key); return v === null ? [] : [[key, v]]; }));
  // the code leaves the address before anything else reads it
  history.replaceState(null, '', location.pathname.slice(0, -IMESSAGE_SIGNED_IN_PATH.length));
  if (!Object.keys(back).length) return;
  new BroadcastChannel(IMESSAGE_CHANNEL).postMessage(back);
  window.close();
}
