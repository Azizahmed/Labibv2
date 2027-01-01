/**
 * The computer's control API: what the backend calls at `<publicUrl>/control/<route>` with `Authorization: Bearer
 * <control token>` (docs/contracts/backend-api.md, section 5; labib/server's `HttpControl` is the caller). Served on the
 * gateway's own port (`CoreDeps.edge`), before the gateway's peer rules, because the backend is not a paired device: the
 * token is all that admits it.
 *
 *   POST /control/bootstrap        the public address, host name, owner's locale, logins, credit; answers the keys to pin
 *   POST /control/pairing          a pairing code for a device (owner or full, a team member's), answers what the app needs
 *   POST /control/state            ok | on-hold | export-only (+ logins, credit)
 *   POST /control/prepare          drain turns, pause routines and Telegram's webhooks, flush: the computer is about to stop
 *   POST /control/locale           the owner's time zone and locale
 *   POST /control/members/revoke   a removed team member's devices lose the computer
 *   POST /control/members/suspend  a suspended member's devices lose the computer until they are let back in
 *   POST /control/members/role     their devices follow a role change
 *   POST /control/devices/revoke   one paired device (by its id, or the id it paired as)
 *   POST /control/devices/save     the paired devices as kept (a repair reads them before a restore)
 *   POST /control/devices/restore  ... and merges them back after it
 *   POST /control/desktop          a signed link to the screen's VNC socket (`/websockify`, 60 s)
 *   GET  /control/status           what keeps it awake, for the backend's own checks
 *   GET  /control/health
 */
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { connect as netConnect } from 'node:net';
import { join } from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocketServer, type WebSocket } from 'ws';
import { z } from 'zod';
import {
  ControlBootstrapRequestSchema, ControlDevicesRestoreRequestSchema, ControlLocaleRequestSchema, ControlMemberRevokeRequestSchema,
  ControlMemberRoleRequestSchema, ControlMemberSuspendRequestSchema, ControlPairingRequestSchema, ControlPrepareRequestSchema, ControlStateRequestSchema, toBase64Url,
  type CloudGatewayState,
} from '@appubot/protocol';
import type { Core } from '../../desktop/src/main/core/app';
import type { CloudDeps, GatewayEdge } from '../../desktop/src/main/core/context';
import { writeFileAtomic } from '../../desktop/src/main/core/store';
import { RpcError, errMsg, type Logger } from '../../desktop/src/main/core/util';
import type { HeadlessConfig } from './config';
import { LocaleError, type LocaleState } from './locale';
import { pulse } from './pulse';
import { SCREEN_PREFIX, screenProxy } from './screen';

/** the most a `prepare` waits for turns to finish: the backend's own wait for the answer is 120 s */
const PREPARE_GRACE_MAX_MS = 100_000;
const BODY_MAX = 4 * 1024 * 1024;
const DESKTOP_TTL_DEFAULT_S = 60;
/** a high-definition screen link (voxl, `/screen/`) stays good this long: its page reconnects with the same token */
const SCREEN_TTL_S = 8 * 3600;
const DESKTOP_SOCKETS_MAX = 3;
export const DESKTOP_PATH = '/websockify';

/** what the bootstrap told, kept so a restart (a stopped computer starting again) knows its own address without being told twice */
interface BootstrapFile { publicUrl: string; backendUrl?: string; hostName?: string; /** LABIB: `CloudDeps.formerUrls` */ formerUrls?: string[] }
/** how many addresses a computer that moved more than once remembers */
const FORMER_URLS_MAX = 8;

const DesktopRequestSchema = z.object({ ttlSec: z.number().int().min(5).max(600).optional() });
/** `person`: the person removed it (absent: the backend made room for another device) */
const DeviceRevokeSchema = z.object({ id: z.string().min(1).max(120), person: z.boolean().optional() });

export type Reply = [status: number, body: unknown];
const ok = (body: unknown = { ok: true }): Reply => [200, body];
const fail = (status: number, code: string, message: string): Reply => [status, { error: { code, message } }];

const digest = (s: string): Buffer => createHash('sha256').update(s).digest();

export interface ControlOptions {
  cfg: HeadlessConfig;
  cloud: CloudDeps;
  locale: LocaleState;
  log: Logger;
  /** null while the core is still being made */
  core: () => Core | null;
  now?: () => number;
}

