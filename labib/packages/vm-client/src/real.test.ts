/**
 * The compiled `labib-vmd` (labib/vmd), spawned for real in its fake-hypervisor mode: no machine boots, but the program,
 * its stdio protocol, this client, the backend and the screen source are all the real ones.
 *
 * Needs `cargo build` in labib/vmd first (it is skipped when the binary is not there; set LABIB_VMD to point at one).
 */
import { createServer } from 'node:net';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { VmBackend } from './backend';
import { VmdClient } from './client';
import { locateVmd } from './locate';
import { VmScreenSource } from './screenSource';
import { VmService } from './service';
import type { DoorRequest, Frame, SetupProgress } from './types';

const devRoot = fileURLToPath(new URL('../../../vmd', import.meta.url));
const binary = locateVmd({ devRoot, execPath: '/nowhere/app', resourcesPath: '/nowhere/res' });
const tmp = mkdtempSync(join(tmpdir(), 'labib-vm-client-'));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

const echoServer = (): Promise<{ port: number; close: () => void }> => new Promise((resolve) => {
  const server = createServer((s) => { s.once('data', () => s.end('pong')); });
  server.listen(0, '127.0.0.1', () => resolve({ port: (server.address() as { port: number }).port, close: () => server.close() }));
});

describe.skipIf(!binary)('the real labib-vmd (fake hypervisor)', () => {
  it('sets a computer up, shows its screen, takes input, runs commands, moves files and asks about the door', async () => {
    const dataDir = join(tmp, 'data');
    const client = await VmdClient.spawn({ binary: binary!, dataDir, fake: true, args: ['--fake-boot-ms', '20'] });
    try {
      const hello = await client.hello();
      expect(hello).toMatchObject({ name: 'labib-vmd', protocol_version: '1', fake: true, hypervisor: 'fake' });
      expect(hello.methods).toContain('screen.frames');
      expect(await client.status()).toMatchObject({ status: 'not_set_up', set_up: false });
      await expect(client.start()).rejects.toMatchObject({ kind: 'not_set_up', code: -32001 });

      // set-up, with its progress
      const steps: string[] = [];
      client.on('setup.progress', (p: SetupProgress) => steps.push(p.step));
      await client.setup();
      expect(await client.status()).toMatchObject({ status: 'running', set_up: true });
      await new Promise((r) => setTimeout(r, 50));
      expect(new Set(steps)).toEqual(new Set(['download', 'disk', 'first_boot', 'desktop']));

      // AppuBot's backend over the real sidecar
      const backend = new VmBackend(client);
      await backend.init();
      const shot = await backend.screenshot({ maxWidth: 640, quality: 0.8 });
      expect(shot).toMatchObject({ width: 640, height: 400, mimeType: 'image/jpeg' });
      expect(Buffer.from(shot.data, 'base64').subarray(0, 2).toString('hex')).toBe('ffd8');
      expect(await backend.screenSize()).toEqual({ width: 1280, height: 800, scale: 1 });

      // a click in the picture's pixels lands on the screen's, and a frame shows it
      const frames: Frame[] = [];
      const stop = await client.subscribeFrames('main', { fps: 30, max_width: 1280, quality: 90 }, (f) => frames.push(f));
      await backend.act({ type: 'click', x: 50, y: 60 } as never);
      await expect.poll(() => frames.length, { timeout: 10_000 }).toBeGreaterThanOrEqual(2);
      await stop();
      expect(frames[0]).toMatchObject({ screen: 'main', screen_width: 1280, format: 'jpeg' });
      await backend.act({ type: 'type', text: 'مرحبا' } as never);
      await backend.act({ type: 'hotkey', key: 'cmd+l' } as never);
      const opened = await backend.act({ type: 'open_app', app: 'firefox-esr' } as never);
      expect(opened.opened).toEqual({ pid: 1, windowId: 1 });

      // live view's source
      const src = new VmScreenSource(client);
      const first = await src.frame({ maxDim: 320, quality: 0.6, after: -1 });
      expect(first).toMatchObject({ width: 320, bounds: { width: 1280, height: 800 } });
      expect(await src.frame({ maxDim: 320, quality: 0.6, after: first.seq! })).toMatchObject({ unchanged: true });

      // commands and files
      expect((await client.run('ls /workspace')).stdout).toContain('fake ran: ls /workspace');
      expect(await client.writeFile('/workspace/hello.txt', 'hello لبيب')).toBe(14);
      const read = await client.readFile('/workspace/hello.txt');
      expect(read.data.toString('utf8')).toBe('hello لبيب');
      expect((await client.listFiles('/workspace')).entries.map((e) => e.name)).toEqual(['hello.txt']);
      const big = join(tmp, 'big.bin');
      writeFileSync(big, Buffer.alloc(2 * 1024 * 1024, 7));
      expect(await client.copyIn(big, '/workspace/big.bin')).toBe(2 * 1024 * 1024);
      const back = join(tmp, 'back.bin');
      expect(await client.copyOut('/workspace/big.bin', back)).toBe(2 * 1024 * 1024);
      expect(readFileSync(back).equals(readFileSync(big))).toBe(true);
      await expect(client.readFile('/etc/passwd')).rejects.toMatchObject({ kind: 'machine' });

      // who drives: the person takes the controls, and an agent's input is refused
      await client.control('main', 'person');
      await expect(client.input('main', { kind: 'move', x: 1, y: 1 })).rejects.toMatchObject({ kind: 'person_drives', code: -32002 });
      await client.input('main', { kind: 'move', x: 1, y: 1 }, { who: 'person' });
      await client.control('main', 'agent');

      // the door: the machine asks, the app answers
      const server = await echoServer();
      try {
        const asked: DoorRequest[] = [];
        client.on('door.request', (r) => {
          asked.push(r);
          void client.decideDoor(r.id, r.port === server.port ? { allow: true } : { allow: false, reason: 'not that port' });
        });
        const ok = await client.run(`door localhost ${server.port}`);
        expect(ok.stdout).toBe('ready: pong');
        const no = await client.run('door localhost 9');
        expect(no.stdout).toBe('refused: not that port');
        expect(asked.map((a) => [a.host, a.local, a.setup])).toEqual([['localhost', true, false], ['localhost', true, false]]);
      } finally { server.close(); }

      // stop and wake
      await client.stop();
      expect((await client.status()).status).toBe('off');
    } finally {
      await client.close();
    }
    expect(client.isClosed).toBe(true);
  }, 90_000);

  it('through VmService: a missing set-up is reported, the door fails closed without a handler', async () => {
    const dataDir = join(tmp, 'data2');
    const service = new VmService({ dataDir, fake: true, args: ['--fake-boot-ms', '20'], locate: { devRoot, execPath: '/nowhere/app', resourcesPath: '/nowhere/res' } });
    try {
      const backend = service.backend();
      await expect(backend.init()).rejects.toMatchObject({ kind: 'not_set_up' });
      await (await service.client()).setup();
      await backend.init();
      expect(existsSync(join(dataDir, 'computer', 'ready'))).toBe(true);
      const c = await service.client();
      // no handler: refused
      const out = await c.run('door localhost 9');
      expect(out.stdout).toMatch(/^refused: /);
    } finally {
      await service.dispose();
    }
  }, 60_000);

  it('an ended sidecar fails what waits and is started again by the service', async () => {
    const dataDir = join(tmp, 'data3');
    const service = new VmService({ dataDir, fake: true, locate: { devRoot, execPath: '/nowhere/app', resourcesPath: '/nowhere/res' } });
    try {
      const first = await service.client();
      await first.close();
      expect(first.isClosed).toBe(true);
      const second = await service.client();
      expect(second).not.toBe(first);
      expect((await second.status()).status).toBe('not_set_up');
    } finally {
      await service.dispose();
    }
  }, 30_000);

  it('a program that cannot start is an error, not a hang', async () => {
    await expect(VmdClient.spawn({ binary: join(tmp, 'no-such-vmd'), dataDir: tmp })).rejects.toThrow(/ENOENT|ended/);
  });
});
