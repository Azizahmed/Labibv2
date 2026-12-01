/**
 * Where the phone may talk without TLS. Plain `http://` and `ws://` carry the end-to-end encrypted channel to a
 * computer on the same Wi-Fi, over Tailscale or on this device, and nothing else: an address on the internet gets
 * only `https://` / `wss://`.
 *
 * Android's network security config (app.config.js `withLocalNetwork`) can name domains but not address ranges, so it
 * cannot hold "192.168.0.0/16" by itself. It refuses plain traffic to Labib's own servers, and the app holds every other
 * plain request to this rule: `installPlainGuard` (platform/plainGuard.ts, from index.js) wraps `fetch`, `XMLHttpRequest` and
 * `WebSocket`, so no screen or library can reach past it.
 */
import { hostOfUrl, isLoopbackAddress, isPrivateLanAddress, isTailscaleAddress, plainIp } from '@appubot/protocol';

/** names that only ever resolve on the local network (mDNS, Tailscale's MagicDNS, the home-network and private TLDs) */
const LOCAL_NAME = /(^|\.)(local|ts\.net|home\.arpa|lan|internal)\.?$/;

/** A host the phone may reach in the clear: loopback, a private or link-local address, Tailscale, or a local name. */
export function isLocalHost(raw: string): boolean {
  const h = plainIp(raw);
  // only what a host can hold: a backslash, `@`, space or control character would let a URL parser read another host
  if (!h || !/^[a-z0-9.:-]+$/.test(h)) return false;
  if (isLoopbackAddress(h) || isPrivateLanAddress(h) || isTailscaleAddress(h)) return true;
  if (/^[\d.]+$/.test(h) || h.includes(':')) return false; // any other address literal is on the internet
  // a single-label name ("desktop-7k2") is the local network's own; a dotted one must be a local name
  return /^[a-z0-9-]+$/.test(h) || LOCAL_NAME.test(h);
}

/** Whether a request to `url` may go: anything over TLS (or not over the network), and plain only to a local host. */
export function plainAllowed(url: string): boolean {
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(url.trim())?.[1]?.toLowerCase();
  if (scheme !== 'http' && scheme !== 'ws') return true;
  return isLocalHost(hostOfUrl(url));
}

export class PlainRefused extends Error {
  readonly code = 'plain_refused';
  constructor(url: string) {
    super(`Plain ${/^ws/i.test(url) ? 'ws' : 'http'} to a host outside the local network is refused`);
    this.name = 'PlainRefused';
  }
}

type Globals = {
  fetch?: (input: unknown, init?: unknown) => Promise<unknown>;
  XMLHttpRequest?: { prototype: { open: (...a: unknown[]) => void } };
  WebSocket?: new (url: string, ...rest: unknown[]) => object;
};

const urlOf = (input: unknown): string =>
  typeof input === 'string' ? input : input && typeof input === 'object' && 'url' in input ? String((input as { url: unknown }).url) : String(input);

/** Wraps `fetch`, `XMLHttpRequest.open` and `WebSocket` on `g` so a plain request outside the local network throws. */
export function installPlainGuard(g: Globals = globalThis as unknown as Globals): void {
  const fetchFn = g.fetch;
  if (fetchFn && !(fetchFn as { guarded?: true }).guarded) {
    const guarded = (input: unknown, init?: unknown) => {
      const url = urlOf(input);
      return plainAllowed(url) ? fetchFn(input, init) : Promise.reject(new PlainRefused(url));
    };
    g.fetch = Object.assign(guarded, { guarded: true as const });
  }
  const xhr = g.XMLHttpRequest?.prototype;
  if (xhr && !(xhr.open as { guarded?: true }).guarded) {
    const open = xhr.open;
    xhr.open = Object.assign(function (this: unknown, ...a: unknown[]) {
      const url = String(a[1]);
      if (!plainAllowed(url)) throw new PlainRefused(url);
      return open.apply(this, a);
    }, { guarded: true as const });
  }
  const Ws = g.WebSocket;
  if (Ws && !(Ws as { guarded?: true }).guarded) {
    const Guarded = class extends Ws {
      static guarded = true as const;
      constructor(url: string, ...rest: unknown[]) {
        if (!plainAllowed(String(url))) throw new PlainRefused(String(url));
        super(url, ...rest);
      }
    };
    g.WebSocket = Guarded;
  }
}