export class ControlApi {
  private started = Date.now();
  /** `prepare` ran: the computer is on its way down; `state: ok` undoes it */
  private prepared = false;
  private now: () => number;

  constructor(private o: ControlOptions) {
    this.now = o.now ?? Date.now;
    // the address told at an earlier start (or in the environment) is this computer's until the backend says another
    const file = join(o.cfg.systemDir, 'cloud-bootstrap.json');
    try {
      if (existsSync(file)) {
        const b = JSON.parse(readFileSync(file, 'utf8')) as Partial<BootstrapFile>;
        if (b.publicUrl) o.cloud.publicUrl = b.publicUrl;
        if (b.backendUrl) o.cloud.backendUrl = b.backendUrl;
        if (Array.isArray(b.formerUrls)) o.cloud.formerUrls = b.formerUrls.filter((u) => typeof u === 'string').slice(0, FORMER_URLS_MAX);
      }
    } catch { /* told again at the next bootstrap */ }
    if (!o.cloud.publicUrl && o.cfg.publicUrl) o.cloud.publicUrl = o.cfg.publicUrl;
  }

  /** the control token matches (constant time: the token is the only thing between the internet and these routes) */
  authorized(header: string | undefined): boolean {
    const m = /^Bearer (.+)$/i.exec(header ?? '');
    return !!m && timingSafeEqual(digest(m[1]!.trim()), digest(this.o.cfg.controlToken));
  }

  /** a signed `/websockify` token: `<expiry ms>.<mac>`; only this process's control token can make one */
  desktopToken(ttlSec: number): { token: string; expiresAt: number } {
    const expiresAt = this.now() + ttlSec * 1000;
    return { token: `${expiresAt}.${this.mac(expiresAt)}`, expiresAt };
  }
  desktopTokenValid(token: string | null): boolean { return this.tokenValid(token, 'desktop'); }

  /** a signed `/screen/` token (voxl's page): the same shape under its own key, so one kind never opens the other */
  screenToken(ttlSec: number): { token: string; expiresAt: number } {
    const expiresAt = this.now() + ttlSec * 1000;
    return { token: `${expiresAt}.${this.mac(expiresAt, 'screen')}`, expiresAt };
  }
  screenTokenValid(token: string | null): boolean { return this.tokenValid(token, 'screen'); }

  private tokenValid(token: string | null, kind: 'desktop' | 'screen'): boolean {
    const [exp, mac] = (token ?? '').split('.');
    const at = Number(exp);
    if (!mac || !Number.isFinite(at) || at < this.now()) return false;
    return timingSafeEqual(digest(mac), digest(this.mac(at, kind)));
  }
  private mac(expiresAt: number, kind: 'desktop' | 'screen' = 'desktop'): string {
    return createHmac('sha256', `${kind}:${this.o.cfg.controlToken}`).update(String(expiresAt)).digest('base64url');
  }

