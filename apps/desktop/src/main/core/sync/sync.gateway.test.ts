/**
 * Sync over a real gateway connection (docs/SYNC-PLAN.md, Phase 2): a computer's copy and another Labib, through the
 * `sync.*` methods with their schemas and who may call them, the bytes of an agent's files included, and that copy's
 * windows told what came in.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import WebSocket from 'ws';
import { GatewayClient } from '@appubot/client';
import { BotSchema, type EventName } from '@appubot/protocol';
import { createCore, type Core } from '../app';
import { Store } from '../store';
import { FakeRuntime } from '../testing/fakeRuntime';
import { silentLogger } from '../util';
import { gatewayPeer } from './cloudLink';
import { syncWith } from './peer';
import { SyncOps } from './syncOps';

const WS = WebSocket as unknown as typeof globalThis.WebSocket;
let root: string;
let core: Core;
let base: string;
const clients: GatewayClient[] = [];
const wasSync = process.env.LABIB_SYNC;

function client(token: string, id: string): GatewayClient {
  const c = new GatewayClient({ baseUrl: base, token, device: { id, name: id, platform: 'desktop', appVersion: '2026.12.21' }, WebSocketImpl: WS, callTimeoutMs: 10_000 });
  clients.push(c);
  return c;
}
const connected = (c: GatewayClient) => new Promise<void>((resolve, reject) => {
  const off = c.onState((s, err) => {
    if (s === 'connected') { off(); resolve(); }
    if (s === 'unauthorized') { off(); reject(new Error(`unauthorized: ${err}`)); }
  });
  c.connect();
});

beforeAll(async () => {
  process.env.LABIB_SYNC = '1';
  root = mkdtempSync(join(tmpdir(), 'labib-sync-gw-'));
  core = createCore({
    paths: { dataDir: join(root, 'data'), botsRoot: join(root, 'bots'), filesDir: join(root, 'data', 'files'), logsDir: join(root, 'logs'), bridgePath: '/nonexistent/bridge.mjs' },
    runtime: (hooks) => new FakeRuntime(hooks),
    openExternal: () => undefined, openTerminal: () => undefined, nativeNotify: () => undefined,
    version: '0.0.0-test', hostName: 'cloud', log: silentLogger, validate: true, port: 0, host: '127.0.0.1', quiet: true,
    computerBackends: () => [], helperTransport: () => null,
  });
  await core.start();
  base = `http://127.0.0.1:${core.gateway.port}`;
});

afterAll(async () => {
  for (const c of clients) c.close();
  await core.stop();
  rmSync(root, { recursive: true, force: true });
  if (wasSync === undefined) delete process.env.LABIB_SYNC; else process.env.LABIB_SYNC = wasSync;
});

describe('sync over the gateway', () => {
  it('brings an agent, its memory and its files to the other Labib, and tells its windows', async () => {
    expect(core.ctx.s.sync).toBeDefined();
    // the computer's own copy
    const dir = mkdtempSync(join(root, 'computer-'));
    const botsRoot = join(dir, 'Labib');
    const workspace = join(botsRoot, 'writer');
    mkdirSync(join(workspace, 'notes'), { recursive: true });
    const store = new Store(join(dir, 'data'), silentLogger);
    const mine = new SyncOps(join(dir, 'data'), silentLogger, { botsRoot, filesDir: join(dir, 'data', 'files') });
    mine.attach(store);
    const bot = BotSchema.parse({ id: 'writer', slug: 'writer', name: 'Writer', providerId: 'claude-code', workspace, createdAt: 1, updatedAt: 1 });
    store.bots.update((l) => [...l, bot]);
    store.flush();
    writeFileSync(join(workspace, 'MEMORY.md'), '# Memory - Writer\n\n- [2026-12-21] Likes tea\n');
    mine.memoryChanged('writer', readFileSync(join(workspace, 'MEMORY.md'), 'utf8'));
    const big = Buffer.alloc(1_300_000, 7); // more than one piece of 512 KB
    writeFileSync(join(workspace, 'notes', 'plan.bin'), big);
    mine.scanAgent(bot);

    const owner = client(core.ownerToken, 'computer');
    await connected(owner);
    const told: EventName[] = [];
    owner.onAny((event) => { told.push(event); });

    const r = await syncWith(mine, gatewayPeer(owner));
    expect(r.sent).toBeGreaterThan(0);
    expect(r.missingThere).toEqual([]);

    const theirs = core.ctx.s.bots.get('writer');
    expect(theirs?.name).toBe('Writer');
    expect(theirs!.workspace).not.toBe(workspace); // a folder of its own on that computer
    expect(readFileSync(join(theirs!.workspace, 'MEMORY.md'), 'utf8')).toContain('Likes tea');
    expect(readFileSync(join(theirs!.workspace, 'notes', 'plan.bin')).equals(big)).toBe(true);
    expect(existsSync(join(theirs!.workspace, 'CLAUDE.md'))).toBe(true); // made whole like an agent made there
    await new Promise((res) => setTimeout(res, 50));
    expect(told).toContain('bot.updated');

    // a second round finds nothing new on either side
    const again = await syncWith(mine, gatewayPeer(owner));
    expect(again.sent + again.received + again.fetched + again.given).toBe(0);
  });

  it('is only for the person\'s own devices with full access', async () => {
    const owner = client(core.ownerToken, 'computer-2');
    await connected(owner);
    const info = await owner.call('pairing.start', {});
    const res = await fetch(`${base}/api/pair`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: info.code, device: { id: 'ipad', name: 'iPad', platform: 'ios', appVersion: '2026.12.21' } }) });
    const body = await res.json() as { token: string; deviceId: string };
    core.ctx.store.devices.update((f) => ({ ...f, devices: f.devices.map((d) => (d.id === body.deviceId ? { ...d, role: 'limited' as const } : d)) }));
    const ipad = client(body.token, 'ipad');
    await connected(ipad);
    expect(core.ctx.gateway.onlineDevices().size).toBe(1);
    await expect(ipad.call('sync.hello', {})).rejects.toMatchObject({ code: 'forbidden' });
    await expect(ipad.call('sync.keys', { keys: [] })).rejects.toMatchObject({ code: 'forbidden' });
    await expect(ipad.call('sync.missing', { vector: {}, limit: 10 })).rejects.toMatchObject({ code: 'forbidden' });
    await expect(ipad.call('sync.status', {})).rejects.toMatchObject({ code: 'forbidden' });
    await expect(ipad.call('sync.bringBack', {})).rejects.toMatchObject({ code: 'forbidden' });
    // nor does it hear of it
    const heard: Record<'owner' | 'ipad', string[]> = { owner: [], ipad: [] };
    owner.onAny((e) => { heard.owner.push(e); });
    ipad.onAny((e) => { heard.ipad.push(e); });
    core.ctx.bus.emit('sync.updated', { on: true, one: false });
    await vi.waitFor(() => expect(heard.owner).toContain('sync.updated'));
    await new Promise((r) => setTimeout(r, 50));
    expect(heard.ipad).not.toContain('sync.updated');
  });

  it('isn\'t a person using the computer, so a cloud computer still goes to sleep', async () => {
    const owner = client(core.ownerToken, 'computer-3');
    await connected(owner);
    const info = await owner.call('pairing.start', {});
    const res = await fetch(`${base}/api/pair`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: info.code, device: { id: 'pc', name: 'PC', platform: 'desktop', appVersion: '2026.12.21' } }) });
    const body = await res.json() as { token: string; deviceId: string };
    const window = client(body.token, 'pc');
    await connected(window);
    expect(core.ctx.gateway.onlineDevices().has(body.deviceId)).toBe(true);
    window.close();
    const sync = client(body.token, 'pc');
    await connected(sync);
    await sync.call('sync.hello', {});
    // the key to the secrets isn't for a device that can only use this Labib, however much it may
    await expect(sync.call('sync.keys', { keys: [] })).rejects.toMatchObject({ code: 'forbidden' });
    core.services.vault.save({ kind: 'login', name: 'Bank', secrets: { password: 'hunter2' } });
    expect((await owner.call('sync.keys', { keys: [] })).keys).toHaveLength(1);
    await new Promise((r) => setTimeout(r, 100));
    expect(core.ctx.gateway.onlineDevices().has(body.deviceId)).toBe(false);
  });
});
