/**
 * What a person gives the phone to pair: the QR's text, a pasted pairing link, or an address and the 6-digit code.
 * All of them end as the protocol's `PairUrlInfo` (hosts, port, code, and, when the computer has them, its key and
 * Labib Connect room). Parsing is the protocol's `parsePairUrl`; this adds what a person does around it (spaces, text
 * around the link, the link opened by the system and arriving as route parameters).
 */
import { PAIR_URL_SCHEME, buildPairUrl, hostKind, parsePairUrl, plainIp, type DeviceIdentity, type PairUrlInfo } from '@appubot/protocol';

/** The port a computer's gateway listens on unless its settings say otherwise (Settings > gateway.port on the computer). */
export const DEFAULT_GATEWAY_PORT = 7890;

/**
 * What a pairing link holds: the protocol's `PairUrlInfo`, and, on a link a cloud computer's pairing made, `deviceId`
 * (`d`): the id the phone pairs as, which the account's backend recorded for it (it knows a device by that id).
 */
export type PairInfo = PairUrlInfo & { deviceId?: string };

export type PairParse =
  | { ok: true; info: PairInfo }
  | {
      ok: false;
      /**
       * `empty`: nothing yet; `code_only`: six digits alone, which say nothing of where the computer is (and, on the
       * same Wi-Fi, nothing of its key); `not_a_link`: some other text; `bad_link`: a Labib link that doesn't hold
       * together; `bad_address`: the manual address makes no sense; `bad_code`: not six digits
       */
      reason: 'empty' | 'code_only' | 'not_a_link' | 'bad_link' | 'bad_address' | 'bad_code';
    };

const isCode = (s: string): boolean => /^\d{6}$/.test(s);
/** "123 456" and "123-456" are how a code gets typed */
export const cleanCode = (s: string): string => s.replace(/[\s-]/g, '');
/** the digits typed or pasted into the code's six boxes: whatever is around them left out, Arabic digits as Latin ones */
export const codeDigits = (s: string): string =>
  s.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660)).replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x6f0)).replace(/\D/g, '').slice(0, 6);

/** The id a link asks the phone to pair as (`d`): letters, digits, `_` and `-`, 8 to 80 of them, else none. */
export const PHONE_ID_RE = /^[A-Za-z0-9_-]{8,80}$/;
export function deviceIdOf(link: string): string | undefined {
  try {
    const d = new URL(link.replace('labib://', 'https://x/')).searchParams.get('d') ?? '';
    return PHONE_ID_RE.test(d) ? d : undefined;
  } catch { return undefined; }
}

/**
 * This phone as it pairs. A pairing with a cloud computer pairs as the id the link names (`d`): the account's backend
 * recorded that id for this phone when it made the code, and knows a device by it (its list, the most devices a computer
 * keeps). Any other pairing, and a link whose route is not a cloud computer's, pairs as the phone's own id.
 */
export function pairingDevice(device: DeviceIdentity, info: PairInfo, cloud: boolean): DeviceIdentity {
  return cloud && info.deviceId ? { ...device, id: info.deviceId } : device;
}

/** The text from a QR or a paste: the link inside it, whatever surrounds it. */
export function parsePairingText(raw: string): PairParse {
  const text = raw.trim();
  if (!text) return { ok: false, reason: 'empty' };
  const at = text.indexOf(PAIR_URL_SCHEME);
  if (at >= 0) {
    // the link ends at the first space; a copy from a chat may leave punctuation after it
    const link = text.slice(at).split(/\s/)[0]!.replace(/[.,;)\]>]+$/, '');
    let info: PairUrlInfo | null = null;
    try { info = parsePairUrl(link); } catch { info = null; }
    if (!info) return { ok: false, reason: 'bad_link' };
    const deviceId = deviceIdOf(link);
    return { ok: true, info: deviceId ? { ...info, deviceId } : info };
  }
  if (isCode(cleanCode(text))) return { ok: false, reason: 'code_only' };
  return { ok: false, reason: 'not_a_link' };
}

/**
 * The link the system opened the app with (`labib://pair?h=…&p=…&c=…`): expo-router hands the query over as route
 * parameters, which become the link again.
 */
export function pairLinkFromParams(params: Record<string, string | string[] | undefined>): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    const value = Array.isArray(v) ? v[0] : v;
    if (typeof value === 'string') q.set(k, value);
  }
  return `${PAIR_URL_SCHEME}?${q.toString()}`;
}

/**
 * A link the app was opened with is a pairing link (`labib://pair?...`): the pairing screen reads such a link as it
 * arrives, so one opened while that screen is already showing (the same link again after Cancel) still asks to pair.
 */
export function isPairLink(url: string | null | undefined): url is string {
  return typeof url === 'string' && url.trim().toLowerCase().startsWith(PAIR_URL_SCHEME);
}

