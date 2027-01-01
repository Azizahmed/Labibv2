/**
 * The screen in high definition: voxl (H.264 over WebSocket, decoded in the viewer with WebCodecs) served through the
 * gateway's public port under `/screen/`, behind a signed link (docs/PLAN.md, phase 6.3).
 *
 * voxl listens on 127.0.0.1 only and asks for a key (`labib-computer` makes a new one at every start, in a file this core
 * alone is given), which this proxy adds: on a company's computer the other people's agents reach 127.0.0.1 too. Its
 * page uses relative addresses and carries its query string to its socket and worker, so a link
 * `https://<computer>/screen/?token=<signed>` works whole: the page, `client.js`, `worker.js?token=…` and `ws?token=…`
 * all come back through here. Static files that drop the query (the font, the icon) are let in by a cookie the first
 * signed request sets (`Path=/screen/`, HttpOnly, Secure, SameSite=Strict).
 *
 * voxl answers only for its own host names and origins: the proxy speaks to it as `127.0.0.1:<port>` and rewrites the
 * `Host` and `Origin` headers, so voxl needs no allow-list of the computer's public name.
 */
import { readFileSync } from 'node:fs';
import { request as httpRequest, type IncomingMessage, type ServerResponse } from 'node:http';
import { connect as netConnect } from 'node:net';
import type { Duplex } from 'node:stream';
import { errMsg, type Logger } from '../../desktop/src/main/core/util';

export const SCREEN_PREFIX = '/screen';
export const SCREEN_COOKIE = 'labib_screen';
/** the most viewers at once (each is a stream voxl encodes for) */
const SOCKETS_MAX = 4;
/** request headers that describe the hop, not the request: never passed on */
const HOP = new Set(['connection', 'keep-alive', 'proxy-connection', 'transfer-encoding', 'upgrade', 'te', 'trailer', 'proxy-authorization', 'authorization', 'cookie']);

export interface ScreenProxyOptions {
  /** voxl's port on 127.0.0.1 */
  port: number;
  /** the file with the key voxl asks for, read at each use (a restarted screen has a new one); none: it asks for none */
  keyFile?: string;
  /** whether a signed screen token is good now */
  valid(token: string | null): boolean;
  log: Logger;
}

export interface ScreenProxy {
  /** true: the request was for `/screen…` and is handled here */
  request(req: IncomingMessage, res: ServerResponse): boolean;
  /** true: the upgrade was for `/screen…` and is handled here */
  upgrade(req: IncomingMessage, socket: Duplex, head: Buffer): boolean;
}

const isScreen = (path: string): boolean => path === SCREEN_PREFIX || path.startsWith(`${SCREEN_PREFIX}/`);

function cookieToken(req: IncomingMessage): string | null {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === SCREEN_COOKIE) return decodeURIComponent(v.join('='));
  }
  return null;
}

/** the token that lets this request in (the link's, else the cookie's), or null */
function admitted(req: IncomingMessage, url: URL, valid: (t: string | null) => boolean): { token: string; fromQuery: boolean } | null {
  const q = url.searchParams.get('token');
  if (q && valid(q)) return { token: q, fromQuery: true };
  const c = cookieToken(req);
  if (c && valid(c)) return { token: c, fromQuery: false };
  return null;
}

/** the path voxl sees: the prefix taken off, the query kept */
const upstreamPath = (url: URL): string => (url.pathname.slice(SCREEN_PREFIX.length) || '/') + url.search;

/** voxl's own sign-in, which the viewer never sees */
function screenKey(file: string | undefined): string | undefined {
  if (!file) return undefined;
  try { return `Basic ${Buffer.from(`labib:${readFileSync(file, 'utf8').trim()}`).toString('base64')}`; } catch { return undefined; }
}

