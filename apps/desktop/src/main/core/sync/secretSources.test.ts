/**
 * Every service whose secrets sync (secretSources.ts), through two real Labibs, each with a keychain of its own: what one
 * keeps the other has and can use, sealed its own way on its own disk, and neither's files nor logs show one in the clear.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { labibMainOverrides } from '@labib/wiring/main';
import { createCore, type Core } from '../app';
import { keyedSecretBox } from '../secretBox';
import { FakeRuntime } from '../testing/fakeRuntime';
import { silentLogger } from '../util';
import { localPeer, syncWith } from './peer';
import type { SecretRecord } from './secretSource';
import { secretSpecs } from './secretSources';

const wasSync = process.env.LABIB_SYNC;
let root: string;
let mac: Core;
let other: Core;

async function core(name: string, fill: number): Promise<Core> {
  const dir = join(root, name);
  const c = createCore({
    paths: { dataDir: join(dir, 'data'), botsRoot: join(dir, 'bots'), filesDir: join(dir, 'data', 'files'), logsDir: join(dir, 'logs'), bridgePath: '/nonexistent/bridge.mjs' },
    runtime: (hooks) => new FakeRuntime(hooks),
    openExternal: () => undefined, openTerminal: () => undefined, nativeNotify: () => undefined,
    version: '0.0.0-test', hostName: name, log: silentLogger, validate: true, port: 0, host: '127.0.0.1', quiet: true,
    computerBackends: () => [], helperTransport: () => null, secretBox: keyedSecretBox(Buffer.alloc(32, fill)), chatChannels: labibMainOverrides().chatChannels!,
    fetch: (async () => { throw new Error('offline'); }) as unknown as typeof fetch,
  });
  await c.start();
  return c;
}
const spec = (c: Core, name: string) => secretSpecs(c.ctx).find((s) => s.c === name)!;
const kept = (c: Core, name: string, id: string): SecretRecord | undefined => spec(c, name).source.read().find((r) => r.id === id);
/** as the service itself would save it, told to the log like any change of its own */
const save = (c: Core, name: string, r: SecretRecord) => { const s = spec(c, name).source; s.write([...s.read().filter((x) => x.id !== r.id), r], new Set([r.id])); s.onWrite?.(); s.flush?.(); };
const swap = () => syncWith(mac.services.sync!, localPeer(other.services.sync!));
const onDisk = (name: string): string => {
  const read = (dir: string): string => readdirSync(dir, { withFileTypes: true }).map((e) => (e.isDirectory() ? read(join(dir, e.name)) : readFileSync(join(dir, e.name), 'latin1'))).join('\n');
  return read(join(root, name, 'data'));
};

beforeAll(async () => {
  process.env.LABIB_SYNC = '1';
  root = mkdtempSync(join(tmpdir(), 'labib-sources-'));
  mac = await core('mac', 1);
  other = await core('other', 2);
});
afterAll(async () => {
  await mac?.stop();
  await other?.stop();
  rmSync(root, { recursive: true, force: true });
  if (wasSync === undefined) delete process.env.LABIB_SYNC; else process.env.LABIB_SYNC = wasSync;
});

