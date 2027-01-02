/**
 * LABIB: the screenshot of a computer-use step goes only to a device that asked for it (`COMPUTER_FRAMES_FEATURE`). Counted in
 * events, encodes and bytes: a window or phone as we ship it gets the step's facts and not its picture, and the agent
 * gets its picture whole.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import WebSocket from 'ws';
import { GatewayClient, type WebSocketLike } from '@appubot/client';
import { COMPUTER_FRAMES_FEATURE, GATEWAY_FEATURES, PROTOCOL_VERSION } from '@appubot/protocol';
import { createCore, type Core } from './app';
import type { ComputerBackend } from './services/computerBackend';
import { FakeRuntime } from './testing/fakeRuntime';
import { silentLogger } from './util';

type Rec = Record<string, unknown>;
const PICTURE = 'P'.repeat(200_000);
const SMALL = 'S'.repeat(50_000);

let core: Core;
let root: string;
let threadId: string;
let encodes = 0;
const open: { close(): void }[] = [];

const backend = {
  name: 'native', init: async () => undefined, permissions: async () => ({ accessibility: true, screenRecording: true }), requestPermissions: async () => undefined,
  screenSize: async () => ({ width: 1440, height: 900, scale: 1 }),
  screenshot: async () => ({ data: PICTURE, mimeType: 'image/jpeg', width: 1440, height: 900 }),
  act: async () => ({ text: 'ok' }), shutdown: async () => undefined,
} as unknown as ComputerBackend;

/** A device's socket, read raw. */
async function connect(features?: string[], resume: { lastSeq?: number; bootId?: string } = {}) {
  const ws = new WebSocket(`ws://127.0.0.1:${core.gateway.port}/ws`);
  const got: Rec[] = [];
  let bytes = 0;
  const hello = await new Promise<Rec>((resolve, reject) => {
    ws.on('error', reject);
    ws.on('open', () => ws.send(JSON.stringify({ type: 'connect', protocolVersion: PROTOCOL_VERSION, token: core.ownerToken, device: { id: 'win', name: 'Window', platform: 'desktop' }, ...(features ? { features } : {}), ...resume })));
    ws.on('message', (d) => {
      const f = JSON.parse(String(d)) as Rec;
      if (f.type === 'hello') resolve(f);
      else { got.push(f); bytes += String(d).length; }
    });
  });
  open.push(ws);
  const named = (event: string) => got.filter((f) => f.event === event);
  return { ws, hello, named, bytes: () => bytes };
}
const until = async (test: () => boolean) => { const end = Date.now() + 5000; while (!test()) { if (Date.now() > end) throw new Error('timed out'); await new Promise((r) => setTimeout(r, 10)); } };
const step = () => core.services.computer.act({ type: 'screenshot' }, threadId);
/** everything sent so far has arrived: an event made after it did */
const settled = async (d: { named: (e: string) => Rec[] }) => {
  await new Promise((r) => setTimeout(r, 20)); // (frames go out a tick after their step)
  const n = d.named('thread.deleted').length;
  core.ctx.bus.emit('thread.deleted', { id: 'thr_marker' });
  await until(() => d.named('thread.deleted').length > n);
};

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'labib-gw-frames-'));
  core = createCore({
    paths: { dataDir: join(root, 'data'), botsRoot: join(root, 'bots'), filesDir: join(root, 'data', 'files'), logsDir: join(root, 'logs'), bridgePath: '/nonexistent/bridge.mjs' },
    runtime: (hooks) => new FakeRuntime(hooks),
    openExternal: () => undefined, openTerminal: () => undefined, nativeNotify: () => undefined,
    version: '0.0.0-test', hostName: 'test', log: silentLogger, validate: true, port: 0, host: '127.0.0.1', quiet: true,
    computerBackends: () => [backend], helperTransport: () => null,
    imageCodec: { encode: () => { encodes++; return { data: SMALL, mimeType: 'image/jpeg', width: 1280, height: 800 }; } },
  });
  await core.start();
  core.services.computer.settleMs = 0;
  const bot = core.services.bots.create({ name: 'Ada', providerId: 'claude-code' } as Parameters<typeof core.services.bots.create>[0]);
  threadId = core.services.threads.chatFor(bot.id).id;
});
beforeEach(() => { encodes = 0; core.services.computer.setLiveView(true); });
afterAll(async () => {
  for (const o of open) o.close();
  await core.stop();
  rmSync(root, { recursive: true, force: true });
});

describe('the screenshot of a computer-use step', () => {
  it('stays home when nobody asked: our own client gets the step and no picture, the agent gets its picture whole', async () => {
    const seen: string[] = [];
    let down = 0;
    const c = new GatewayClient({
      baseUrl: `http://127.0.0.1:${core.gateway.port}`, token: core.ownerToken, device: { id: 'app', name: 'App', platform: 'desktop' },
      openSocket: (url) => { const ws = new WebSocket(url); ws.on('message', (d) => { down += String(d).length; }); return ws as unknown as WebSocketLike; },
    });
    open.push(c);
    c.onAny((event) => seen.push(event));
    await new Promise<void>((resolve) => { c.onState((s) => { if (s === 'connected') resolve(); }); c.connect(); });
    const old = await connect(); // a window from before features were named at all
    const before = down;
    for (let i = 0; i < 3; i++) expect((await step()).frame).toMatchObject({ data: PICTURE, mimeType: 'image/jpeg', width: 1440, height: 900, threadId });
    await settled(old);
    await until(() => seen.includes('thread.deleted'));
    expect(seen.filter((e) => e === 'computer.action')).toHaveLength(3);
    expect(old.named('computer.action')).toHaveLength(3);
    expect(seen).not.toContain('computer.frame');
    expect(old.named('computer.frame')).toHaveLength(0);
    expect(encodes).toBe(0);
    // three steps' facts: nowhere near one picture
    expect(down - before).toBeLessThan(20_000);
    expect(old.bytes()).toBeLessThan(20_000);
  });

  it('goes to the device that asked, and to nobody once Live view is off', async () => {
    const asks = await connect([...GATEWAY_FEATURES, COMPUTER_FRAMES_FEATURE]);
    const other = await connect([...GATEWAY_FEATURES]);
    await step();
    await settled(asks);
    await settled(other);
    expect(asks.named('computer.frame').map((f) => (f.payload as Rec).data)).toEqual([PICTURE]);
    expect(other.named('computer.frame')).toHaveLength(0);

    core.services.computer.setLiveView(false);
    await step();
    await settled(asks);
    expect(asks.named('computer.frame')).toHaveLength(1);
    expect(asks.named('computer.action')).toHaveLength(2);
  });

  it('comes with a reconnect only to the device that asked', async () => {
    const first = await connect();
    const resume = { lastSeq: Number(first.hello.seq), bootId: String(first.hello.bootId) };
    first.ws.close();
    await step();
    await new Promise((r) => setTimeout(r, 20));
    const back = await connect(undefined, resume);
    const asks = await connect([COMPUTER_FRAMES_FEATURE], resume);
    await settled(back);
    await settled(asks);
    expect(back.hello.gap).toBeUndefined();
    expect(back.named('computer.action')).toHaveLength(1);
    expect(back.named('computer.frame')).toHaveLength(0);
    expect(asks.named('computer.frame')).toHaveLength(1);
  });
});
