/**
 * LABIB: agents in the cloud using the apps on the person's own computer (`pcUse.ts` there, `pcControl.ts` here; protocol
 * `carry.ts`): two cores and an in-process relay. The cloud core's agent asks, the person says yes in its chat, and the
 * step is done by the other core's computer use; nothing is ever done on the cloud computer's own screen.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LINK_COMPUTER_PATH, type ComputerAction, type PermissionRequest } from '@appubot/protocol';
import { createCore, type Core } from '../app';
import { systemDirOf, type CoreDeps } from '../context';
import { checkRole, type CallCtx } from '../handlers';
import { FakeRelay } from '../testing/fakeRelay';
import { FakeRuntime } from '../testing/fakeRuntime';
import { silentLogger } from '../util';
import type { ComputerBackend } from './computer';
import type { PcSignHost } from './pcControl';

const cores: Core[] = [];
const relays: FakeRelay[] = [];
const roots: string[] = [];
const newRoot = (name: string) => { const r = realpathSync.native(mkdtempSync(join(tmpdir(), `appubot-${name}-`))); roots.push(r); return r; };
afterEach(async () => {
  for (const c of cores.splice(0)) await c.stop();
  for (const r of relays.splice(0)) await r.close();
  for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true });
});
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = async (test: () => boolean, ms = 8000) => {
  const end = Date.now() + ms;
  while (!test()) { if (Date.now() > end) throw new Error('timed out'); await wait(10); }
};
const why = (p: Promise<unknown>): Promise<string> => p.then(() => { throw new Error('it was not refused'); }, (e: Error) => e.message);

function backend(log: ComputerAction[], onAct?: (a: ComputerAction) => void | Promise<void>): ComputerBackend {
  return {
    name: 'cua-driver',
    init: async () => undefined,
    permissions: async () => ({ accessibility: true, screenRecording: true }),
    requestPermissions: async () => undefined,
    screenSize: async () => ({ width: 1440, height: 900, scale: 1 }),
    screenshot: async () => ({ data: 'AAAA', mimeType: 'image/png', width: 1440, height: 900 }),
    act: async (a) => { log.push(a); await onAct?.(a); return { text: 'ok' }; },
    // a shop's window with one button
    windowSnapshot: async ({ pid, windowId }) => ({
      shot: { data: 'AAAA', mimeType: 'image/png', width: 1000, height: 800 },
      geometry: {
        target: { pid, windowId, app: 'Shop', bounds: { x: 100, y: 50, width: 500, height: 400 } }, shotWidth: 1000, shotHeight: 800, snapshotId: 's1',
        elements: new Map([['s1:3', { px: { x: 300, y: 200 }, pt: { x: 250, y: 150 }, role: 'AXButton', label: 'Place order' }]]), web: [], browser: false,
      },
      text: 'snapshot',
    }),
    windowShot: async ({ pid, windowId }) => ({ shot: { data: 'AAAA', mimeType: 'image/png', width: 1000, height: 800 }, target: { pid, windowId, bounds: { x: 100, y: 50, width: 500, height: 400 } } }),
    shutdown: async () => undefined,
  };
}

/** the sign on the PC's screen, as the app would draw it */
class Sign implements PcSignHost {
  cleared: { x: number; y: number }[] = [];
  async clear(pt: { x: number; y: number }): Promise<void> { this.cleared.push(pt); }
  names: string[] = [];
  seen: string[][] = [];
  press: (() => void) | null = null;
  show(o: { names: string[]; onStop: () => void }): void { this.names = o.names; this.seen.push(o.names); this.press = o.onStop; }
  hide(): void { this.names = []; this.press = null; }
}

function makeCore(root: string, relay: FakeRelay, hostName: string, extra: Partial<CoreDeps>, rt?: { now?: FakeRuntime }): Core {
  const core = createCore({
    paths: { dataDir: join(root, 'data'), botsRoot: join(root, 'bots'), filesDir: join(root, 'data', 'files'), logsDir: join(root, 'logs'), bridgePath: '/nonexistent/bridge.mjs' },
    runtime: (hooks) => { const r = new FakeRuntime(hooks); if (rt) rt.now = r; return r; },
    openExternal: () => undefined, openTerminal: () => undefined, nativeNotify: () => undefined,
    version: '0.0.0-test', hostName, log: silentLogger, validate: true, port: 0, quiet: true,
    helperTransport: () => null, connect: { relayUrl: relay.url, spreadMs: 0 },
    ...extra,
  });
  cores.push(core);
  return core;
}

