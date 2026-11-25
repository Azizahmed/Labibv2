/**
 * The program itself, as the image's start script runs it: `labib-headless --data … --bots …`. Run from source with tsx here
 * (the end-to-end test runs the packed bundle).
 */
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const main = resolve(here, '../src/main.ts');
const roots: string[] = [];
afterEach(() => { for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true }); });

function run(args: string[], env: Record<string, string>): { out: () => string; exit: Promise<number | null>; kill(sig: NodeJS.Signals): void } {
  const child = spawn(process.execPath, ['--import', 'tsx', main, ...args], { env: { ...process.env, LABIB_CLOUD_CONTROL_TOKEN: '', ...env }, stdio: ['ignore', 'pipe', 'pipe'], cwd: resolve(here, '..') });
  let text = '';
  child.stdout.on('data', (d) => { text += String(d); });
  child.stderr.on('data', (d) => { text += String(d); });
  return { out: () => text, exit: new Promise((r) => child.on('exit', (code) => r(code))), kill: (s) => { child.kill(s); } };
}

const freePort = (): Promise<number> => new Promise((res, rej) => {
  const s = createServer();
  s.listen(0, '127.0.0.1', () => { const p = (s.address() as { port: number }).port; s.close(() => res(p)); });
  s.on('error', rej);
});

describe('labib-headless', { timeout: 150_000 }, () => {
  it('says how to use it, and exits 0', async () => {
    const r = run(['--help'], {});
    expect(await r.exit).toBe(0);
    expect(r.out()).toContain('labib-headless --data <dir> --bots <dir>');
    expect(r.out()).toContain('LABIB_CLOUD_CONTROL_TOKEN');
  });

  it('exits 2 and says what is missing when it is started without what the backend gives a computer', async () => {
    const r = run(['--data', '/tmp/x', '--bots', '/tmp/y'], {});
    expect(await r.exit).toBe(2);
    expect(r.out()).toMatch(/LABIB_CLOUD_CONTROL_TOKEN is required/);
  });

  it('starts, answers on its port, takes the backend’s control calls, and stops on SIGTERM', async () => {
    const root = mkdtempSync(join(tmpdir(), 'labib-entry-'));
    roots.push(root);
    const port = await freePort();
    const token = 'entry-token-entry-token-0123456789';
    const r = run(['--data', join(root, 'data'), '--bots', join(root, 'bots'), '--quiet'], {
      LABIB_CLOUD_CONTROL_TOKEN: token, LABIB_CLOUD_PORT: String(port), HOME: root, LABIB_BRIDGE_PATH: join(root, 'bridge.mjs'),
    });
    const base = `http://127.0.0.1:${port}`;
    const t0 = Date.now();
    for (;;) {
      try { if ((await fetch(`${base}/api/health`)).ok) break; } catch { /* not yet */ }
      if (Date.now() - t0 > 60_000) throw new Error(`did not start: ${r.out()}`);
      await new Promise((res) => setTimeout(res, 100));
    }
    const status = await fetch(`${base}/control/status`, { headers: { authorization: `Bearer ${token}` } });
    expect(status.status).toBe(200);
    expect(await status.json()).toMatchObject({ busy: false, revision: 1 });
    expect((await fetch(`${base}/control/status`)).status).toBe(401);
    r.kill('SIGTERM');
    expect(await r.exit).toBe(0);
    expect(r.out()).toContain('SIGTERM, stopping');
    // the tokens are not in anything it logged
    expect(r.out()).not.toContain(token);
  });
});
