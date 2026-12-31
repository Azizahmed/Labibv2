/**
 * Apps while the window shows the user's AppuBot Cloud computer (features/cloud). The cloud's own browser is on a
 * desktop nobody is looking at, so every Composio page opens here, in this computer's browser, the way the phone does
 * it (CLAUDE.md "Apps"):
 *
 * - sign-in: `apps.signIn {redirectUri: APPS_SIGNED_IN_LINK}` on the cloud, which keeps the PKCE state and answers the
 *   page to open (`url`); the browser comes back to `appubot://apps/signed-in`, main checks the link
 *   (`electron/deeplinks.ts` `parseAppsLink`) and hands it here (`onAppsSignedIn`), and it goes to the cloud's client
 *   with `apps.finishSignIn`, never this Mac's;
 * - connecting one app: `apps.connect {open: 'caller'}`; its link page opens here while the cloud watches the account
 *   and reports with `apps.updated`, and AppuBot comes back to the front once that sign-in has ended;
 * - LABIB: an app on its own server (Jadawel) comes back to a page of Labib's own site (`APPS_RETURN_PAGE`), which opens
 *   the same `labib://apps/signed-in`; in the web version it comes back to the web version's page, which hands it to this
 *   tab (`web/appsReturn.ts`). Either way it goes to the computer with `apps.finishSignIn`.
 *
 * The tokens stay on the cloud computer (its bots use them). This Mac's own Apps (local) keep the loopback sign-in and
 * the computer opening its own browser, unchanged.
 */
import { APPS_RETURN_PAGE, APPS_RETURN_PATH, APPS_SIGNED_IN_LINK, isDirectApp, type AppToolkit } from '@appubot/protocol';
import { activeComputer, cloudGateway, errorMessage, rpc, type GatewayLike } from '../../lib/gateway';
import { native } from '../../lib/native';
import { IS_WEB } from '../../lib/platform'; // LABIB
import { APPS_CHANNEL } from '../../web/appsReturn'; // LABIB
import { JADAWEL_SLUG } from '@labib/ui/jadawel'; // LABIB
import { cloudCall } from '../cloud/cloudAccount'; // LABIB
import { pushToast, setState, useStore } from '../../lib/store';
import { t as lo } from '../../lib/i18n'; // LABIB: in the interface's language (labib.lo.*)

/** a sign-in or link page left open longer than Composio keeps it (10 minutes) stops being watched */
const WATCH_MS = 11 * 60_000;
/** how long a sign-in coming back waits for the cloud's connection (it may have closed while the browser was up) */
const CONNECT_WAIT_MS = 90_000;

/** The window shows the cloud computer, so Apps act there. */
export function onCloud(): boolean {
  return activeComputer() === 'cloud';
}

/** An app's sign-in that was in progress (`pending`) has ended, one way or another. */
export function signInEnded(prev: readonly string[] | undefined, next: readonly string[] | undefined, slug: string): boolean {
  return !!prev?.includes(slug) && !next?.includes(slug);
}

let listening = false;

/** Takes the Composio sign-ins that come back to `appubot://apps/signed-in` (once per window). */
export function listenForAppsSignIn(): void {
  if (listening) return;
  listening = true;
  // LABIB: the web version's own return page
  if (IS_WEB) {
    new BroadcastChannel(APPS_CHANNEL).onmessage = (e: MessageEvent<{ code?: string; state?: string; error?: string }>) => { if (e.data && typeof e.data === 'object') void finishWebSignIn(e.data); };
    return;
  }
  native().onAppsSignedIn((back) => { void finishCloudSignIn(back); });
}

/** Starts the Composio sign-in for the cloud computer, in this computer's browser. */
export async function startCloudSignIn(): Promise<void> {
  listenForAppsSignIn();
  try {
    const { url, ...status } = await rpc('apps.signIn', { redirectUri: APPS_SIGNED_IN_LINK });
    setState({ apps: status });
    if (url) await native().openExternal(url);
  } catch (e) {
    pushToast({ title: "Couldn't start the sign-in", body: errorMessage(e), level: 'error' });
  }
}

/** Waits until `client` has said hello, opening it if it is closed. */
export function connected(client: GatewayLike, ms = CONNECT_WAIT_MS): Promise<void> {
  if (client.state === 'connected') return Promise.resolve();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { off(); reject(new Error('Your Labib computer didn’t answer in time.')); }, ms);
    const off = client.onState((st, err) => {
      if (st === 'connected') { clearTimeout(timer); off(); resolve(); }
      else if (st === 'unauthorized' || st === 'incompatible') { clearTimeout(timer); off(); reject(new Error(err ?? 'Your Labib computer refused this computer.')); }
    });
    // listening first: a state that changes at once isn't missed
    if (client.state === 'idle' || client.state === 'closed') client.connect();
  });
}

