// Computer use starting beside the window at launch (CoreDeps.computerStartAfter): core.start() doesn't wait for it,
// a phone's hello and the bots' steps do (this computer's own window doesn't: it hears the status when it comes).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import WebSocket from 'ws';
import { GatewayClient } from '@appubot/client';
import { createCore, type Core } from '../app';
import { FakeRuntime } from '../testing/fakeRuntime';
import { silentLogger } from '../util';
import type { ComputerBackend } from './computer';

let core: Core;
let root: string;
let letStart: () => void = () => undefined;
const started: string[] = [];

const backend: ComputerBackend = {
  name: 'native',
  init: async () => { started.push('init'); },
  permissions: async () => ({ accessibility: true, screenRecording: true }),
  requestPermissions: async () => undefined,
  screenSize: async () => ({ width: 1440, height: 900, scale: 2 }),
  screenshot: async () => ({ data: '', mimeType: 'image/png', width: 1440, height: 900 }),
  act: async () => ({ text: 'ok' }),
  shutdown: async () => undefined,
};

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'appubot-computer-start-'));
  core = createCore({
    paths: { dataDir: join(root, 'data'), botsRoot: join(root, 'bots'), filesDir: join(root, 'data', 'files'), logsDir: join(root, 'logs'), bridgePath: '/nonexistent/bridge.mjs' },
    runtime: (hooks) => new FakeRuntime(hooks),
    openExternal: () => undefined, openTerminal: () => undefined, nativeNotify: () => undefined,
    version: '0.0.0-test', hostName: 'test-mac', log: silentLogger, validate: true, port: 0, host: '127.0.0.1', quiet: true,
    computerBackends: () => [backend], helperTransport: () => null,
    computerStartAfter: new Promise<void>((r) => { letStart = r; }),
  });
  await core.start();
});

afterAll(async () => {
  await core.stop();
  rmSync(root, { recursive: true, force: true });
});

describe('computer use at launch', () => {
  it("doesn't hold up core.start; a phone's hello and the user's step wait for it, the window's hello doesn't", async () => {
    expect(started).toEqual([]);
    expect(core.services.computer.status().available).toBe(false);
    expect(core.services.computer.whenReady()).not.toBeNull();

    const client = (token: string, id: string) => new GatewayClient({ baseUrl: `http://127.0.0.1:${core.gateway.port}`, token, device: { id, name: 'test', platform: 'cli' }, WebSocketImpl: WebSocket as unknown as typeof globalThis.WebSocket, callTimeoutMs: 10_000 });
    const { code } = core.ctx.auth.startPairing(120);
    const [status, out] = await core.services.devices.pair({ code, device: { id: 'phone-1', name: 'Phone', platform: 'ios' } }, '127.0.0.1', undefined, 'local');
    expect(status).toBe(200);
    // this computer's own window: its snapshot at once (computer use not up yet), then the status once it is
    const win = client(core.ownerToken, 'test-desktop');
    const statuses: { available: boolean }[] = [];
    win.onAny((event, payload) => { if (event === 'computer.status') statuses.push(payload as { available: boolean }); });
    win.connect();
    const phone = client((out as { token: string }).token, 'phone-1');
    phone.connect();
    const step = core.services.computer.userAct({ type: 'key', key: 'return' });
    await waitUntil(() => !!win.snapshot);
    expect(win.snapshot!.computer).toMatchObject({ available: false });
    await new Promise((r) => setTimeout(r, 150));
    // still starting: no hello for the phone yet, the step waits rather than failing
    expect(phone.snapshot).toBeNull();

    letStart();
    await expect(step).resolves.toEqual({ text: 'ok' });
    await waitUntil(() => !!phone.snapshot);
    expect(started).toEqual(['init']);
    expect(phone.snapshot!.computer).toMatchObject({ available: true, permissions: { accessibility: true, screenRecording: true } });
    await waitUntil(() => statuses.some((x) => x.available));
    expect(core.services.computer.whenReady()).toBeNull();
    win.close();
    phone.close();
  });
  // LABIB: covers the deferred computer-use start

  it('defers loading Cua on Linux/Windows until first use, and skips loading on shutdown if unused', async () => {
    const origPlatform = process.platform;
    const tmp = mkdtempSync(join(tmpdir(), 'appubot-computer-lazy-'));
    let loads = 0;
    const calls: string[] = [];
    const fakeDriver = {
      callTool: async (name: string, json: string) => {
        calls.push(name);
        if (name === 'health_report') return { text: 'ok', images: [], isError: false, structuredJson: JSON.stringify({ checks: [{ name: 'ax_capability', status: 'pass' }, { name: 'screen_capture_capability', status: 'pass' }] }) };
        if (name === 'get_desktop_state' && json.includes('"display"')) return { text: 'ok', images: [], isError: false, structuredJson: JSON.stringify({ width: 1920, height: 1080, scale_factor: 1 }) };
        return { text: 'ok', images: [], isError: false, structuredJson: JSON.stringify({}) };
      },
      shutdown: async () => undefined,
    };
    const makeCore = (sub: string) => createCore({
      paths: { dataDir: join(tmp, sub, 'data'), botsRoot: join(tmp, sub, 'bots'), filesDir: join(tmp, sub, 'files'), logsDir: join(tmp, sub, 'logs'), bridgePath: '/nonexistent/bridge.mjs' },
      runtime: (hooks) => new FakeRuntime(hooks),
      openExternal: () => undefined, openTerminal: () => undefined, nativeNotify: () => undefined,
      version: '0.0.0-test', hostName: 'test-linux', log: silentLogger, validate: true, port: 0, host: '127.0.0.1', quiet: true,
      helperTransport: () => null,
      importCua: async () => { loads++; return { CuaDriver: { create: () => fakeDriver } }; },
    });
    Object.defineProperty(process, 'platform', { value: 'linux', configurable: true });
    let idleCore: Core | null = null;
    let activeCore: Core | null = null;
    try {
      // Unused instance: init + shutdown never loads Cua
      idleCore = makeCore('idle');
      await idleCore.start();
      expect(loads).toBe(0);
      expect(idleCore.services.computer.whenReady()).toBeNull();
      expect(idleCore.services.computer.status()).toMatchObject({ backend: 'cua-driver', available: true, permissions: { accessibility: true, screenRecording: true } });
      await idleCore.stop();
      idleCore = null;
      expect(loads).toBe(0);

      // Active instance: first computer-use call loads Cua lazily once
      activeCore = makeCore('active');
      await activeCore.start();
      expect(loads).toBe(0);
      await expect(activeCore.services.computer.userAct({ type: 'key', key: 'return' })).resolves.toEqual({ text: 'ok' });
      expect(loads).toBe(1);
      expect(calls).toContain('press_key');
      expect(activeCore.services.computer.status()).toMatchObject({ backend: 'cua-driver', available: true, screen: { width: 1920, height: 1080, scale: 1 } });
      await activeCore.stop();
      activeCore = null;
    } finally {
      await idleCore?.stop().catch(() => undefined);
      await activeCore?.stop().catch(() => undefined);
      Object.defineProperty(process, 'platform', { value: origPlatform, configurable: true });
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});

async function waitUntil(fn: () => boolean, ms = 5000): Promise<void> {
  const end = Date.now() + ms;
  while (!fn()) {
    if (Date.now() > end) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 20));
  }
}
