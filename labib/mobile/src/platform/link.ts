/**
 * The phone's connection to one computer: finds a route (core/route.ts), drives the client package's `GatewayClient`
 * over it, and keeps it alive. The client reconnects by itself with backoff and resumes the event stream from its last
 * sequence; this adds what only the phone knows about the network: when the line stays down it looks for the route
 * again (the Wi-Fi was left, the Tailscale address changed) and `retarget`s the same client to the new one, and when
 * the app comes back to the front it reconnects at once and says it is in front (`devices.presence`) so the computer
 * sends no notifications for what the phone is showing.
 */
import { CLOUD_READY_TIMEOUT_MS, GatewayClient, type ConnectionState } from '@appubot/client';
import { PRESENCE_EVERY_MS, type DeviceIdentity, type FileAttachment, type EventName, type MethodName, type MethodParams, type MethodResult } from '@appubot/protocol';
import type { Computer } from '../core/computers';
import { calmConn, type CalmConn } from '../core/calmConn';
import type { Conn } from '../core/conn';
import { supportsPush } from '../core/push';
import { fileRequestUrl, findRoute, type Route, type RouteDeps } from '../core/route';

export interface LinkHandlers {
  onConn(conn: Conn): void;
  /** every event of the computer, `hello` (the snapshot) included */
  onEvent(event: EventName | 'hello', payload: unknown): void;
  /**
   * the first hello of a connection, and whether it continued the stream the phone had (`false`: refetch what is on
   * screen); `bootId`: the computer's run (a new one after it switched workspaces and restarted its core)
   */
  onHello(info: { resumed: boolean; protocolVersion: number; bootId: string | null }): void;
  /** an address answered: remember it (tried first next time) */
  onHost(host: string): void;
  /** the computer couldn't be reached, tried in full: said each time, while this goes on trying */
  onLost?(): void;
}

/** The line is up (read afresh each time: the client's state moves while a call is awaited). */
const isUp = (c: GatewayClient): boolean => c.state === 'connected';

/** how long the line may stay down before the route is looked for again */
const REROUTE_AFTER_MS = 6000;
/** between looks for a route while none is found */
const RETRY_MS = [2000, 4000, 8000, 15000, 30000];

export class ComputerLink {
  client: GatewayClient | null = null;
  private route: Route | null = null;
  private stopped = false;
  private foregrounded = true;
  private retry = 0;
  private timers = new Set<ReturnType<typeof setTimeout>>();
  private presenceTimer: ReturnType<typeof setInterval> | null = null;
  private reroutePending = false;
  private rerouteTimer: ReturnType<typeof setTimeout> | null = null;
  private unsubscribe: (() => void)[] = [];
  /** what the status strip is told: a drop that is over within a few seconds is not worth a word (core/calmConn.ts) */
  private calm: CalmConn;

  constructor(
    private computer: Computer,
    private token: string,
    private device: DeviceIdentity,
    private on: LinkHandlers,
    private deps?: RouteDeps,
  ) {
    this.calm = calmConn((conn) => this.on.onConn(conn));
  }

  /** Find a route and connect. Safe to call again after `stop`. */
  async start(): Promise<void> {
    this.stopped = false;
    this.calm.push({ phase: 'finding' });
    let route: Route;
    try {
      route = await findRoute(this.computer, { prefer: this.computer.lastHost, deps: this.deps });
    } catch (e) {
      if (this.stopped) return;
      this.calm.push({ phase: 'offline', code: (e as { code?: string })?.code ?? 'unreachable' });
      this.later(() => { void this.start(); }, RETRY_MS[Math.min(this.retry++, RETRY_MS.length - 1)]!);
      this.on.onLost?.();
      return;
    }
    if (this.stopped) return;
    this.retry = 0;
    this.useRoute(route);
    this.open(route);
  }

  private useRoute(route: Route): void {
    this.route = route;
    if (route.host) this.on.onHost(route.host);
  }

  private open(route: Route): void {
    const client = new GatewayClient({
      baseUrl: route.baseUrl,
      token: this.token,
      device: this.device,
      // a cloud computer asleep is woken by the connection itself: its first answer may take minutes
      ...(route.kind === 'cloud' ? { connectTimeoutMs: CLOUD_READY_TIMEOUT_MS + 10_000 } : {}),
      // the channel's socket (always the live route's, which may change under the client), else the platform's own
      openSocket: (url) => (this.route?.openSocket ? this.route.openSocket(url) : new (globalThis as unknown as { WebSocket: new (u: string) => never }).WebSocket(url)),
    });
    this.client = client;
    this.unsubscribe.push(
      client.onState((s) => this.onState(client, s)),
      client.onAny((event, payload) => {
        this.on.onEvent(event as EventName | 'hello', payload);
        if ((event as string) === 'hello') this.onHello(client);
      }),
    );
    this.calm.push({ phase: 'connecting', route: route.kind });
    client.connect();
  }

  private onState(client: GatewayClient, s: ConnectionState): void {
    if (client !== this.client || this.stopped) return;
    const kind = this.route?.kind ?? 'relay';
    switch (s) {
      case 'idle':
      case 'closed':
        return;
      case 'connecting':
        this.calm.push({ phase: 'connecting', route: kind });
        return;
      case 'connected':
        this.clearReroute();
        this.calm.push({ phase: 'connected', route: kind, protocolVersion: client.protocolVersion });
        return;
      case 'reconnecting':
        this.calm.push({ phase: 'reconnecting', route: kind });
        this.scheduleReroute();
        return;
      case 'unauthorized':
        this.clearReroute();
        this.calm.push({ phase: 'unauthorized' });
        return;
      case 'incompatible':
        this.clearReroute();
        this.calm.push({ phase: 'incompatible', update: client.updateNeeded });
        return;
    }
  }