/** The browser came back from a cloud sign-in: what it brought goes to the cloud computer, which keeps the tokens. */
export async function finishCloudSignIn(back: { code?: string; state?: string; error?: string }): Promise<void> {
  const client = cloudGateway();
  if (!client) {
    pushToast({ title: lo('labib.lo.apps.signInFailed'), body: lo('labib.lo.apps.signInAgain'), level: 'error' });
    return;
  }
  // opened here only to hand this over: closed again unless the cloud is on screen by then (it keeps it awake)
  const wasClosed = client.state === 'idle' || client.state === 'closed';
  try {
    await connected(client);
    const r = await client.call('apps.finishSignIn', back);
    if (onCloud()) setState({ apps: r.status });
    if (r.ok) pushToast({ title: lo('labib.lo.apps.ready'), body: lo('labib.lo.apps.readyBody'), level: 'success' });
    else if (!back.error) pushToast({ title: lo('labib.lo.apps.signInUnfinished'), body: r.status.error ?? lo('labib.lo.apps.tryInApps'), level: 'error' });
  } catch (e) {
    pushToast({ title: lo('labib.lo.apps.signInFailed'), body: errorMessage(e), level: 'error' });
  } finally {
    if (wasClosed && !onCloud() && client.state === 'connected') client.close();
  }
}

/** LABIB: the same in the web version, whose one connection is the computer on screen. */
async function finishWebSignIn(back: { code?: string; state?: string; error?: string }): Promise<void> {
  try {
    const r = await rpc('apps.finishSignIn', back);
    setState({ apps: r.status });
    if (r.ok) pushToast({ title: lo('labib.lo.apps.ready'), body: lo('labib.lo.apps.readyBody'), level: 'success' });
    else if (!back.error) pushToast({ title: lo('labib.lo.apps.signInUnfinished'), body: lo('labib.lo.apps.tryInApps'), level: 'error' });
  } catch (e) {
    pushToast({ title: lo('labib.lo.apps.signInFailed'), body: errorMessage(e), level: 'error' });
  }
}

/** LABIB: where the sign-in of an app on its own server comes back to, for a computer whose browser isn't this one. */
export const appsReturnUri = (): string => (IS_WEB ? `${location.origin}${(import.meta.env.BASE_URL || '/app/').replace(/\/+$/, '')}${APPS_RETURN_PATH}` : APPS_RETURN_PAGE);

/**
 * LABIB: the page to open for Jadawel's sign-in: the one that knows the person by the Labib account of this device, so it
 * connects at once; else the sign-in page itself, which asks them there.
 */
export async function knownPage(slug: string, url: string): Promise<string> {
  if (slug !== JADAWEL_SLUG) return url;
  return cloudCall('cloudAccount.jadawelPage', { url }, { timeoutMs: 15_000 }).then((r) => r.url, () => url);
}

/**
 * Starts connecting an app on the cloud computer: Composio's link page in this computer's browser. The cloud watches
 * the account; once that sign-in has ended AppuBot comes back to the front, where the app shows as added (or a toast
 * says why not). Whether it started.
 */
export async function startCloudConnect(t: Pick<AppToolkit, 'slug' | 'name'>): Promise<boolean> {
  let redirectUrl: string | undefined;
  try {
    const own = isDirectApp(t.slug); // LABIB
    if (own) listenForAppsSignIn();
    ({ redirectUrl } = await rpc('apps.connect', { slug: t.slug, open: 'caller', ...(own ? { redirectUri: appsReturnUri() } : {}) }));
  } catch (e) {
    pushToast({ title: lo('labib.lo.apps.connectFailed', { app: t.name }), body: errorMessage(e), level: 'error' });
    return false;
  }
  if (!redirectUrl) return true;
  const timer = setTimeout(() => stop(), WATCH_MS);
  const stop = useStore.subscribe((s, prev) => {
    if (!onCloud() || !signInEnded(prev.apps?.pending, s.apps?.pending, t.slug)) return;
    stop();
    clearTimeout(timer);
    native().showApp();
  });
  try {
    await native().openExternal(await knownPage(t.slug, redirectUrl)); // LABIB
  } catch (e) {
    stop();
    clearTimeout(timer);
    pushToast({ title: lo('labib.lo.apps.openSignInFailed', { app: t.name }), body: errorMessage(e), level: 'error' });
  }
  return true;
}
