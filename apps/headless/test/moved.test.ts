/**
 * LABIB: a cloud computer moved to another host (labib/server services/moves.ts, labib/hostd). Its files are put into a new
 * computer there, which starts held: until the backend says this copy is the one, it runs no routine and no Telegram, also
 * when the backend can't be asked. The old copy, started by mistake afterwards, is told to rest.
 */
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { backendTokenFor } from '../../../labib/server/src/context';
import { harness, subscribe } from '../../../labib/server/test/helpers';
import { HOLD_FILE } from '../src/start';
import { FakeTelegram } from './fakeTelegram';
import { cleanup, control, makeHeadless } from './support';

let root = '';
afterEach(async () => { await cleanup(); if (root) rmSync(root, { recursive: true, force: true }); root = ''; });
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = async (ok: () => boolean, what: string) => { const t0 = Date.now(); while (!ok()) { if (Date.now() - t0 > 8000) throw new Error(`timed out: ${what}`); await wait(20); } };

it('starts held on its new host, works once it is told, and its old copy rests', async () => {
  root = mkdtempSync(join(tmpdir(), 'labib-moved-'));
  const h = await harness();
  await subscribe(h);
  const row = (await h.ctx.repo.computers.find({}))[0]!;
  const tg = new FakeTelegram();
  let backendUp = true;
  const net = (async (url: string | URL | Request, init?: RequestInit) => {
    const u = new URL(String(url instanceof Request ? url.url : url));
    if (u.host !== 'api.test') return tg.fetch('cloud')(url, init);
    if (!backendUp) throw new Error('offline');
    return h.app.request(u.pathname + u.search, init);
  }) as typeof fetch;
  // the environment a host gives the computer: the old one's token, and the one the move made
  const boot = (gen: number) => makeHeadless({ root, fetch: net, env: { LABIB_CLOUD_BACKEND_URL: 'https://api.test', LABIB_CLOUD_BACKEND_TOKEN: backendTokenFor(h.ctx, row.id, gen), LABIB_HEARTBEAT_MS: '3600000' } });
  const BOOT = (publicUrl: string) => ({ publicUrl, backendUrl: 'https://api.test', hostName: 'Labib Cloud' });

  let up = await boot(0);
  await control(up, 'POST', '/bootstrap', BOOT('https://c1.old.test'));
  const s = up.core.ctx.s;
  const bot = s.bots.list()[0]!;
  const ran = () => up.core.ctx.s.routines.list()[0]!.lastRunAt ?? 0;
  s.routines.create({ botId: bot.id, name: 'Every second', prompt: 'go', schedule: '* * * * * *' });
  await s.channels.start();
  await s.channels.configure({ id: 'telegram', enabled: true, token: '1:abc', botId: bot.id } as never);
  await until(() => !!tg.webhook, 'Telegram listens');
  expect(tg.webhook).toContain('https://c1.old.test/');
  await until(() => ran() > 0, 'the routine runs');
  const key = (await control(up, 'POST', '/bootstrap', BOOT('https://c1.old.test'))).json as { key: string };
  await up.stop();

  // the same files on the new host (hostd leaves the hold there); the backend can't be asked as it starts
  const hold = join(up.cfg.dataDir, HOLD_FILE);
  writeFileSync(hold, '');
  const last = ran();
  backendUp = false;
  up = await boot(1);
  await up.core.ctx.s.channels.start();
  expect(up.core.ctx.s.system.cloudState()).toBe('on-hold');
  // it answers, and doesn't know this copy yet: held, and still held should it start again
  backendUp = true;
  await up.heartbeat.tick();
  expect(up.core.ctx.s.system.cloudState()).toBe('on-hold');
  expect(existsSync(hold)).toBe(true);
  // the same computer, by its key; its new address changes nothing yet
  expect(((await control(up, 'POST', '/bootstrap', BOOT('https://c1.new.test'))).json as { key: string }).key).toBe(key.key);
  await wait(1500);
  expect(ran()).toBe(last);
  expect(tg.webhook).toContain('https://c1.old.test/');

  // the switch: it works, and the webhook its old address still had is taken as its own
  await h.ctx.repo.computers.update(row.id, { tokenGen: 1 });
  expect((await control(up, 'POST', '/state', { state: 'ok' })).status).toBe(200);
  await up.heartbeat.tick();
  expect(up.core.ctx.s.system.cloudState()).toBe('ok');
  expect(existsSync(hold)).toBe(false);
  await until(() => ran() > last, 'the routine runs again');
  await until(() => !!tg.webhook?.includes('https://c1.new.test/'), 'Telegram comes to the new address');
  await up.stop();

  // the old copy, started again by hand on its host: told to rest before it starts anything
  up = await boot(0);
  expect(up.core.ctx.s.system.cloudState()).toBe('on-hold');
}, 40_000);
