/** Shared by the tests: a headless computer in this process (a fake agent runtime, nothing else started), with its own folders. */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FakeRuntime } from '../../desktop/src/main/core/testing/fakeRuntime';
import type { CoreDeps } from '../../desktop/src/main/core/context';
import { silentLogger } from '../../desktop/src/main/core/util';
import { parseConfig, type HeadlessConfig } from '../src/config';
import { startHeadless, type Headless } from '../src/start';

export const CONTROL_TOKEN = 'control-token-for-the-tests-0123456789';
export const BACKEND_TOKEN = 'bk_cmp_test.mac';

const roots: string[] = [];
const running: Headless[] = [];

export function configFor(root: string, env: Record<string, string> = {}): HeadlessConfig {
  return parseConfig(
    ['--data', join(root, 'data'), '--bots', join(root, 'bots'), '--quiet'],
    { LABIB_CLOUD_CONTROL_TOKEN: CONTROL_TOKEN, LABIB_CLOUD_PORT: '17999', HOME: root, ...env },
    root,
  );
}

export async function makeHeadless(o: { env?: Record<string, string>; deps?: Partial<CoreDeps>; fetch?: typeof fetch; root?: string } = {}): Promise<Headless & { root: string; url: string; cfg: HeadlessConfig }> {
  const root = o.root ?? mkdtempSync(join(tmpdir(), 'labib-headless-'));
  if (!o.root) roots.push(root);
  const cfg = { ...configFor(root, o.env), port: 0 };
  const h = await startHeadless(cfg, {
    log: silentLogger, env: {}, ...(o.fetch ? { fetch: o.fetch } : {}),
    deps: { runtime: (hooks) => new FakeRuntime(hooks), computerBackends: () => [], helperTransport: () => null, liveScreen: undefined, ...o.deps },
  });
  running.push(h);
  return Object.assign(h, { root, url: `http://127.0.0.1:${h.port}`, cfg });
}

export async function cleanup(): Promise<void> {
  for (const h of running.splice(0)) await h.stop();
  for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true });
}

export async function control(h: { url: string }, method: 'GET' | 'POST', path: string, body?: unknown, token: string | null = CONTROL_TOKEN): Promise<{ status: number; json: any }> {
  const res = await fetch(`${h.url}/control${path}`, {
    method, headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  return { status: res.status, json: text ? JSON.parse(text) : null };
}
