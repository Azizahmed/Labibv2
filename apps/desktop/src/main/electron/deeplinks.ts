/**
 * `appubot://` scheme: the phone uses it for pairing links; on the Mac it surfaces the app, and AppuBot Cloud's browser
 * pages come back through it (plan §6.5, §6.6):
 *
 * - `appubot://cloud/signed-in?code=…&state=…` (or `?error=…`): the sign-in page is done; the code is swapped for a
 *   session with PKCE (`cloudAccount.finishSignIn`);
 * - `appubot://cloud/checkout-done`: Dodo's checkout returned; the account is read again (`cloudAccount.status
 *   {refresh}`);
 * - `appubot://cloud/invite?token=…`: a team invite's email opened in the app (Work plans, §6.11); the account is read
 *   again and Settings › Cloud shows the invite (addressed to the signed-in email) with Join / Decline: nothing is
 *   accepted by the link alone;
 * - LABIB: `labib://agent/add?link=<https://<id>.c.labib.bot/p/<key>>`: a shared agent's page's "Add to Labib"; Add a
 *   shared agent opens on that link (protocol `parseAgentDeepLink` takes nothing else);
 * - LABIB: `labib://hire?team=<id>`: the website's "Hire the team"; the Marketplace's Agents open on that team, and the
 *   person hires it there (`parseTeamHireLink` takes nothing else);
 * - `appubot://apps/signed-in?code=…&state=…` (or `?error=…`, protocol `APPS_SIGNED_IN_LINK`): the Composio sign-in the
 *   window ran for the cloud computer came back. The cloud holds the sign-in, so the window (whose second gateway client
 *   reaches it) hands it over with `apps.finishSignIn` (`appubot:appsSignedIn`); this Mac's own sign-in never comes
 *   here (it returns to the gateway's loopback page).
 *
 * The core finishes them (`cloudLinks.ts`, which keeps a link until the core is up) and the app comes forward on
 * Settings › Cloud. Only a link `parseCloudLink` reads goes on. macOS hands links to `open-url`; Windows and Linux
 * start a second instance with the link in its argv.
 *
 * Only the installed app answers `appubot://` (`schemePlan`). A dev build runs as Electron itself (`electron .`), and
 * taking the scheme there would hand the site's links to "Electron" instead of AppuBot, so it answers `appubot-dev://`
 * links instead (the same paths: `open appubot-dev://apps/open?app=gmail`) and gives `appubot://` back if an older
 * dev build took it.
 */
import { resolve } from 'node:path';
import { app } from 'electron';
import { handleCloudLink } from './cloudLinks';
import { labibHireLink, labibJoinLink } from '@labib/wiring/main'; // LABIB: a team's join link, and the website's link to a ready-made team
import { parseAgentDeepLink } from '@appubot/protocol'; // LABIB: a shared agent's link
import { mainWindow, showMainWindow } from './window';

export type CloudLink =
  | { kind: 'signed-in'; code: string; state: string }
  | { kind: 'signed-in'; error: string; state?: string }
  | { kind: 'checkout-done'; status?: string }
  | { kind: 'invite' };

/** What a Composio sign-in brought back to `appubot://apps/signed-in`, as the window hands it to `apps.finishSignIn`. */
export type AppsSignInReturn = { code: string; state: string } | { error: string; state?: string };

/**
 * An `appubot://apps/signed-in` link as what it carries; null for anything else. The state is ours (hex), the code
 * Composio's (URL-safe, base64 at most); anything that doesn't look like them is dropped, never passed on.
 */
