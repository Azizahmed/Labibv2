import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createCore, type Core } from '../app';
import { FakeRuntime } from '../testing/fakeRuntime';
import { silentLogger } from '../util';
import { isDirectoryLoaded } from './composio';

let core: Core;
let root: string;

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'appubot-composio-lazy-'));
  core = createCore({
    paths: { dataDir: join(root, 'data'), botsRoot: join(root, 'bots'), filesDir: join(root, 'data', 'files'), logsDir: join(root, 'logs'), bridgePath: '/nonexistent/bridge.mjs' },
    runtime: (hooks) => new FakeRuntime(hooks),
    openExternal: () => undefined,
    openTerminal: () => undefined,
    nativeNotify: () => undefined,
    version: '0.0.0-test',
    hostName: 'test-linux',
    log: silentLogger,
    validate: true,
    port: 0,
    host: '127.0.0.1',
    quiet: true,
    computerBackends: () => [],
    helperTransport: () => null,
  });
  await core.start();
});

afterAll(async () => {
  await core.stop();
  rmSync(root, { recursive: true, force: true });
});

describe('composio directory lazy loading', () => {
  it('does not load composioDirectory.json at startup or while signed out, and loads on first catalog access', async () => {
    const composio = core.services.composio;
    expect(isDirectoryLoaded()).toBe(false);
    expect(composio.status()).toMatchObject({ configured: false, signingIn: false, pending: [] });
    expect(composio.connectedSlugs()).toEqual([]);
    expect(composio.readySlugs()).toEqual([]);
    expect(composio.botApps({ appsOff: [] })).toEqual([]);
    await composio.warm();
    // Direct app lookups still work without loading the 2,046-toolkit Composio directory
    expect(composio.appName('paypal_direct')).toBe('PayPal');
    expect(isDirectoryLoaded()).toBe(false);

    // First Apps catalog access loads the directory lazily
    const page = await composio.catalog({ search: 'gmail', limit: 10 });
    expect(isDirectoryLoaded()).toBe(true);
    expect(page.toolkits.some((t) => t.slug === 'gmail')).toBe(true);
    expect(composio.appName('gmail')).toBe('Gmail');
  });
});