describe('every service that keeps secrets', () => {
  it('has them on the other copy, usable there, and in the clear on neither disk', async () => {
    const login = mac.services.vault.save({ kind: 'login', name: 'Bank', username: 'sam', secrets: { password: 'SECRET-vault' } });
    const oauth = {
      at: { issuer: 'https://id.example' }, account: 'sam@example.com',
      client: { clientId: 'c1', clientSecret: 'SECRET-client', redirectUri: 'https://labib.example/back' },
      tokens: { accessToken: 'SECRET-access', refreshToken: 'SECRET-refresh', expiresAt: 5 },
    };
    save(mac, 'connectors', { id: 'con_1', fields: { name: 'Books', transport: 'http', url: 'https://books.example/mcp', args: [], bots: 'all', off: [], createdAt: 1, headers: [{ name: 'X-Key', value: 'SECRET-header' }], env: [{ name: 'E', value: 'SECRET-env' }], oauth } });
    save(mac, 'connectors', { id: 'con_here', fields: { name: 'Here', transport: 'http', url: 'http://localhost:3000/mcp', args: [], bots: 'all', off: [], createdAt: 1, headers: [], env: [] } });
    save(mac, 'passwordManagers', { id: '1password', fields: { token: 'SECRET-manager', account: 'sam' } });
    save(mac, 'agentKeys', { id: 'codex', fields: { OPENAI_API_KEY: 'KEY-codex' } });
    save(mac, 'endpoints', { id: 'end_1', fields: { name: 'Team models', baseUrl: 'https://models.example/v1', apiKey: 'KEY-endpoint', models: ['m'] } });
    save(mac, 'apps', { id: 'direct:notion', fields: { tokens: { accessToken: 'KEY-app' }, clientId: 'c' } });
    save(mac, 'chatChannels', { id: 'chat_1', fields: { platform: 'slack', botId: mac.services.bots.list()[0]!.id, enabled: false, allowedUsers: ['U1'], credentials: { botToken: 'SECRET-slack' }, createdAt: 1 } });

    await swap();

    expect(other.services.vault.reveal(login.id, 'password')).toEqual({ value: 'SECRET-vault' });
    expect(kept(other, 'connectors', 'con_1')!.fields).toMatchObject({ name: 'Books', headers: [{ name: 'X-Key', value: 'SECRET-header' }], env: [{ name: 'E', value: 'SECRET-env' }], oauth });
    expect(kept(other, 'connectors', 'con_here')).toBeUndefined(); // only this computer reaches it
    expect(kept(other, 'passwordManagers', '1password')!.fields).toEqual({ token: 'SECRET-manager', account: 'sam' });
    expect(other.services.providers.secretEnv('codex')).toMatchObject({ OPENAI_API_KEY: 'KEY-codex' });
    expect(kept(other, 'endpoints', 'end_1')!.fields).toMatchObject({ baseUrl: 'https://models.example/v1', apiKey: 'KEY-endpoint' });
    expect(kept(other, 'apps', 'direct:notion')!.fields).toMatchObject({ tokens: { accessToken: 'KEY-app' } });
    expect(kept(other, 'chatChannels', 'chat_1')!.fields).toMatchObject({ platform: 'slack', allowedUsers: ['U1'], credentials: { botToken: 'SECRET-slack' } });

    // a service that keeps its secrets sealed still does, on each computer with its own key; the logs hold none at all
    for (const name of ['mac', 'other']) expect(onDisk(name)).not.toContain('SECRET-');
    for (const name of ['mac', 'other']) for (const f of readdirSync(join(root, name, 'data', 'sync'))) {
      if (f.endsWith('.json') || f.endsWith('.jsonl') || f.endsWith('.log')) expect(readFileSync(join(root, name, 'data', 'sync', f), 'utf8')).not.toMatch(/SECRET-|KEY-/);
    }
  });

  it('settles after one swap: neither writes back what it was given', async () => {
    await swap();
    const again = await swap();
    expect([again.sent, again.received]).toEqual([0, 0]);
  });

  it('takes a change and a removal back the other way', async () => {
    const item = other.services.vault.list().items.find((i) => i.name === 'Bank')!;
    other.services.vault.save({ id: item.id, kind: 'login', name: 'Bank', username: 'sam', secrets: { password: 'SECRET-new' } });
    other.services.connectors.synced.write([], new Set(['con_1']));
    other.services.connectors.synced.onWrite?.();
    await swap();
    expect(mac.services.vault.reveal(item.id, 'password')).toEqual({ value: 'SECRET-new' });
    expect(kept(mac, 'connectors', 'con_1')).toBeUndefined();
    expect(kept(mac, 'connectors', 'con_here')).toBeDefined(); // its own stays
    mac.services.vault.delete(item.id);
    await swap();
    expect(other.services.vault.list().items).toEqual([]);
  });
});