/** The address a person types, as host and port: `192.168.1.5`, `192.168.1.5:7890`, `http://mac.tail1234.ts.net:7890`, `[fe80::1]:7890`. */
export function parseAddress(raw: string): { host: string; port: number } | null {
  let s = raw.trim().replace(/^[a-z]+:\/\//i, '').replace(/[/?#].*$/, '');
  if (!s) return null;
  let port = DEFAULT_GATEWAY_PORT;
  const bracket = /^\[([^\]]+)\](?::(\d+))?$/.exec(s);
  if (bracket) {
    s = bracket[1]!;
    if (bracket[2]) port = Number(bracket[2]);
  } else if ((s.match(/:/g) ?? []).length === 1) {
    const [h, p] = s.split(':') as [string, string];
    if (!/^\d+$/.test(p)) return null;
    s = h;
    port = Number(p);
  }
  // a name or an address, nothing else (no spaces, no quotes)
  if (!/^[A-Za-z0-9._:-]+$/.test(s) || !Number.isInteger(port) || port < 1 || port > 65535) return null;
  return { host: plainIp(s) || s, port };
}

/**
 * Pairing by typing: the computer's address and the code. There is no key in this (it is in the QR), so it can only
 * pair where the computer answers plain requests: itself, or over Tailscale. On the same Wi-Fi the gateway answers
 * nothing but its encrypted door, which needs the key: scan the QR or paste the link there.
 */
export function manualPairing(address: string, code: string): PairParse {
  const where = parseAddress(address);
  if (!where) return { ok: false, reason: address.trim() ? 'bad_address' : 'empty' };
  const digits = cleanCode(code);
  if (!isCode(digits)) return { ok: false, reason: 'bad_code' };
  return { ok: true, info: { hosts: [where.host], port: where.port, code: digits, hostName: where.host } };
}

/** control and direction characters a link could hide in a name or an address to make it read as another */
const HIDDEN = /[\u0000-\u001f\u007f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g;
/** left-to-right isolate: an address inside an Arabic sentence keeps its own order (the phone's `<bdi>`) */
const ltr = (s: string): string => `\u2066${s}\u2069`;

/**
 * What a pairing link's confirm step shows: the computer's name as the link gives it, and where the link really points,
 * so a link named "My laptop" that points somewhere else says so. `where` is the addresses it names (up to three, the
 * rest as "…"), or null when it reaches the computer only through Labib Connect.
 */
export function pairShown(info: PairInfo): { name: string; where: string | null } {
  const clean = (s: string, max: number) => s.replace(HIDDEN, '').trim().slice(0, max);
  const hosts = info.hosts.map((h) => clean(h, 64)).filter(Boolean);
  const where = hosts.length ? ltr(hosts.slice(0, 3).join(', ') + (hosts.length > 3 ? ', …' : '')) : null;
  return { name: clean(info.hostName, 80) || 'Labib', where };
}

/** Whether pairing with this has to go through the encrypted channel (a key is pinned), or can only be plain. */
export function isEncrypted(info: PairUrlInfo): boolean {
  return !!info.connectKey;
}

/** For the pairing screen: whether typing could ever work for this address (no key, so not on the Wi-Fi). */
export function canPairPlain(host: string): boolean {
  return hostKind(host) !== 'lan';
}

/**
 * The link again, as the QR holds it (protocol `buildPairUrl`): addresses, port, pairing code, name, and the key and
 * room when there are, plus `&d=<device id>` for a cloud computer's link. It holds the live pairing code: never log it.
 */
export const pairLink = (info: PairInfo): string => buildPairUrl(info) + (info.deviceId ? `&d=${info.deviceId}` : '');

/**
 * What Android's back button does on the pairing screen. The screen is often the app's only one (nothing paired yet), so
 * a back the screen does not handle leaves the app, and that must happen only from its first view. Anywhere deeper (the
 * camera, the paste box, a question, an error, a pairing under way) back goes one step in, and while a pairing is under
 * way it stops it.
 *  - `cancel`: a pairing is under way: stop it
 *  - `home`: the camera, the paste box or the typed address: back to the three ways to start
 *  - `idle`: a question or an error shown over the three ways: clear it
 *  - `leave`: the first view: the system's own back (the screen before it, or the app)
 */
export type PairBack = 'cancel' | 'home' | 'idle' | 'leave';
export function pairBack(s: { mode: 'home' | 'scan' | 'paste' | 'manual'; phase: 'idle' | 'confirm' | 'working' | 'error' }): PairBack {
  if (s.phase === 'working') return 'cancel';
  if (s.mode !== 'home') return 'home';
  if (s.phase === 'confirm' || s.phase === 'error') return 'idle';
  return 'leave';
}

/**
 * `fetch` that also stops when `signal` aborts: a pairing can be cancelled by the person while its request is out (the
 * client's `pairWithCode` makes a signal of its own for its time limit; either one stops it). An aborted request
 * rejects with an `AbortError`, as a fetch does.
 */
export function fetchWithSignal(fetchImpl: typeof fetch, signal: AbortSignal): typeof fetch {
  return ((input: Parameters<typeof fetch>[0], init: RequestInit = {}) => {
    const both = new AbortController();
    const stop = (): void => both.abort();
    const own = init.signal;
    if (signal.aborted || own?.aborted) both.abort();
    signal.addEventListener('abort', stop, { once: true });
    own?.addEventListener('abort', stop, { once: true });
    return fetchImpl(input, { ...init, signal: both.signal }).finally(() => {
      signal.removeEventListener('abort', stop);
      own?.removeEventListener('abort', stop);
    });
  }) as typeof fetch;
}

/** Whether an error is a request that was aborted (the person's own cancel): nothing to tell them. */
export const isAbort = (e: unknown): boolean => (e as { name?: string } | null)?.name === 'AbortError';