export function parseAppsLink(url: string): AppsSignInReturn | null {
  let u: URL;
  try { u = new URL(url); } catch { return null; }
  if (u.protocol !== 'labib:') return null;
  const path = `${u.host}${u.pathname}`.replace(/^\/+|\/+$/g, '').toLowerCase();
  if (path !== 'apps/signed-in') return null;
  const q = u.searchParams;
  const state = q.get('state');
  const okState = state && /^[\w-]{8,200}$/.test(state) ? state : null;
  const code = q.get('code');
  if (code && okState) return code.length <= 2000 && /^[\w.~+/=-]+$/.test(code) ? { code, state: okState } : null;
  const error = q.get('error');
  if (error) return { error: error.replace(/[^\w .,:;'()-]/g, '').slice(0, 200) || 'refused', ...(okState ? { state: okState } : {}) };
  return null;
}

/** An `appubot://cloud/…` link as what it asks for; null for anything else (a pairing link, a typo, a forged path). */
export function parseCloudLink(url: string): CloudLink | null {
  let u: URL;
  try { u = new URL(url); } catch { return null; }
  if (u.protocol !== 'labib:') return null;
  // `appubot://cloud/signed-in`: host `cloud`, path `/signed-in` (some platforms fold the host into the path)
  const path = `${u.host}${u.pathname}`.replace(/^\/+|\/+$/g, '').toLowerCase();
  const q = u.searchParams;
  const short = (v: string | null, max: number): string | null => (v && v.length <= max && /^[\w.~-]+$/.test(v) ? v : null);
  if (path === 'cloud/signed-in') {
    const state = short(q.get('state'), 200);
    const code = short(q.get('code'), 200);
    if (code && state) return { kind: 'signed-in', code, state };
    const error = q.get('error');
    if (error) return { kind: 'signed-in', error: error.slice(0, 200), ...(state ? { state } : {}) };
    return null;
  }
  if (path === 'cloud/invite') return { kind: 'invite' };
  if (path === 'cloud/checkout-done') {
    const status = short(q.get('status'), 40);
    return { kind: 'checkout-done', ...(status ? { status } : {}) };
  }
  return null;
}

/** Sends the main window a message once it is there and its page has loaded. */
function sendToWindow(channel: string, payload: unknown, log: (msg: string) => void): void {
  const send = (): void => {
    const w = mainWindow();
    if (!w) return void setTimeout(send, 500);
    const go = () => w.webContents.send(channel, payload);
    // the page's listener mounts with the app: give a page still loading time to get there
    if (w.webContents.isLoading()) w.webContents.once('did-finish-load', () => setTimeout(go, 1500));
    else go();
  };
  try { send(); } catch (e) { log(`deep link: couldn't reach the window: ${String(e)}`); }
}

/** The app forward on Settings › Cloud (once its page has loaded), where the account shows how the link went. */
function showCloudSettings(log: (msg: string) => void): void {
  sendToWindow('appubot:navigate', { to: 'settings', id: 'cloud' }, log);
}

export function handle(url: string, log: (msg: string) => void): void {
  log(`deep link: ${url.split('?')[0]}`);
  if (app.isReady()) showMainWindow();
  // LABIB: a team's join link (`labib://cloud/join?code=…`, the backend's join page): Join a workspace, the code filled in
  const join = labibJoinLink(url);
  if (join) {
    if (app.isReady()) sendToWindow('appubot:navigate', { to: 'join', id: join }, log);
    else void app.whenReady().then(() => sendToWindow('appubot:navigate', { to: 'join', id: join }, log));
    return;
  }
  // LABIB: a shared agent's page's "Add to Labib" (`labib://agent/add?link=https://<id>.c.labib.bot/p/<key>`): Add a shared
  // agent opens with that link and reads it; nothing is added until the person has read it and taps Add
  const agent = parseAgentDeepLink(url);
  if (agent) {
    if (app.isReady()) sendToWindow('appubot:navigate', { to: 'agent', id: agent }, log);
    else void app.whenReady().then(() => sendToWindow('appubot:navigate', { to: 'agent', id: agent }, log));
    return;
  }
  // LABIB: the website's "Hire the team" (`labib://hire?team=<id>`): that team in the Marketplace; nothing is hired by the link
  const team = labibHireLink(url);
  if (team) {
    if (app.isReady()) sendToWindow('appubot:navigate', { to: 'team', id: team }, log);
    else void app.whenReady().then(() => sendToWindow('appubot:navigate', { to: 'team', id: team }, log));
    return;
  }
  const apps = parseAppsLink(url);
  if (apps) {
    if (app.isReady()) sendToWindow('appubot:appsSignedIn', apps, log);
    else void app.whenReady().then(() => sendToWindow('appubot:appsSignedIn', apps, log));
    return;
  }
  // only a well-formed cloud link goes on to the core (cloudLinks.ts, which keeps it until the core is up)
  if (!parseCloudLink(url) || !handleCloudLink(url, log)) return;
  if (app.isReady()) showCloudSettings(log);
  else void app.whenReady().then(() => showCloudSettings(log));
}

export const APP_SCHEME = 'labib'; // LABIB: Labib's own link scheme
export const DEV_SCHEME = 'labib-dev';

/**
 * Which scheme this build answers, whether it makes itself the system's handler for it, and which scheme it gives
 * back. The installed app takes `appubot` (again at every launch it isn't the handler, so a Mac whose links went
 * elsewhere gets them back by opening AppuBot). A dev build answers `appubot-dev` and hands back an `appubot` it
 * holds. On Linux a dev build takes nothing: the handler there is the installed app's `appubot.desktop`, never the
 * dev build.
 */
export function schemePlan(packaged: boolean, platform: NodeJS.Platform): { scheme: string; claim: boolean; release?: string } {
  if (packaged) return { scheme: APP_SCHEME, claim: true };
  if (platform === 'linux') return { scheme: DEV_SCHEME, claim: false };
  return { scheme: DEV_SCHEME, claim: true, release: APP_SCHEME };
}

/** A link in this build's scheme as the `appubot://` link it stands for; null for a link in any other scheme. */
export function asAppLink(url: string, scheme: string): string | null {
  const prefix = `${scheme}:`;
  if (url.slice(0, prefix.length).toLowerCase() !== prefix) return null;
  return `${APP_SCHEME}:${url.slice(prefix.length)}`;
}

function linkInArgv(argv: string[], scheme: string): string | null {
  for (const a of argv) {
    const link = asAppLink(a, scheme);
    if (link) return link;
  }
  return null;
}

export function registerDeepLinks(log: (msg: string) => void, take = true): void { // LABIB: `take`: false in a built copy run apart
  const plan = schemePlan(app.isPackaged, process.platform);
  // a dev build is Electron running the app's folder: Windows starts it with that folder and the link
  const dev = process.defaultApp && process.argv.length >= 2 ? { path: process.execPath, args: [resolve(process.argv[1]!)] } : null;
  const isHandler = (s: string) => (dev ? app.isDefaultProtocolClient(s, dev.path, dev.args) : app.isDefaultProtocolClient(s));
  if (plan.release && isHandler(plan.release)) {
    const done = dev ? app.removeAsDefaultProtocolClient(plan.release, dev.path, dev.args) : app.removeAsDefaultProtocolClient(plan.release);
    log(`deep links: ${plan.release}:// given back: ${done ? 'done' : 'failed'}`);
  }
  if (take && plan.claim && !isHandler(plan.scheme)) {
    const done = dev ? app.setAsDefaultProtocolClient(plan.scheme, dev.path, dev.args) : app.setAsDefaultProtocolClient(plan.scheme);
    log(`deep links: ${plan.scheme}:// taken: ${done ? 'done' : 'failed'}`);
  }
  app.on('open-url', (e, url) => {
    e.preventDefault();
    const link = asAppLink(url, plan.scheme);
    if (link) handle(link, log);
    else log(`deep link: not this build's scheme: ${url.split(':')[0]}`);
  });
  // Windows and Linux: the link starts a second instance, which hands its argv over and quits
  if (process.platform !== 'darwin') {
    app.on('second-instance', (_e, argv) => {
      const link = linkInArgv(argv, plan.scheme);
      if (link) handle(link, log);
    });
    const first = linkInArgv(process.argv, plan.scheme);
    if (first) handle(first, log);
  }
}
