/**
 * Share links on a real cloud computer (startHeadless): the public route `/p/<key>` is first on the gateway's edge, it
 * serves the shared page with its strict headers to anyone, and every other route keeps its own lock (the control API
 * its token, the gateway its encrypted channel and tokens). A computer that doesn't know its public address yet shares
 * nothing.
 */
import { request } from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import { PUBLIC_CSP } from '@labib/share';
import { cleanup, control, makeHeadless } from './support';

afterEach(cleanup);

const PUBLIC = 'https://cabcdefghijk.c.labib.bot';
const BOOT = { publicUrl: PUBLIC, backendUrl: 'https://api.labib.test', hostName: 'Labib of Aziz', timeZone: 'Asia/Riyadh', locale: 'en-US' };

/**
 * A GET with its path sent exactly as written: fetch (and URL) would resolve `..` before sending, so a test with it
 * would never put `/p/../control/status` to the computer at all.
 */
function raw(base: string, path: string): Promise<{ status: number; csp: string | undefined; body: string }> {
  const u = new URL(base);
  return new Promise((resolve, reject) => {
    const req = request({ host: u.hostname, port: u.port, method: 'GET', path, headers: { host: u.host } }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (c: string) => { body += c; });
      res.on('end', () => resolve({ status: res.statusCode ?? 0, csp: res.headers['content-security-policy'] as string | undefined, body }));
    });
    req.on('error', reject);
    req.end();
  });
}

async function sharedOn(h: Awaited<ReturnType<typeof makeHeadless>>) {
  const s = h.core.services;
  const bot = s.bots.create({ name: 'Analyst' } as Parameters<typeof s.bots.create>[0]);
  const agent = { botId: bot.id, threadId: s.threads.chatFor(bot.id).id };
  const page = await s.agentBridge.showPage(agent, 'Spending', '<h1>Spending by month</h1>');
  // the person taps Share on the card (the owner's phone: on a cloud computer it is paired as the owner)
  const off = h.core.ctx.bus.on((e) => {
    if (e.event !== 'question.asked') return;
    off();
    setTimeout(() => s.agentBridge.answer((e.payload as { questionId: string }).questionId, 'Share', { role: 'owner', deviceId: 'owner-phone' }), 10);
  });
  const r = await s.share!.create({ pageId: page.id! }, { role: 'agent', agent });
  return { pageId: page.id!, share: r.share!, path: new URL(r.share!.url).pathname };
}

describe('share links on a cloud computer', () => {
  it('the host is there, and shares nothing before the backend gave the public address', async () => {
    const h = await makeHeadless();
    expect(h.core.services.share).toBeDefined();
    const s = h.core.services;
    const bot = s.bots.create({ name: 'Early' } as Parameters<typeof s.bots.create>[0]);
    const agent = { botId: bot.id, threadId: s.threads.chatFor(bot.id).id };
    const page = await s.agentBridge.showPage(agent, 'Early', '<p>x</p>');
    await expect(s.share!.create({ pageId: page.id! }, { role: 'agent', agent })).rejects.toThrow(/public address/);
  });

  it('serves /p/<key> to anyone with the strict policy; the other routes keep their own locks', async () => {
    const h = await makeHeadless();
    expect((await control(h, 'POST', '/bootstrap', BOOT)).status).toBe(200);
    const { share, path, pageId } = await sharedOn(h);
    expect(share.url.startsWith(`${PUBLIC}/p/`)).toBe(true);

    const res = await fetch(h.url + path);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-security-policy')).toBe(PUBLIC_CSP);
    expect(res.headers.get('x-robots-tag')).toMatch(/noindex/);
    expect(await res.text()).toContain('<h1>Spending by month</h1>');

    // nothing else opens through the share route: the control API wants its token, the gateway its channel and tokens
    expect((await fetch(`${h.url}/control/status`)).status).toBe(401);
    for (const p of [`/files/${pageId}`, `/pages/${pageId}`, '/api/files']) {
      const r = await raw(h.url, p);
      expect(r.status, p).not.toBe(200);
      expect(r.csp, p).not.toBe(PUBLIC_CSP);
    }
    // `..` sent as it is (never resolved by a client): the share route takes it, and it opens nothing of the computer
    for (const p of ['/p/../control/status', `${path}/../../control/status`, '/p/%2e%2e/control/status', '/p/..%2fcontrol%2fstatus', '/p/..', '/p/../', `/p/..${path.slice(3)}`]) {
      const r = await raw(h.url, p);
      expect(r.status, p).toBe(404);
      expect(r.csp, p).toBe(PUBLIC_CSP);
      expect(r.body, p).toContain('This page isn’t available');
      expect(r.body, p).not.toMatch(/"(ok|status|computer)"/);
    }
    // under /p/ only the shared page's own key finds anything
    for (const p of ['/p/', `${path}x`, `${path}/control`]) expect((await raw(h.url, p)).status, p).toBe(404);
    expect((await raw(h.url, path)).status).toBe(200);

    // revoked from the owner's side: gone at once
    h.core.services.share!.revoke({ id: share.id }, { role: 'owner' });
    expect((await fetch(h.url + path)).status).toBe(404);
  });
});
