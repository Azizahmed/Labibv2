/**
 * The high-definition screen (screen.ts): voxl's page and stream through the gateway's port under `/screen/`, only
 * with a signed link (or the cookie the link sets), voxl spoken to as 127.0.0.1 with its own Host and Origin.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket, WebSocketServer } from 'ws';
import { cleanup, control, makeHeadless } from './support';

const BOOT = (url: string) => ({ publicUrl: url, backendUrl: 'https://api.labib.test', hostName: 'Labib of Aziz', timeZone: 'Asia/Riyadh', locale: 'ar-SA' });

/** a stand-in for voxl: its page, a static file, and its `ws` socket that echoes; it records what reached it */
async function fakeVoxl(): Promise<{ port: number; seen: { path: string; headers: IncomingHttpHeaders }[]; close(): void }> {
  const seen: { path: string; headers: IncomingHttpHeaders }[] = [];
  const server: Server = createServer((req, res) => {
    seen.push({ path: req.url ?? '', headers: req.headers });
    if ((req.url ?? '').startsWith('/?')) { res.writeHead(200, { 'content-type': 'text/html' }); res.end('<script src="client.js"></script>voxl'); return; }
    if (req.url === '/inter.woff2') { res.writeHead(200, { 'content-type': 'font/woff2' }); res.end('font'); return; }
    res.writeHead(404); res.end();
  });
  const wss = new WebSocketServer({ server });
  wss.on('connection', (ws, req) => {
    seen.push({ path: req.url ?? '', headers: req.headers });
    ws.on('message', (d) => ws.send(d));
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  return { port: (server.address() as { port: number }).port, seen, close: () => { wss.close(); server.close(); } };
}

let voxl: Awaited<ReturnType<typeof fakeVoxl>> | undefined;
afterEach(async () => { voxl?.close(); voxl = undefined; await cleanup(); });

describe('the high-definition screen (voxl under /screen/)', () => {
  it('adds a signed page link to the desktop link when voxl runs, and serves the page and stream through it', async () => {
    voxl = await fakeVoxl();
    const h = await makeHeadless({ env: { LABIB_VOXL_PORT: String(voxl.port) } });
    await control(h, 'POST', '/bootstrap', BOOT(h.url));
    const r = await control(h, 'POST', '/desktop', {});
    expect(r.status).toBe(200);
    expect(r.json.pageUrl).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/screen\/\?token=/);

    // the page: voxl sees its own host and the path without the prefix; the answer sets the cookie for the assets
    const page = await fetch(r.json.pageUrl as string);
    expect(page.status).toBe(200);
    expect(await page.text()).toContain('voxl');
    const cookie = page.headers.get('set-cookie') ?? '';
    expect(cookie).toMatch(/^labib_screen=.+; Path=\/screen\/; HttpOnly; Secure; SameSite=Strict/);
    const first = voxl.seen.find((s) => s.path.startsWith('/?token='))!;
    expect(first.headers.host).toBe(`127.0.0.1:${voxl.port}`);

    // a static file without the query: in by the cookie, refused without it
    const pair = cookie.split(';')[0]!;
    expect((await fetch(`${h.url}/screen/inter.woff2`, { headers: { cookie: pair } })).status).toBe(200);
    expect((await fetch(`${h.url}/screen/inter.woff2`)).status).toBe(401);

    // the stream: voxl's page opens `ws` with the same query; Origin is rewritten to voxl's own
    const token = new URL(r.json.pageUrl as string).searchParams.get('token')!;
    const ws = new WebSocket(`ws://127.0.0.1:${h.port}/screen/ws?token=${encodeURIComponent(token)}`, { origin: 'https://abc.sandbox.cranl.net' });
    await new Promise<void>((res, rej) => { ws.once('open', () => res()); ws.once('error', rej); });
    const echoed = new Promise<string>((res) => ws.once('message', (d) => res(d.toString())));
    ws.send('frame');
    expect(await echoed).toBe('frame');
    ws.close();
    const up = voxl.seen.find((s) => s.path.startsWith('/ws?token='))!;
    expect(up.headers.origin).toBe(`http://127.0.0.1:${voxl.port}`);
    expect(up.headers.host).toBe(`127.0.0.1:${voxl.port}`);
    expect(up.headers.authorization).toBeUndefined();
  });

  it('gives voxl the key from the file, read anew each time, for the page and the stream; the viewer never sees or sets it', async () => {
    voxl = await fakeVoxl();
    const dir = mkdtempSync(join(tmpdir(), 'labib-screen-'));
    const file = join(dir, 'screen.key');
    try {
      const h = await makeHeadless({ env: { LABIB_VOXL_PORT: String(voxl.port), LABIB_SCREEN_KEY_FILE: file } });
      const token = encodeURIComponent(h.control.screenToken(60).token);
      const key = (k: string) => `Basic ${Buffer.from(`labib:${k}`).toString('base64')}`;
      writeFileSync(file, 'first\n');
      const page = await fetch(`${h.url}/screen/?token=${token}`, { headers: { authorization: 'Basic bWluZQ==' } });
      expect(page.headers.get('www-authenticate')).toBeNull();
      expect(voxl.seen.at(-1)!.headers.authorization).toBe(key('first'));
      // the screen started again: a new key
      writeFileSync(file, 'second\n');
      const ws = new WebSocket(`ws://127.0.0.1:${h.port}/screen/ws?token=${token}`);
      await new Promise<void>((res, rej) => { ws.once('open', () => res()); ws.once('error', rej); });
      ws.close();
      expect(voxl.seen.at(-1)!.headers.authorization).toBe(key('second'));
      // no file yet: nothing made up
      rmSync(file);
      await fetch(`${h.url}/screen/?token=${token}`);
      expect(voxl.seen.at(-1)!.headers.authorization).toBeUndefined();
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it('refuses no token, a forged one, an expired one and a desktop (VNC) token', async () => {
    voxl = await fakeVoxl();
    const h = await makeHeadless({ env: { LABIB_VOXL_PORT: String(voxl.port) } });
    const good = h.control.screenToken(60).token;
    const at = (t: string) => fetch(`${h.url}/screen/?token=${encodeURIComponent(t)}`);
    expect((await fetch(`${h.url}/screen/`)).status).toBe(401);
    expect((await at(`${good.split('.')[0]}.forged`)).status).toBe(401);
    expect((await at(h.control.screenToken(-5).token)).status).toBe(401);
    expect((await at(h.control.desktopToken(60).token)).status).toBe(401);
    expect((await at(good)).status).toBe(200);
    // a VNC link's token never opens the screen page either way round
    const ws = new WebSocket(`ws://127.0.0.1:${h.port}/screen/ws?token=${encodeURIComponent(h.control.desktopToken(60).token)}`);
    const status = await new Promise<number>((res) => { ws.on('unexpected-response', (_q, r) => res(r.statusCode ?? 0)); ws.on('error', () => undefined); });
    expect(status).toBe(401);
    expect(voxl.seen.some((s) => s.path.startsWith('/ws'))).toBe(false);
  });

  it('sends /screen to /screen/ (the page’s relative addresses need it) and gives no page link when voxl is not running', async () => {
    const h = await makeHeadless({ env: { LABIB_VOXL_PORT: '1' } });
    await control(h, 'POST', '/bootstrap', BOOT(h.url));
    const r = await control(h, 'POST', '/desktop', {});
    expect(r.status).toBe(200);
    expect(r.json.pageUrl).toBeUndefined();
    const redirect = await fetch(`${h.url}/screen?token=x`, { redirect: 'manual' });
    expect(redirect.status).toBe(308);
    expect(redirect.headers.get('location')).toBe('/screen/?token=x');
  });
});
