/**
 * How the phone reaches a computer right now, and the one place that chooses (docs/PLAN.md, section 2: the phone talks
 * to its computer over an end-to-end encrypted channel, straight on the same network, or through the relay when it
 * isn't). Every step is the client package's: `probeHosts` finds which address answers (best route first: the same
 * Wi-Fi, then Tailscale), `directSession` and `relaySession` are the encrypted channel to it (the computer's key
 * pinned from the QR, so only the real computer can open it), `relayFetch` turns a channel into a fetch and
 * `RelaySession.openSocket` gives the gateway client its WebSocket.
 *
 * Without a key (paired by typing an address) there is no channel: plain requests to an address that answers them.
 */
import {
  GatewayError, RelaySession, directSession, pathOfUrl, probeHosts, relayFetch, relaySession, type ProbeOptions, type WebSocketLike,
} from '@appubot/client';
import { connectUrl, fromBase64Url, hostRoute, hostUrl, type NetRoute } from '@appubot/protocol';

/** What a route needs of a computer: the facts from the QR. */
export interface RouteInfo {
  hosts: readonly string[];
  port: number;
  connectId?: string;
  /** base64url X25519 public key of the computer, as the QR carries it */
  connectKey?: string;
}

export interface Route {
  /** `wifi` / `tailscale` / `local`: straight to the computer; `relay`: through Labib Connect; `plain`: no channel (no key) */
  kind: 'wifi' | 'tailscale' | 'local' | 'relay' | 'plain';
  /** the gateway's base URL for this route (`http://host:port`, or `connect://room`) */
  baseUrl: string;
  /** the address that answered (not for the relay) */
  host?: string;
  /** requests for this route (pairing, health, uploads): through the channel where there is one */
  fetch: typeof fetch;
  /** where the gateway client's WebSocket comes from: the channel's, or the platform's own when there is no channel */
  openSocket?: (url: string) => WebSocketLike;
}

/** The pieces a route is made of: the client package's, replaceable in tests. */
export interface RouteDeps {
  direct(host: string, port: number, macKey: Uint8Array): RelaySession;
  relay(connectId: string, macKey: Uint8Array): RelaySession;
  probe(hosts: readonly string[], port: number, o: ProbeOptions): Promise<{ host: string; baseUrl: string } | null>;
  plainFetch: typeof fetch;
}

export const realRouteDeps: RouteDeps = {
  direct: (host, port, macKey) => directSession({ host, port, macKey }),
  relay: (connectId, macKey) => relaySession({ connectId, macKey }),
  probe: probeHosts,
  plainFetch: (...a) => fetch(...a),
};

const KIND: Record<NetRoute, Route['kind']> = { lan: 'wifi', tailscale: 'tailscale', local: 'local', connect: 'relay', cloud: 'relay' };

/** The computer's key as bytes: 32 of them, or none (a key that is not one is not trusted to pin). */
export function keyBytes(connectKey: string | undefined): Uint8Array | null {
  if (!connectKey) return null;
  const k = fromBase64Url(connectKey);
  return k && k.length === 32 ? k : null;
}

/** Whether a route is straight to the computer (not through the relay). */
export const isDirect = (r: Pick<Route, 'kind'>): boolean => r.kind !== 'relay';

/**
 * The route to use now: an address that answers (the one that worked last first, then by route), else the relay
 * when the computer has a Connect room. Throws a `GatewayError` the screens can word: the relay's own (`no_host`,
 * `busy`, `connect_failed`, ...) when that was tried last, else `unreachable`.
 *
 * `direct: false` skips the addresses (the relay only: what a phone does after the network changed under it and the
 * addresses it knew no longer answer).
 */
export async function findRoute(info: RouteInfo, o: { prefer?: string; direct?: boolean; deps?: RouteDeps; probe?: ProbeOptions } = {}): Promise<Route> {
  const deps = o.deps ?? realRouteDeps;
  const key = keyBytes(info.connectKey);
  let relayError: GatewayError | null = null;

  if (o.direct !== false && info.hosts.length) {
    const probe: ProbeOptions = { prefer: o.prefer, fetchImpl: deps.plainFetch, ...o.probe };
    // with a key every address is tried through its encrypted channel (nothing crosses the Wi-Fi in the clear)
    if (key) probe.fetchFor = (host) => relayFetch(() => deps.direct(host, info.port, key));
    const found = await deps.probe(info.hosts, info.port, probe);
    if (found) {
      const kind = KIND[hostRoute(found.host)];
      if (key) {
        const session = () => deps.direct(found.host, info.port, key);
        return { kind, baseUrl: found.baseUrl, host: found.host, fetch: relayFetch(session), openSocket: (url) => session().openSocket(pathOfUrl(url)) };
      }
      return { kind: 'plain', baseUrl: found.baseUrl, host: found.host, fetch: deps.plainFetch };
    }
  }

  if (key && info.connectId) {
    const session = () => deps.relay(info.connectId!, key);
    try {
      await session().ready;
      return { kind: 'relay', baseUrl: connectUrl(info.connectId), fetch: relayFetch(session), openSocket: (url) => session().openSocket(pathOfUrl(url)) };
    } catch (e) {
      relayError = e instanceof GatewayError ? e : new GatewayError('connect_failed', e instanceof Error ? e.message : String(e));
    }
  }

  throw relayError ?? new GatewayError('unreachable', 'Couldn’t reach your computer.');
}

/** `http://host:port` for a host (an IPv6 address in brackets), for showing where a route goes. */
export const routeUrl = (host: string, port: number): string => hostUrl(host, port);
