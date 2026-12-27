/**
 * Photos by API in a real AppuBot core (its gateway, its handlers, a fake agent runtime and a fake photo service), with
 * the host plugged in the way the app does it (`CoreDeps.photos`): who may call what, an agent making a photo by its own
 * token into its own chat, the tool offered only once a key is there, and the key seen nowhere outside the Vault.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import WebSocket from 'ws';
import { GatewayClient } from '@appubot/client';
import type { MethodName } from '@appubot/protocol';
import { createCore, type Core } from '../../../../apps/desktop/src/main/core/app';
import { checkRole, type CallCtx } from '../../../../apps/desktop/src/main/core/handlers';
import { FakeRuntime } from '../../../../apps/desktop/src/main/core/testing/fakeRuntime';
import { renderAgentInstructions } from '../../../../apps/desktop/src/main/core/services/bots';
import { RpcError, type Logger } from '../../../../apps/desktop/src/main/core/util';
import { createPhotosHost } from '../src/host';

/** an obvious fake: never a real key */
const KEY = 'sk-or-v1-0000fakephotokey0000';
const PNG = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(4000, 3)]);

let root: string;
let core: Core;
let runtime: FakeRuntime;
const clients: GatewayClient[] = [];
const said: string[] = [];
const keysSent: (string | undefined)[] = [];
const note = (m: string, x?: unknown) => { said.push(`${m} ${JSON.stringify(x ?? '')}`); };
const log = { debug: note, info: note, warn: note, error: note } as unknown as Logger;

const service = (async (url: string, init: RequestInit) => {
  if (url.endsWith('/images/models')) return Response.json({ data: [] });
  keysSent.push((init.headers as Record<string, string>).authorization);
  return url.endsWith('/key') ? Response.json({ error: { message: `bad key ${KEY}` } }, { status: 401 }) : Response.json({ data: [{ b64_json: PNG.toString('base64') }] });
}) as unknown as typeof fetch;