  /** one call: the HTTP method, the path after `/control` and the parsed JSON body */
  async handle(method: string, path: string, body: unknown): Promise<Reply> {
    const core = this.o.core();
    try {
      if (method === 'GET' && path === '/health') return ok({ ok: true, healthy: !!core, ...(core ? { version: core.ctx.deps.version } : {}) });
      if (!core) return fail(503, 'starting', 'The computer is still starting.');
      if (method === 'GET' && path === '/status') return ok(this.status(core));
      if (method !== 'POST') return fail(405, 'method_not_allowed', 'Use POST.');
      switch (path) {
        case '/bootstrap': return await this.bootstrap(core, body);
        case '/pairing': return await this.pairing(core, body);
        case '/state': return await this.state(core, body);
        case '/prepare': return await this.prepare(core, body);
        case '/locale': return ok(this.o.locale.set(ControlLocaleRequestSchema.parse(body ?? {})));
        case '/members/revoke': return ok({ revoked: core.ctx.s.devices.revokeMember(ControlMemberRevokeRequestSchema.parse(body).memberId) });
        // LABIB: the members panel: a suspended member's devices go and none pairs for them until they are let back in
        case '/members/suspend': {
          const r = ControlMemberSuspendRequestSchema.parse(body);
          return ok({ revoked: core.ctx.s.devices.setMemberSuspended(r.memberId, r.suspended), suspended: r.suspended });
        }
        case '/members/role': {
          const r = ControlMemberRoleRequestSchema.parse(body);
          return ok({ updated: core.ctx.s.devices.setMemberRole(r.memberId, r.role) });
        }
        case '/devices/revoke': return this.revokeDevice(core, body);
        case '/devices/save': return ok(core.ctx.s.devices.snapshot());
        case '/devices/restore': return ok(core.ctx.s.devices.mergeSnapshot(ControlDevicesRestoreRequestSchema.parse(body).snapshot));
        case '/desktop': return await this.desktop(body);
        default: return fail(404, 'not_found', `No such control route: ${path}`);
      }
    } catch (e) {
      if (e instanceof z.ZodError) return fail(400, 'invalid_request', e.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; ').slice(0, 300));
      if (e instanceof LocaleError) return fail(400, 'invalid_request', e.message);
      if (e instanceof RpcError) return fail(e.code === 'forbidden' ? 403 : e.code === 'not_found' ? 404 : 409, e.code, e.message);
      this.o.log.error(`control ${method} ${path} failed`, errMsg(e));
      return fail(500, 'internal', errMsg(e).slice(0, 200));
    }
  }

  private status(core: Core) {
    const p = pulse(core);
    return {
      busy: p.busy, nextWakeAt: p.nextWakeAt, liveSessions: p.liveSessions, clients: p.clients, takeover: p.takeover, viewers: p.viewers,
      version: core.ctx.deps.version, revision: this.o.cfg.revision, uptimeMs: this.now() - this.started,
    };
  }

  private async bootstrap(core: Core, body: unknown): Promise<Reply> {
    const req = ControlBootstrapRequestSchema.parse(body);
    const { cloud, cfg } = this.o;
    const before = cloud.publicUrl;
    cloud.publicUrl = req.publicUrl.replace(/\/+$/, '');
    // LABIB: moved to another host: what still points at the old address (a Telegram webhook) is this computer's
    if (before && before !== cloud.publicUrl) cloud.formerUrls = [before, ...(cloud.formerUrls ?? [])].filter((u, i, all) => u !== cloud.publicUrl && all.indexOf(u) === i).slice(0, FORMER_URLS_MAX);
    cloud.backendUrl = req.backendUrl.replace(/\/+$/, '');
    core.ctx.deps.hostName = req.hostName;
    try {
      writeFileAtomic(join(cfg.systemDir, 'cloud-bootstrap.json'), JSON.stringify({ publicUrl: cloud.publicUrl, backendUrl: cloud.backendUrl, hostName: req.hostName, ...(cloud.formerUrls?.length ? { formerUrls: cloud.formerUrls } : {}) } satisfies BootstrapFile), 0o600);
    } catch (e) { this.o.log.warn('saving the bootstrap failed', errMsg(e)); }
    if (req.timeZone !== undefined || req.locale !== undefined) this.o.locale.set({ ...(req.timeZone ? { timeZone: req.timeZone } : {}), ...(req.locale ? { locale: req.locale } : {}) });
    const s = core.ctx.s;
    // the logins setting and the credit ride along: kept as `/control/state` keeps them, in the state it is in
    if (req.logins || req.credit) {
      const info = s.system.cloudInfo();
      s.system.setCloudState({ state: s.system.cloudState(), ...(info?.resetsAt !== undefined ? { resetsAt: info.resetsAt } : {}), ...(req.logins ? { logins: req.logins } : {}), ...(req.credit ? { credit: req.credit } : {}) });
    } else {
      s.system.cloudAddressChanged();
    }
    // Telegram's webhooks name the public address: set again now that it is known
    void s.channels.recheckWebhooks().catch(() => undefined);
    this.o.log.info(`control: bootstrapped as ${cloud.publicUrl}`);
    return ok({ key: s.connect.key(), pushKey: toBase64Url(s.connect.keys.edPublic), version: core.ctx.deps.version, revision: cfg.revision, publicUrl: cloud.publicUrl });
  }

  private async pairing(core: Core, body: unknown): Promise<Reply> {
    const req = ControlPairingRequestSchema.parse(body);
    const { cloud } = this.o;
    if (!cloud.publicUrl) return fail(409, 'not_ready', 'This computer does not know its public address yet (no bootstrap).');
    const info = await core.ctx.s.devices.startPairing(req.ttlSec ?? 300, { role: req.role, ...(req.member ? { member: req.member } : {}) });
    const u = new URL(cloud.publicUrl);
    return ok({
      code: info.code, key: core.ctx.s.connect.key(), hosts: [u.hostname], port: u.port ? Number(u.port) : u.protocol === 'http:' ? 80 : 443,
      hostName: core.ctx.deps.hostName, expiresAt: info.expiresAt,
    });
  }

  private async state(core: Core, body: unknown): Promise<Reply> {
    const req = ControlStateRequestSchema.parse(body);
    const s = core.ctx.s;
    const was = s.system.cloudState();
    s.system.setCloudState({ state: req.state as CloudGatewayState, ...(req.resetsAt !== undefined ? { resetsAt: req.resetsAt } : {}), ...(req.logins ? { logins: req.logins } : {}), ...(req.credit ? { credit: req.credit } : {}) });
    // the stop was called off (the backend says the computer works again): what `prepare` paused goes on
    if (this.prepared && req.state === 'ok') await this.resume(core);
    const info = s.system.cloudInfo();
    this.o.log.info(`control: state ${was} -> ${req.state}`);
    return ok({ state: req.state, ...(info?.resetsAt !== undefined ? { resetsAt: info.resetsAt } : {}), ...(info?.logins ? { logins: info.logins } : {}), creditKey: s.credit.key() });
  }

  private async prepare(core: Core, body: unknown): Promise<Reply> {
    const req = ControlPrepareRequestSchema.parse(body);
    const s = core.ctx.s;
    this.prepared = true;
    s.routines.stop();
    const grace = Math.min(req.graceMs, PREPARE_GRACE_MAX_MS);
    const drained = await s.chat.drainForStop(grace);
    await s.channels.pauseWebhooks().catch((e) => this.o.log.warn('removing the webhooks failed', errMsg(e)));
    try { core.ctx.store.flush(); } catch (e) { this.o.log.warn('flushing the store failed', errMsg(e)); }
    // what waits for a free place stays in its line over the stop (core places.ts): nothing of it runs now
    const busy = s.chat.busyThreads() - s.chat.waitingForPlace();
    this.o.log.info(`control: prepared for ${req.reason}: ${drained.finished ? 'nothing was running' : `${drained.cancelled} turn(s) cancelled`}`);
    return ok({ drained: busy === 0, busyThreads: busy });
  }

  private async resume(core: Core): Promise<void> {
    this.prepared = false;
    const s = core.ctx.s;
    s.chat.resumeAfterDrain();
    s.routines.start();
    await s.channels.resumeWebhooks().catch(() => undefined);
    this.o.log.info('control: the stop was called off; turns, routines and webhooks resumed');
  }

  private revokeDevice(core: Core, body: unknown): Reply {
    const { id, person } = DeviceRevokeSchema.parse(body);
    // the backend knows a device by the id it paired as (`CloudPairedDevice.id`), the computer by its own: either names it
    const dev = core.ctx.store.devices.get().devices.find((d) => d.id === id || d.identity === id);
    if (person && !dev?.memberId) core.ctx.s.devices.phoneRemoved(dev?.identity ?? id);
    if (!dev) return ok({ ok: true, revoked: false });
    core.ctx.s.devices.revoke(dev.id);
    return ok({ ok: true, revoked: true });
  }

  private async desktop(body: unknown): Promise<Reply> {
    const { ttlSec } = DesktopRequestSchema.parse(body ?? {});
    const { cloud } = this.o;
    if (!cloud.publicUrl) return fail(409, 'not_ready', 'This computer does not know its public address yet (no bootstrap).');
    const u = new URL(cloud.publicUrl);
    const t = this.desktopToken(ttlSec ?? DESKTOP_TTL_DEFAULT_S);
    // the high-definition view (voxl) when it runs here: a page the app opens, signed for a working session
    const voxl = this.o.cfg.voxlPort && (await reachable(this.o.cfg.voxlPort));
    const page = voxl ? this.screenToken(SCREEN_TTL_S) : null;
    return ok({
      websocketUrl: `${u.protocol === 'http:' ? 'ws' : 'wss'}://${u.host}${DESKTOP_PATH}?token=${encodeURIComponent(t.token)}`,
      expiresAt: t.expiresAt,
      ...(page ? { pageUrl: `${u.protocol}//${u.host}${SCREEN_PREFIX}/?token=${encodeURIComponent(page.token)}` } : {}),
    });
  }
}

/** whether something listens on 127.0.0.1:`port` (voxl started, or not installed) */
function reachable(port: number, timeoutMs = 300): Promise<boolean> {
  return new Promise((resolve) => {
    const s = netConnect(port, '127.0.0.1');
    const end = (v: boolean): void => { s.destroy(); resolve(v); };
    s.setTimeout(timeoutMs, () => end(false));
    s.once('connect', () => end(true));
    s.once('error', () => end(false));
  });
}

/** a request body, at most `BODY_MAX` bytes of JSON; null when there is none */
async function readJson(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let n = 0;
  for await (const c of req) {
    n += (c as Buffer).length;
    if (n > BODY_MAX) throw new RpcError('too_large', 'The request is too large.');
    chunks.push(c as Buffer);
  }
  const text = Buffer.concat(chunks).toString('utf8').trim();
  return text ? JSON.parse(text) : null;
}

function send(res: ServerResponse, [status, body]: Reply): void {
  const text = JSON.stringify(body);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(text), 'cache-control': 'no-store' });
  res.end(text);
}