const PC = 'Ada’s PC';
const key: ComputerAction = { type: 'key', key: 'enter', pid: 4242, windowId: 7 };
const look: ComputerAction = { type: 'window', pid: 4242, windowId: 7 };
/** aimed at the button by its place, with nothing said of what it is */
const pay: ComputerAction = { type: 'click', x: 302, y: 199, pid: 4242, windowId: 7 };

async function pair(o: { onAct?: (a: ComputerAction) => void | Promise<void>; pc?: Partial<CoreDeps> } = {}) {
  const relay = new FakeRelay();
  relays.push(relay);
  await relay.listening;
  const done: ComputerAction[] = [];
  const doneInCloud: ComputerAction[] = [];
  const sign = new Sign();
  const rt: { now?: FakeRuntime } = {};
  const pc = makeCore(newRoot('pc'), relay, PC, { computerBackends: () => [backend(done, o.onAct)], pcSign: sign, ...o.pc });
  const cloudRoot = newRoot('cloud');
  const cloud = makeCore(cloudRoot, relay, 'Labib Cloud', {
    computerBackends: () => [backend(doneInCloud)],
    cloud: { publicUrl: 'https://ab12cd34ef.agent37.app', controlToken: 'ctl', backendUrl: 'https://cloud.test', backendToken: 'bk', maxLiveSessions: 1 },
  }, rt);
  await pc.start();
  await cloud.start();
  pc.services.computer.settleMs = 0;
  await pc.services.computer.act(look);
  done.length = 0;
  const bot = cloud.services.bots.list()[0]!;

  const link = async () => {
    const g = await pc.services.macLink.create('Labib Cloud', 'computer');
    await until(() => relay.hosts.size === 1);
    cloud.services.pcUse.link({ linkId: g.id, token: g.token, connectId: g.connectId, connectKey: g.connectKey, name: PC, platform: 'win32' });
    return g;
  };
  /** a chat whose agent is busy until `end` */
  const busy = async () => {
    const thread = cloud.services.threads.create({ botId: bot.id });
    const turn = async () => {
      let end!: () => void;
      const over = new Promise<void>((r) => { end = r; });
      let began = false;
      rt.now!.reply = async () => { began = true; await over; return 'Done.'; };
      cloud.services.chat.send({ threadId: thread.id, text: 'use my computer', attachments: [], images: [] }, 'desktop');
      await until(() => began);
      return async () => {
        let completed = false;
        const off = cloud.services.chat.onTurnCompleted((e) => { if (e.threadId === thread.id) completed = true; }) as unknown;
        end();
        await until(() => completed);
        if (typeof off === 'function') (off as () => void)();
      };
    };
    return { id: thread.id, turn };
  };
  const cards: PermissionRequest[] = [];
  cloud.ctx.bus.on((e) => { if (e.event === 'permission.requested') cards.push(e.payload as PermissionRequest); });
  const answer = async (n: number, optionId: string) => { await until(() => cards.length >= n); cloud.services.chat.respondPermission(cards[n - 1]!.id, optionId); };
  return { pc, cloud, cloudRoot, relay, done, doneInCloud, sign, bot, link, busy, cards, answer, use: cloud.services.pcUse };
}

