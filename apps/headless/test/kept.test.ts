/**
 * A cloud computer kept after its plan ended (docs/HOME-PLAN.md, part 1): opened again so its owner can take what is on
 * it, it runs nothing: no routine, no turn, no Telegram. The backend is labib/server itself; the computer was asleep
 * when the plan ended, so its own files still say it works.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { backendTokenFor } from '../../../labib/server/src/context';
import { harness, subscribe } from '../../../labib/server/test/helpers';
import { FakeTelegram } from './fakeTelegram';
import { cleanup, control, makeHeadless } from './support';

let root = '';
afterEach(async () => { await cleanup(); if (root) rmSync(root, { recursive: true, force: true }); root = ''; });
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = async (ok: () => boolean, what: string) => { const t0 = Date.now(); while (!ok()) { if (Date.now() - t0 > 8000) throw new Error(`timed out: ${what}`); await wait(20); } };
const DAY = 86_400_000;

it('gives everything back and runs nothing, then works again once the plan is back', async () => {
  root = mkdtempSync(join(tmpdir(), 'labib-kept-'));
  const h = await harness();
  const { token } = await subscribe(h);
  const row = (await h.ctx.repo.computers.find({}))[0]!;
  const tg = new FakeTelegram();
  let backendUp = true;
  const net = (async (url: string | URL | Request, init?: RequestInit) => {
    const u = new URL(String(url instanceof Request ? url.url : url));
    if (u.host !== 'api.test') return tg.fetch('cloud')(url, init);
    if (!backendUp) throw new Error('offline');
    // as on a small computer: building the core keeps the one processor busy for longer than the wait for this answer,
    // and the answer still takes a few turns after that
    if (u.pathname.endsWith('/computer/standing')) {
      for (const t0 = Date.now(); Date.now() - t0 < 3_200;);
      for (let i = 0; i < 20; i++) { await wait(10); init?.signal?.throwIfAborted(); }
    }
    return h.app.request(u.pathname + u.search, init);
  }) as typeof fetch;
  const boot = () => makeHeadless({
    root, fetch: net,
    env: { LABIB_CLOUD_BACKEND_URL: 'https://api.test', LABIB_CLOUD_BACKEND_TOKEN: backendTokenFor(h.ctx, row.id), LABIB_CLOUD_PUBLIC_URL: 'https://box.test', LABIB_HEARTBEAT_MS: '3600000' },
  });
  // the backend's calls to the computer reach it
  let up = await boot();
  h.control.state = async (_c, req) => { expect((await control(up, 'POST', '/state', req)).status).toBe(200); };

  const works = up.core.ctx.s;
  const bot = works.bots.list()[0]!;
  const ran = () => up.core.ctx.s.routines.list()[0]!.lastRunAt ?? 0;
  works.routines.create({ botId: bot.id, name: 'Every second', prompt: 'go', schedule: '* * * * * *' });
  await works.channels.start();
  await works.channels.configure({ id: 'telegram', enabled: true, token: '1:abc', botId: bot.id } as never);
  await until(() => !!tg.webhook, 'Telegram listens');
  await until(() => ran() > 0, 'the routine runs');

  // it goes to sleep, and the plan ends while it does
  await up.stop();
  const last = ran();
  await h.ctx.repo.computers.update(row.id, { state: 'asleep' });
  const sub = (await h.ctx.repo.subscriptions.find({}))[0]!;
  await h.ctx.repo.subscriptions.update(sub.id, { cancelAtPeriodEnd: true });
  h.advance(30 * DAY + 1000); await h.worker.schedule(); await h.work();
  expect((await h.ctx.repo.computers.get(row.id))!.state).toBe('export-only');
  tg.moves.length = 0;

  // opened for a copy: it runs nothing from its very start, before the backend has called it
  up = await boot();
  await up.core.ctx.s.channels.start();
  expect(up.core.ctx.s.system.cloudState()).toBe('export-only');
  expect((await h.call('POST', '/v1/computer/export-start', { token, body: {} })).status).toBe(200);
  await h.work();
  await up.heartbeat.tick();
  await wait(2500);
  expect(ran()).toBe(last);
  expect(tg.moves.filter((m) => m.endsWith(' webhook') && !m.includes('no webhook'))).toEqual([]);
  expect(up.core.ctx.s.channels.listening()).toEqual([]);
  // what is there can be taken
  const exp = await up.core.ctx.s.cloudExport.export();
  expect(exp.entries).toBeGreaterThan(3);

  // the plan is bought back while it is up: it works again, with no restart
  const co = await h.call('POST', '/v1/billing/checkout', { token, body: { plan: 'starter', interval: 'monthly' } });
  await h.pay(co.json.sessionId); await h.work();
  await until(() => !!tg.webhook && up.core.ctx.s.channels.listening().length === 1, 'Telegram listens again');
  await until(() => ran() > last, 'the routine runs again');

  // and it stops listening when the plan ends and only the heartbeat says so
  await h.ctx.repo.computers.update(row.id, { state: 'on-hold' });
  await up.heartbeat.tick();
  await until(() => up.core.ctx.s.channels.listening().length === 0, 'Telegram rests');

  // a start while the backend is down goes by what it said last
  await up.stop();
  backendUp = false;
  up = await boot();
  expect(up.core.ctx.s.system.cloudState()).toBe('on-hold');
}, 60_000);