/**
 * The gateway's `edge`: `/control/*` for the backend, and the desktop's VNC socket (`/websockify?token=`, the signed link
 * `POST /control/desktop` made) bridged to Xvnc's socket file (or its port on localhost), which is what noVNC speaks to.
 */
export function controlEdge(api: ControlApi, o: { vncPort: number; vncSocket?: string; voxlPort?: number; screenKeyFile?: string; log: Logger }): GatewayEdge {
  const wss = new WebSocketServer({ noServer: true, perMessageDeflate: false, maxPayload: 4 * 1024 * 1024 });
  // voxl's page and stream under `/screen/` (screen.ts), when the computer runs voxl
  const screen = o.voxlPort ? screenProxy({ port: o.voxlPort, keyFile: o.screenKeyFile, valid: (t) => api.screenTokenValid(t), log: o.log }) : null;
  const sockets = new Set<WebSocket>();

  const serve = async (req: IncomingMessage, res: ServerResponse, path: string): Promise<void> => {
    if (!api.authorized(req.headers.authorization)) return send(res, fail(401, 'unauthorized', 'Unknown caller.'));
    let body: unknown = null;
    try {
      if (req.method === 'POST') body = await readJson(req);
    } catch (e) {
      return send(res, e instanceof RpcError ? fail(413, e.code, e.message) : fail(400, 'invalid_request', 'The body is not JSON.'));
    }
    send(res, await api.handle(req.method ?? 'GET', path, body));
  };

  return {
    request(req, res) {
      if (screen?.request(req, res)) return true;
      const url = req.url ?? '';
      const path = url.split('?')[0] ?? '';
      if (path !== '/control' && !path.startsWith('/control/')) return false;
      void serve(req, res, path.slice('/control'.length) || '/').catch((e) => {
        o.log.error('control request failed', errMsg(e));
        if (!res.headersSent) send(res, fail(500, 'internal', 'Something went wrong.'));
      });
      return true;
    },
    upgrade(req: IncomingMessage, socket: Duplex, head: Buffer) {
      if (screen?.upgrade(req, socket, head)) return true;
      const url = new URL(req.url ?? '/', 'http://localhost');
      if (url.pathname !== DESKTOP_PATH) return false;
      if (!api.desktopTokenValid(url.searchParams.get('token')) || sockets.size >= DESKTOP_SOCKETS_MAX) {
        socket.end(`HTTP/1.1 ${sockets.size >= DESKTOP_SOCKETS_MAX ? 429 : 401} Unauthorized\r\nConnection: close\r\n\r\n`);
        return true;
      }
      wss.handleUpgrade(req, socket, head, (ws) => {
        sockets.add(ws);
        const vnc = o.vncSocket ? netConnect(o.vncSocket) : netConnect(o.vncPort, '127.0.0.1');
        const done = (): void => { sockets.delete(ws); vnc.destroy(); try { ws.close(); } catch { /* gone */ } };
        vnc.on('data', (d) => { if (ws.readyState === ws.OPEN) ws.send(d, { binary: true }); });
        vnc.on('error', (e) => { o.log.warn('desktop: the screen is unreachable', errMsg(e)); done(); });
        vnc.on('close', done);
        ws.on('message', (d) => { vnc.write(Array.isArray(d) ? Buffer.concat(d) : Buffer.isBuffer(d) ? d : Buffer.from(d)); });
        ws.on('close', done);
        ws.on('error', done);
      });
      return true;
    },
  };
}
