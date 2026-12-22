/**
 * Where the phone stands with the active computer, and what to tell the person about it. The link
 * (platform/link.ts) moves it; the screens only read it.
 */
import { GatewayError } from '@appubot/client';
import type { Route } from './route';
import type { MessageKey } from './i18n';

export type Conn =
  /** no computer paired */
  | { phase: 'none' }
  /** looking for an address that answers, or joining the relay */
  | { phase: 'finding' }
  | { phase: 'connecting'; route: Route['kind'] }
  | { phase: 'connected'; route: Route['kind']; protocolVersion: number }
  /** it was connected and the line dropped: trying again */
  | { phase: 'reconnecting'; route: Route['kind'] | null }
  /** no route found (the computer is off, asleep, or out of reach); `code` is a `GatewayError` code */
  | { phase: 'offline'; code: string }
  /** the computer no longer knows this phone (it was removed there): pair again */
  | { phase: 'unauthorized' }
  /** this app and the computer speak different protocols: `update` says which one needs updating, when known */
  | { phase: 'incompatible'; update: 'client' | 'server' | null };

export const isConnected = (c: Conn): c is Extract<Conn, { phase: 'connected' }> => c.phase === 'connected';

/** The words for a state (a short line for the status strip). */
export function connLabel(c: Conn): MessageKey {
  switch (c.phase) {
    case 'none': return 'conn.none';
    case 'finding': return 'conn.finding';
    case 'connecting': return 'conn.connecting';
    case 'connected': return 'conn.connected';
    case 'reconnecting': return 'conn.reconnecting';
    case 'offline': return 'conn.offline';
    case 'unauthorized': return 'conn.unauthorized';
    case 'incompatible': return c.update === 'client' ? 'conn.incompatible.client' : c.update === 'server' ? 'conn.incompatible.server' : 'conn.incompatible';
  }
}

/** How the connection runs, in the words of the settings and the computers list. */
export function routeLabel(kind: Route['kind']): MessageKey {
  switch (kind) {
    case 'wifi': return 'route.wifi';
    case 'tailscale': return 'route.tailscale';
    case 'local': return 'route.local';
    case 'relay': return 'route.relay';
    case 'cloud': return 'route.cloud';
    case 'plain': return 'route.plain';
  }
}

const KNOWN = new Set([
  'no_host', 'busy', 'connect_failed', 'unreachable', 'bad_code', 'pair_failed', 'timeout', 'incompatible', 'sign_in_required', 'not_connected', 'closed', 'disconnected', 'limit', 'desktop_only', 'home_elsewhere',
  // the computer's own refusals (its RpcError codes)
  'forbidden', 'not_found', 'unavailable', 'unsupported', 'update_required', 'too_large',
  // the phone's own
  'no_opener', 'plain_refused',
]);

/**
 * The app string for an error from the client (pairing, a call, a route) or the computer: by its code, else the generic
 * one. The error's own message is English (or the computer's words), so it is never put into a sentence the person reads.
 */
export function errorKey(e: unknown): MessageKey {
  const code = errorCode(e);
  return KNOWN.has(code) ? (`err.${code}` as MessageKey) : 'err.generic';
}

/**
 * The computer's own words for a refused pairing ("The pairing code expired…", "…already has 3 devices paired…"), shown
 * under the app's general line, so a refusal says which of its several reasons it was. Only for pairing; the client's own
 * `Pairing failed (409)` says nothing the app's line does not, so it is left out.
 */
export function pairingDetail(e: unknown): string | undefined {
  if (!(e instanceof GatewayError) || (e.code !== 'pair_failed' && e.code !== 'bad_code')) return undefined;
  const words = e.message.trim();
  return words && !/^Pairing failed \(\d+\)$/.test(words) ? words.slice(0, 200) : undefined;
}

/** A `GatewayError`'s code, or the `code` of the phone's own coded errors (`codedError`). */
export const errorCode = (e: unknown): string => {
  if (e instanceof GatewayError) return e.code;
  const code = e instanceof Error ? (e as Error & { code?: unknown }).code : undefined;
  return typeof code === 'string' ? code : '';
};

/** An error the screens tell by its code (`errorKey`), not by its message. */
export const codedError = (code: string): Error => Object.assign(new Error(code), { code });

/** Whether a failed call may be sent again as it is (the line failed, not the computer's answer). */
export function isTransient(e: unknown): boolean {
  return ['disconnected', 'timeout', 'not_connected', 'closed'].includes(errorCode(e));
}