  private onHello(client: GatewayClient): void {
    this.on.onHello({ resumed: client.resumed, protocolVersion: client.protocolVersion, bootId: client.bootId });
    this.sendPresence(true);
  }

  /* ---------- the line stays down: look for a route again ---------- */

  private scheduleReroute(): void {
    if (this.rerouteTimer || this.reroutePending) return;
    this.rerouteTimer = setTimeout(() => { this.rerouteTimer = null; void this.reroute(); }, REROUTE_AFTER_MS);
  }

  private clearReroute(): void {
    if (this.rerouteTimer) clearTimeout(this.rerouteTimer);
    this.rerouteTimer = null;
  }

  private async reroute(): Promise<void> {
    const client = this.client;
    if (!client || this.stopped || isUp(client) || this.reroutePending) return;
    // the computer's answer is on its way (a big account on a slow link): starting over would begin it from zero
    if (client.arriving) { this.scheduleReroute(); return; }
    this.reroutePending = true;
    try {
      const route = await findRoute(this.computer, { prefer: this.route?.host ?? this.computer.lastHost, deps: this.deps });
      if (this.stopped || client !== this.client || isUp(client) || client.arriving) return;
      // a cloud computer always has an address: that its line stayed down this long says it doesn't answer
      if (route.kind === 'cloud') this.on.onLost?.();
      if (this.stopped) return;
      const changed = route.baseUrl !== this.route?.baseUrl;
      this.useRoute(route);
      // the same client moves to the new address (keeping its place in the event stream); the same address just tries again
      if (changed) client.retarget(route.baseUrl);
      else client.reconnectNow();
    } catch {
      // still nowhere: the client keeps backing off, and this looks again
      if (!this.stopped && client === this.client && !isUp(client)) this.on.onLost?.();
    } finally {
      this.reroutePending = false;
      if (!this.stopped && this.client === client && !isUp(client)) this.scheduleReroute();
    }
  }

  /* ---------- the app in front or not ---------- */

  /** The app came to the front (or left it). */
  setForeground(front: boolean): void {
    this.foregrounded = front;
    const client = this.client;
    if (!client || this.stopped) return;
    if (front && !isUp(client) && client.state !== 'unauthorized') {
      // back from the background: a socket the OS suspended is dead; don't wait out the backoff
      void this.reroute().finally(() => { if (!isUp(client) && !client.arriving) client.reconnectNow(); });
    }
    this.sendPresence(front);
  }

  private sendPresence(front: boolean): void {
    const client = this.client;
    if (this.presenceTimer) clearInterval(this.presenceTimer);
    this.presenceTimer = null;
    if (!client || !isUp(client) || !supportsPush(client.protocolVersion)) return;
    const say = (foreground: boolean) => { client.call('devices.presence', { foreground }, { background: true }).catch(() => undefined); };
    say(front);
    // in front: said again every PRESENCE_EVERY_MS (a word older than PRESENCE_TTL_MS counts as gone)
    if (front && this.foregrounded) this.presenceTimer = setInterval(() => say(true), PRESENCE_EVERY_MS);
  }

  /* ---------- calls ---------- */

  call<M extends MethodName>(method: M, params?: MethodParams<M>, opts?: { timeoutMs?: number; background?: boolean }): Promise<MethodResult<M>> {
    if (!this.client) return Promise.reject(Object.assign(new Error('Not connected'), { code: 'not_connected' }));
    return this.client.call(method, params, opts);
  }

  /**
   * A file the computer holds (a picture or a file the bot sent), read through the live route: inside the encrypted
   * channel when there is one (the computer answers nothing else from the network), else straight. Throws when the
   * line is down or the computer refuses. The token goes in the header only (`fileRequestUrl`).
   */
  async fetchBytes(file: Pick<FileAttachment, 'url'> | string): Promise<{ bytes: Uint8Array; type: string }> {
    const route = this.route;
    if (!this.client || !route) throw Object.assign(new Error('Not connected'), { code: 'not_connected' });
    const res = await route.fetch(fileRequestUrl(route.baseUrl, file), { headers: { Authorization: `Bearer ${this.token}` } });
    if (!res.ok) throw Object.assign(new Error(`The computer answered ${res.status}`), { code: 'file_failed' });
    return { bytes: new Uint8Array(await res.arrayBuffer()), type: res.headers.get('content-type') ?? '' };
  }

  /** the computer's run as its last hello named it (a workspace switch restarts its core: a new one) */
  get bootId(): string | null { return this.client?.bootId ?? null; }

  /** Try the connection again now (the person asked). */
  retryNow(): void {
    if (!this.client) { void this.start(); return; }
    void this.reroute().finally(() => { if (this.client && !isUp(this.client) && !this.client.arriving) this.client.reconnectNow(); });
  }

  private later(fn: () => void, ms: number): void {
    const t = setTimeout(() => { this.timers.delete(t); fn(); }, ms);
    this.timers.add(t);
  }

  /** Close everything (another computer was chosen, or this one was unpaired). */
  stop(): void {
    this.stopped = true;
    this.clearReroute();
    this.calm.dispose();
    for (const t of this.timers) clearTimeout(t);
    this.timers.clear();
    if (this.presenceTimer) clearInterval(this.presenceTimer);
    this.presenceTimer = null;
    for (const u of this.unsubscribe) u();
    this.unsubscribe = [];
    this.client?.close();
    this.client = null;
    this.route = null;
  }
}
