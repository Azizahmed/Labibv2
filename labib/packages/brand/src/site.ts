/**
 * Where Labib lives on the internet. One place for every address. The backend and the relay run on CranL under
 * Labib's own domain (`SITE_ROOT`), and so does the website, at the domain itself. The app's copies of these addresses
 * are written by labib/scripts/rebrand.mjs (`SITE`, `API_HOST`, `RELAY_HOST`).
 */
export const SITE_ROOT = 'labib.bot';
/** the website's: the domain itself. The trial one, labib.azoz.cloud, is still accepted where it was (CORS, TLS-only lists) */
export const WEB_ROOT = SITE_ROOT;

export const SITE = {
  /** the website: downloads, pricing, legal pages */
  web: `https://${WEB_ROOT}`,
  /** the thin backend: accounts, billing (EdfaPay), cloud computers, pairing (docs/PLAN.md, phase 5) */
  api: `https://run.${SITE_ROOT}`,
  /** the relay between devices and computers; it carries end-to-end encrypted traffic it cannot read */
  relay: `wss://relay.${SITE_ROOT}`,
  /** where a person writes for help: support is email only (the owner's decision, 2026-12-01), no chat service */
  support: `support@${SITE_ROOT}`,
} as const;

/** a page of the website in a language: Arabic at the root, English under `/en/` (labib/site) */
export const sitePage = (lang: string | undefined, path = ''): string => `${SITE.web}/${lang === 'en' ? 'en/' : ''}${path ? `${path}/` : ''}`;

/**
 * Labib's own account on X. Empty while Labib has none: setup's "Follow along on X" step and Settings › About's X row
 * show only once `url` is set here.
 */
export const X_ACCOUNT: { readonly handle: string; readonly url: string } = { handle: '', url: '' };

/**
 * Labib in Chrome (labib/extension). `id` follows from the public key in its manifest, so an unpacked build and the
 * packed one have the same id and the sign-in's return address stays right. An item in the Chrome Web Store gets the
 * store's own id unless its key is put in the manifest: then this changes with it.
 */
export const EXTENSION = {
  id: 'dbcjadlfcllgnbbjmegglnbajehilpkf',
  /** where run.labib.bot returns a sign-in to (`chrome.identity.launchWebAuthFlow`) */
  redirect: 'https://dbcjadlfcllgnbbjmegglnbajehilpkf.chromiumapp.org/signed-in',
} as const;

/**
 * The X link to offer, or '' for none: only an https address on x.com or twitter.com counts, so an empty or mistyped
 * setting hides the step instead of showing a Follow button that opens nothing.
 */
export function xFollowUrl(url: string = X_ACCOUNT.url): string {
  try {
    const u = new URL(url.trim());
    const host = u.hostname.toLowerCase().replace(/^www\./, '');
    return u.protocol === 'https:' && (host === 'x.com' || host === 'twitter.com') && u.pathname.length > 1 ? u.href : '';
  } catch {
    return '';
  }
}

/** The cloud computers' own names: `<id>.c.labib.bot`, containers on Labib's hosts (labib/hostd). */
export const COMPUTERS_ROOT = `c.${SITE_ROOT}`;
/**
 * CranL's sandboxes, `<port>-<id>.sandbox.cranl.net`: the address a computer gets when the backend runs with
 * `COMPUTE_PROVIDER=cranl` (labib/server/src/adapters/compute/cranl.ts). Every CranL customer's sandboxes share it, so
 * it is trusted only as a computer's address and only while that provider is one Labib can choose.
 */
export const CRANL_SANDBOX_ROOT = 'sandbox.cranl.net';

/** Whether a host name is one of Labib's cloud computers (no AppuBot address is one). */
export function isComputerHost(hostname: string): boolean {
  const h = hostname.trim().toLowerCase().replace(/\.$/, '');
  return [COMPUTERS_ROOT, CRANL_SANDBOX_ROOT].some((root) => h.endsWith(`.${root}`));
}

/** The desktop app's identity (TRADEMARKS.md of AppuBot: a build that isn't theirs needs its own). */
export const APP = {
  name: 'Labib',
  nameAr: 'لبيب',
  appId: 'sa.labib.desktop',
  scheme: 'labib',
} as const;

/**
 * The link the website's "Hire the team" opens: the app on that team, for the person to read and hire there (nothing is
 * hired by the link alone). The phone's own `hire` screen takes the same one.
 */
export const teamHireLink = (id: string): string => `${APP.scheme}://hire?team=${encodeURIComponent(id)}`;

/** The team in a `labib://hire?team=<id>` link: the shape of a catalogue id and nothing else; null for any other link. */
export function parseTeamHireLink(url: string): string | null {
  let u: URL;
  try { u = new URL(url.trim()); } catch { return null; }
  if (u.protocol !== `${APP.scheme}:`) return null;
  // host `hire`, no path (some platforms fold the host into the path)
  if (`${u.host}${u.pathname}`.replace(/^\/+|\/+$/g, '').toLowerCase() !== 'hire') return null;
  const id = u.searchParams.get('team') ?? '';
  return /^[a-z0-9][a-z0-9-]{0,63}$/.test(id) ? id : null;
}