describe('an agent in the cloud using the person’s own computer', () => {
  it('asks once in the chat, then works there, with the sign up until its turn ends', async () => {
    const t = await pair();
    await t.link();
    const chat = await t.busy();
    const end = await chat.turn();
    const shown: string[] = [];
    t.cloud.ctx.bus.on((e) => { if (e.event === 'computer.action') shown.push((e.payload as { threadId: string }).threadId); });

    // two steps sent side by side share one card, and nothing happens before the yes
    const steps = Promise.all([t.use.act(key, chat.id), t.use.act({ ...key, key: 'tab' }, chat.id)]);
    await until(() => t.cards.length === 1);
    expect(t.cards[0]).toMatchObject({ threadId: chat.id, title: PC, kind: 'computer' });
    await wait(50);
    expect(t.done).toEqual([]);
    expect(t.sign.names).toEqual([]);
    await t.answer(1, 'allow');
    expect((await steps).map((r) => r.ok)).toEqual([true, true]);
    expect(t.cards).toHaveLength(1);
    expect(t.done.map((a) => a.key).sort()).toEqual(['enter', 'tab']);
    expect(t.doneInCloud).toEqual([]);
    expect(shown).toEqual([chat.id, chat.id]);
    expect(t.sign.names).toEqual([t.bot.name]);

    // a picture comes back to the chat it belongs to
    const shot = await t.use.act({ type: 'screenshot' }, chat.id);
    expect(shot.frame).toMatchObject({ threadId: chat.id });

    await end();
    await until(() => t.sign.names.length === 0);
    // the yes holds for the chat: its next turn isn't asked again, another chat is
    const end2 = await chat.turn();
    expect((await t.use.batch([key, key], 'none', chat.id))).toMatchObject({ ok: true, done: 2 });
    expect(t.cards).toHaveLength(1);
    await end2();
    const other = await t.busy();
    await other.turn();
    const step = t.use.act(key, other.id);
    await t.answer(2, 'allow');
    expect((await step).ok).toBe(true);
  });

  it('takes a no for the rest of the turn, and may ask again in the next', async () => {
    const t = await pair();
    await t.link();
    const chat = await t.busy();
    const end = await chat.turn();
    const first = why(t.use.act(key, chat.id));
    await t.answer(1, 'deny');
    expect(await first).toMatch(/said no to using Ada’s PC/);
    expect(await why(t.use.act(key, chat.id))).toMatch(/said no/);
    expect(t.cards).toHaveLength(1);
    await end();
    await chat.turn();
    const again = t.use.act(key, chat.id);
    await t.answer(2, 'allow');
    expect((await again).ok).toBe(true);
    expect(t.done).toHaveLength(1);
  });

  it('stops at once when Stop is pressed on the sign, in the middle of a batch too, and needs a new yes after', async () => {
    let press: (() => void) | null = null;
    const t = await pair({ onAct: (a) => { if (a.key === 'f5') press?.(); } });
    await t.link();
    const chat = await t.busy();
    await chat.turn();
    const first = t.use.act(key, chat.id);
    await t.answer(1, 'allow');
    await first;
    press = t.sign.press;
    expect(press).toBeTypeOf('function');
    expect(await why(t.use.batch([{ ...key, key: 'f5' }, { ...key, key: 'f6' }], 'none', chat.id))).toMatch(/pressed Stop on Ada’s PC/);
    expect(t.done.map((a) => a.key)).toEqual(['enter', 'f5']);
    expect(t.sign.names).toEqual([]);
    const again = t.use.act(key, chat.id);
    await t.answer(2, 'allow');
    expect((await again).ok).toBe(true);
  });

  it('never presses a button that spends money without the person’s yes to that button', async () => {
    const t = await pair();
    await t.link();
    const chat = await t.busy();
    await chat.turn();
    const seen = t.use.act(look, chat.id);
    await t.answer(1, 'allow');
    expect(await seen).toMatchObject({ ok: true, text: 'snapshot', frame: { threadId: chat.id } });
    const no = t.use.act(pay, chat.id);
    await until(() => t.cards.length === 2);
    expect(t.cards[1]!.title).toContain('Place order');
    await t.answer(2, 'cancel');
    expect(await no).toMatchObject({ ok: false, text: expect.stringMatching(/did not confirm the purchase/) });
    expect(t.done).toEqual([]);
    const yes = t.use.act(pay, chat.id);
    await t.answer(3, 'confirm');
    expect((await yes).ok).toBe(true);
    expect(t.done).toHaveLength(1);
  });

  it('says so, without asking the person anything, when the computer is paused, locked or off', async () => {
    let locked = false;
    const t = await pair({ pc: { screenLocked: () => locked } });
    const g = await t.link();
    const chat = await t.busy();
    await chat.turn();
    t.pc.services.computer.pause();
    expect(await why(t.use.act(key, chat.id))).toMatch(/can’t be used right now.*paused/);
    expect(await t.use.check()).toMatchObject({ ok: false, name: PC });
    t.pc.services.computer.resume();
    locked = true;
    expect(await why(t.use.act(key, chat.id))).toMatch(/screen is locked/);
    locked = false;
    expect(await t.use.check()).toEqual({ ok: true, name: PC });
    // switched off on the computer itself: it leaves the relay, so the cloud can only say it isn't there
    t.pc.services.macLink.revoke(g.id);
    await until(() => t.relay.hosts.size === 0);
    expect(await why(t.use.act(key, chat.id))).toMatch(/isn’t reachable right now/);
    expect(t.cards).toEqual([]);
    expect(t.done).toEqual([]);
  });

  it('keeps Labib’s own windows, and keys with no window to go to, out of the agent’s reach', async () => {
    const t = await pair();
    await t.link();
    const chat = await t.busy();
    await chat.turn();
    const own = t.use.act({ ...key, pid: process.pid }, chat.id);
    await t.answer(1, 'allow');
    expect(await own).toMatchObject({ ok: false, text: expect.stringMatching(/Labib’s own window/) });
    expect(await t.use.act({ type: 'type', text: 'hello' }, chat.id)).toMatchObject({ ok: false });
    expect(t.done).toEqual([]);
  });

  it('takes its sign down by itself when the cloud goes quiet', async () => {
    const t = await pair();
    t.pc.services.pcControl.idleMs = 60;
    await t.link();
    const chat = await t.busy();
    await chat.turn();
    const step = t.use.act(key, chat.id);
    await t.answer(1, 'allow');
    await step;
    expect(t.sign.seen.length).toBeGreaterThan(0);
    await until(() => t.sign.names.length === 0);
    // the person's yes still holds: it only went quiet
    expect((await t.use.act(key, chat.id)).ok).toBe(true);
    expect(t.cards).toHaveLength(1);
  });
});