async function connect(token: string, id: string): Promise<GatewayClient> {
  const c = new GatewayClient({
    baseUrl: `http://127.0.0.1:${core.gateway.port}`, token, device: { id, name: id, platform: 'cli' },
    WebSocketImpl: WebSocket as unknown as typeof globalThis.WebSocket, callTimeoutMs: 10_000,
  });
  clients.push(c);
  await new Promise<void>((resolve, reject) => {
    const off = c.onState((s, err) => { if (s === 'connected') { off(); resolve(); } if (s === 'unauthorized') { off(); reject(new Error(String(err))); } });
    c.connect();
  });
  return c;
}
const errCode = (p: Promise<unknown>): Promise<string> => p.then(() => 'none', (e: { code?: string }) => e.code ?? 'error');

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'labib-photos-core-'));
  const dataDir = join(root, 'data');
  core = createCore({
    paths: { dataDir, botsRoot: join(root, 'bots'), filesDir: join(dataDir, 'files'), logsDir: join(root, 'logs'), bridgePath: '/nonexistent/bridge.mjs' },
    runtime: (hooks) => (runtime = new FakeRuntime(hooks)),
    openExternal: () => undefined, openTerminal: () => undefined, nativeNotify: () => undefined,
    version: '0.0.0-test', hostName: 'test-computer', log, validate: true, port: 0, quiet: true,
    computerBackends: () => [], helperTransport: () => null,
    photos: (ctx) => createPhotosHost({ ...ctx, deps: { ...ctx.deps, fetch: service } } as typeof ctx, { fail: (code, message) => new RpcError(code, message) }),
  });
  await core.start();
  await core.services.providers.refresh();
  runtime.reply = () => 'Noted.';
});
afterAll(async () => {
  for (const c of clients) c.close();
  await core.stop();
  rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

describe('who may call it', () => {
  const as = (role: CallCtx['role'], more: Partial<CallCtx> = {}): CallCtx => ({ role, deviceId: 'd', ...more });
  const all: MethodName[] = ['photos.get', 'photos.save', 'photos.delete', 'photos.use', 'photos.test', 'photos.models'];
  it('the owner and their phone, never a limited device or a bot; a key is typed on the computer only', () => {
    for (const m of all) {
      for (const role of ['owner', 'full'] as const) expect(() => checkRole(m, { service: 'muse' }, as(role))).not.toThrow();
      for (const role of ['limited', 'agent'] as const) expect(() => checkRole(m, { service: 'muse' }, as(role))).toThrow(/not allowed/);
    }
    expect(() => checkRole('photos.save', { service: 'muse', key: KEY }, as('owner'))).not.toThrow();
    expect(() => checkRole('photos.save', { service: 'muse', key: KEY }, as('full'))).toThrow(/not allowed/);
  });
  it('a team member changes nothing, and only a bot makes a photo by the tool', () => {
    for (const m of all.slice(1)) expect(() => checkRole(m, { service: 'muse' }, as('full', { member: 'mem_1' }))).toThrow(/not allowed/);
    expect(() => checkRole('photos.get', {}, as('full', { member: 'mem_1' }))).not.toThrow();
    expect(() => checkRole('agent.photos.make', {}, as('agent'))).not.toThrow();
    for (const role of ['owner', 'full', 'limited'] as const) expect(() => checkRole('agent.photos.make', {}, as(role))).toThrow(/not allowed/);
  });
});

it('a key brings the tool to Claude and not to Codex, a photo lands in the chat, and the key shows nowhere', async () => {
  const claude = core.services.bots.create({ name: 'Painter', providerId: 'claude' });
  const codex = core.services.bots.create({ name: 'Coder', providerId: 'codex' });
  const told = (id: string) => renderAgentInstructions(core.services.bots.require(id), core.services.bots.instructionsOptions(core.services.bots.require(id))).includes('generate_photo');
  const owner = await connect(core.ownerToken, 'owner');
  const events: string[] = [];
  owner.on('settings.updated', (p) => { events.push(JSON.stringify(p)); });
  const thread = core.services.threads.chatFor(claude.id);
  const bot = await connect(core.ctx.auth.issueAgentToken({ botId: claude.id, threadId: thread.id }), 'agent-1');

  expect(told(claude.id)).toBe(false);
  expect(await errCode(bot.call('agent.photos.make', { prompt: 'a cat' }))).toBe('unavailable');

  const saved = await owner.call('photos.save', { service: 'openrouter', key: KEY });
  expect(saved).toMatchObject({ use: 'openrouter', openrouter: { hasKey: true } });
  expect(told(claude.id)).toBe(true);
  expect(told(codex.id)).toBe(false);

  // the session's bridge is told of the tool
  core.services.chat.send({ threadId: thread.id, text: 'hello', attachments: [], images: [] });
  const end = Date.now() + 10_000;
  while (!runtime.created.length && Date.now() < end) await new Promise((r) => setTimeout(r, 20));
  expect(JSON.stringify(runtime.created.at(-1))).toContain('APPUBOT_PHOTOS');

  const made = await bot.call('agent.photos.make', { prompt: 'a cat', name: 'cat', caption: 'Your cat' });
  expect(made).toMatchObject({ model: 'google/gemini-3.1-flash-image', left: 29 });
  expect(readFileSync(made.paths[0]!).equals(PNG)).toBe(true);
  const files = core.services.threads.messages(thread.id).flatMap((m) => m.parts.flatMap((p) => (p.type === 'file' ? [p.file] : [])));
  expect(files).toMatchObject([{ name: 'cat.png', caption: 'Your cat', mimeType: 'image/png' }]);
  expect(keysSent).toEqual([`Bearer ${KEY}`]);

  // a picture outside its own folders is refused, and nothing is asked of the service
  expect(await errCode(bot.call('agent.photos.make', { prompt: 'copy it', pictures: [join(root, 'data', 'settings.json')] }))).not.toBe('none');
  expect(keysSent).toHaveLength(1);

  // photos change through photos.* alone
  await owner.call('settings.update', { photos: { perDay: 500 } } as never);
  expect((await owner.call('photos.get', {})).perDay).toBe(30);

  const test = await owner.call('photos.test', { service: 'openrouter' });
  expect(test).toMatchObject({ ok: false, why: 'auth' });
  const onDisk = readdirSync(join(root, 'data'), { withFileTypes: true }).filter((f) => f.isFile() && /settings|photos/.test(f.name)).map((f) => readFileSync(join(root, 'data', f.name), 'utf8'));
  expect(JSON.stringify([saved, test, events, said, onDisk, await owner.call('photos.get', {}), runtime.created])).not.toContain('fakephotokey');

  expect((await owner.call('photos.delete', { service: 'openrouter' })).use).toBeUndefined();
  expect(told(claude.id)).toBe(false);
  expect(await errCode(bot.call('agent.photos.make', { prompt: 'a cat' }))).toBe('unavailable');
});
