/**
 * LABIB (#19): a phone that reaches READY and is let go for not signing in leaves a line in the log, and the line says
 * what it did meanwhile: nothing at all, or what it last asked and how that was answered. Without that, a phone that
 * never connects to a cloud computer is a log line with no clue (a refused pairing, a revoked token and a phone that
 * said nothing all read "did not sign in").
 */
import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createCore, type Core } from '../app';
import { TestPhone } from '../testing/channelPhone';
import { FakeRuntime } from '../testing/fakeRuntime';
import type { Logger } from '../util';

const cores: Core[] = [];
const roots: string[] = [];
const phones: TestPhone[] = [];
afterEach(async () => {
  for (const p of phones.splice(0)) p.close();
  for (const c of cores.splice(0)) await c.stop();
  for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true });
});

/** a core whose phone streams must sign in within 300 ms; its warnings are collected */
function makeCore(): { core: Core; warnings: string[] } {
  const root = mkdtempSync(join(tmpdir(), 'labib-drop-'));
  roots.push(root);
  const warnings: string[] = [];
  const log: Logger = { debug() {}, info() {}, warn: (m: string) => { warnings.push(m); }, error() {} };
  const core = createCore({
    paths: { dataDir: join(root, 'data'), botsRoot: join(root, 'bots'), filesDir: join(root, 'data', 'files'), logsDir: join(root, 'logs'), bridgePath: '/nonexistent/bridge.mjs' },
    runtime: (hooks) => new FakeRuntime(hooks),
    openExternal: () => undefined, openTerminal: () => undefined, nativeNotify: () => undefined,
    version: '0.0.0-test', hostName: 'test-mac', log, validate: true, port: 0, quiet: true,
    computerBackends: () => [], helperTransport: () => null,
    connect: { relayUrl: 'ws://127.0.0.1:9', stream: { signInMs: 300, idleMs: 60_000, bodyMs: 60_000 } },
  });
  cores.push(core);
  return { core, warnings };
}

async function phoneOf(core: Core): Promise<TestPhone> {
  const p = await TestPhone.direct(`ws://127.0.0.1:${core.gateway.port}/secure`, core.services.connect.key());
  phones.push(p);
  return p;
}

const dropLine = async (warnings: string[]): Promise<string> => {
  const end = Date.now() + 3000;
  while (!warnings.some((w) => w.includes('dropping a phone'))) {
    if (Date.now() > end) throw new Error(`no line about a dropped phone: ${JSON.stringify(warnings)}`);
    await new Promise((r) => setTimeout(r, 10));
  }
  return warnings.find((w) => w.includes('dropping a phone'))!;
};

describe('the line about a phone that did not sign in', () => {
  it('says it sent nothing', async () => {
    const { core, warnings } = makeCore();
    await core.start();
    await phoneOf(core);
    expect(await dropLine(warnings)).toBe('connect: dropping a phone (did not sign in: it sent nothing after READY)');
  });

  it('says what it last asked and how it was answered (a refused pairing), without the query', async () => {
    const { core, warnings } = makeCore();
    await core.start();
    const phone = await phoneOf(core);
    const refused = await phone.request('POST', '/api/pair?x=secret', { code: '000000', device: { id: 'ph_x', name: 'P', platform: 'android' } });
    expect(refused.status).toBe(403);
    const line = await dropLine(warnings);
    expect(line).toBe('connect: dropping a phone (did not sign in: 1 request(s) and 0 socket(s) opened, last POST /api/pair -> 403)');
    expect(line).not.toContain('secret');
  });

  it('says the gateway turned its sign-in away (a token the computer does not know)', async () => {
    const { core, warnings } = makeCore();
    await core.start();
    const phone = await phoneOf(core);
    expect(await phone.openGateway(1, 'not-a-token', 'x')).toContain('"ok":false');
    expect(await dropLine(warnings)).toMatch(/did not sign in: 0 request\(s\) and 1 socket\(s\) opened, last socket closed 1008 \(unauthorized\)/);
  });
});