describe('the link', () => {
  it('opens the screen and not the files, and a files link not the screen', async () => {
    const t = await pair();
    const screen = await t.link();
    const files = await t.pc.services.macLink.create('Labib Cloud');
    const base = `http://127.0.0.1:${t.pc.gateway.port}`;
    const as = (path: string, token: string, body?: unknown) => fetch(base + path, { headers: { authorization: `Bearer ${token}` }, ...(body !== undefined ? { method: 'POST', body: JSON.stringify(body) } : {}) });
    expect((await as(LINK_COMPUTER_PATH, screen.token, { op: 'hello' })).status).toBe(200);
    expect((await as(LINK_COMPUTER_PATH, files.token, { op: 'hello' })).status).toBe(401);
    expect((await as(LINK_COMPUTER_PATH, t.pc.ownerToken, { op: 'hello' })).status).toBe(401);
    expect((await fetch(`${base}${LINK_COMPUTER_PATH}?token=${screen.token}`, { method: 'POST', body: '{"op":"hello"}' })).status).toBe(401);
    expect((await as('/api/link/roots', screen.token)).status).toBe(401);
    expect((await as('/api/link/roots', files.token)).status).toBe(200);
    expect((await as(LINK_COMPUTER_PATH, screen.token, { op: 'format_disk' })).status).toBe(400);
    // Settings shows them apart, and one cloud computer uses the screen at a time
    const s = t.pc.services.macLink.status();
    expect(s.computer?.id).toBe(screen.id);
    expect(s.links.map((l) => l.id)).toEqual([files.id]);
    const next = await t.pc.services.macLink.create('Labib Cloud', 'computer');
    expect(t.pc.services.macLink.status().computer?.id).toBe(next.id);
    // another link keeps the relay up: the old one is refused, and the cloud forgets it
    expect(await t.use.check()).toMatchObject({ ok: false });
    expect(t.use.status()).toEqual({});
  });

  it('is what gives the agents computer tools: without it they are told how the person switches it on', async () => {
    const t = await pair();
    const chat = await t.busy();
    await chat.turn();
    expect(t.cloud.services.bots.instructionsOptions().pc).toBeUndefined();
    expect(await why(t.use.act(key, chat.id))).toMatch(/Let your agents use this computer/);
    await t.link();
    expect(t.cloud.services.bots.instructionsOptions().pc).toEqual({ name: PC, machine: 'PC' });
    const kept = join(systemDirOf(t.cloud.ctx.paths), 'pc-use.json');
    expect(existsSync(kept)).toBe(true);
    if (process.platform !== 'win32') expect((await import('node:fs')).statSync(kept).mode & 0o777).toBe(0o600);
    expect(JSON.parse(readFileSync(kept, 'utf8'))).toMatchObject({ pc: { name: PC } });
    expect(JSON.stringify(t.use.status())).not.toMatch(/token|connectKey/);
    t.use.unlink();
    expect(t.cloud.services.bots.instructionsOptions().pc).toBeUndefined();
  });

  it('is for a cloud computer, and a phone can’t make it', async () => {
    const t = await pair();
    expect(() => t.pc.services.pcUse.link({ linkId: 'lnk_a', token: 'x'.repeat(32), connectId: 'c', connectKey: 'k', name: PC, platform: 'win32' })).toThrow(/already use this computer/);
    const phone = { role: 'full', deviceId: 'phone' } as CallCtx;
    expect(() => checkRole('pcUse.link', {}, phone)).toThrow();
    expect(() => checkRole('pcUse.unlink', {}, phone)).toThrow();
  });
});