function passHeaders(req: IncomingMessage, port: number, keyFile?: string): Record<string, string | string[]> {
  const out: Record<string, string | string[]> = {};
  for (const [k, v] of Object.entries(req.headers)) if (v !== undefined && !HOP.has(k)) out[k] = v;
  out.host = `127.0.0.1:${port}`;
  if (req.headers.origin) out.origin = `http://127.0.0.1:${port}`;
  const key = screenKey(keyFile);
  if (key) out.authorization = key;
  return out;
}

export function screenProxy(o: ScreenProxyOptions): ScreenProxy {
  let sockets = 0;
  return {
    request(req, res) {
      const url = new URL(req.url ?? '/', 'http://localhost');
      if (!isScreen(url.pathname)) return false;
      // `/screen` alone: the page's relative addresses need the trailing slash
      if (url.pathname === SCREEN_PREFIX) {
        res.writeHead(308, { location: `${SCREEN_PREFIX}/${url.search}`, 'cache-control': 'no-store' });
        res.end();
        return true;
      }
      const who = admitted(req, url, o.valid);
      if (!who) {
        res.writeHead(401, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' });
        res.end('This screen link has expired. Open the computer again from Labib.');
        return true;
      }
      const up = httpRequest({ host: '127.0.0.1', port: o.port, method: req.method, path: upstreamPath(url), headers: passHeaders(req, o.port, o.keyFile) }, (ur) => {
        const headers: Record<string, string | string[]> = {};
        for (const [k, v] of Object.entries(ur.headers)) if (v !== undefined && k !== 'connection' && k !== 'keep-alive') headers[k] = v;
        if (who.fromQuery) {
          const cookie = `${SCREEN_COOKIE}=${encodeURIComponent(who.token)}; Path=${SCREEN_PREFIX}/; HttpOnly; Secure; SameSite=Strict`;
          const prior = headers['set-cookie'];
          headers['set-cookie'] = prior ? [...(Array.isArray(prior) ? prior : [prior]), cookie] : cookie;
        }
        res.writeHead(ur.statusCode ?? 502, headers);
        ur.pipe(res);
      });
      up.on('error', (e) => {
        o.log.warn('screen: voxl is unreachable', errMsg(e));
        if (!res.headersSent) res.writeHead(502, { 'content-type': 'text/plain; charset=utf-8' });
        res.end('The screen stream is not running on this computer.');
      });
      req.pipe(up);
      return true;
    },

    upgrade(req, socket, head) {
      const url = new URL(req.url ?? '/', 'http://localhost');
      if (!isScreen(url.pathname)) return false;
      if (!admitted(req, url, o.valid)) {
        socket.end('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
        return true;
      }
      if (sockets >= SOCKETS_MAX) {
        socket.end('HTTP/1.1 429 Too Many Requests\r\nConnection: close\r\n\r\n');
        return true;
      }
      sockets++;
      let counted = true;
      const release = (): void => { if (counted) { counted = false; sockets--; } };
      const up = netConnect(o.port, '127.0.0.1', () => {
        // the upgrade request again, to voxl: its path without the prefix, its own host and origin, the client's
        // WebSocket headers as they came (key, version, protocols, extensions)
        const headers = passHeaders(req, o.port, o.keyFile);
        const lines = [`${req.method ?? 'GET'} ${upstreamPath(url)} HTTP/1.1`, 'Connection: Upgrade', `Upgrade: ${req.headers.upgrade ?? 'websocket'}`];
        for (const [k, v] of Object.entries(headers)) for (const one of Array.isArray(v) ? v : [v]) lines.push(`${k}: ${one}`);
        up.write(`${lines.join('\r\n')}\r\n\r\n`);
        if (head.length) up.write(head);
        up.pipe(socket);
        socket.pipe(up);
      });
      const done = (): void => { release(); up.destroy(); socket.destroy(); };
      up.on('error', (e) => { o.log.warn('screen: voxl socket failed', errMsg(e)); done(); });
      up.on('close', done);
      socket.on('error', done);
      socket.on('close', done);
      return true;
    },
  };
}
