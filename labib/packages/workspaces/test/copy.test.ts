/**
 * Copy to… another workspace (6B), in a real AppuBot core switched in-process as the desktop app does it, on temporary
 * folders: a bot copied from Personal into a second workspace waits in that workspace's `pending-imports/`, and arrives
 * when it opens with its face, its working folder (the same computer), its memory and "(copy)" when its name is taken
 * there; "remove after copying" removes it here only once the bundle is written; a bundle that won't unpack is put
 * aside and doesn't stop the others; and only the owner and a full phone may copy.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import WebSocket from 'ws';
import { GatewayClient } from '@appubot/client';
import type { Bot, Workspace } from '@appubot/protocol';
import { createCore } from '../../../../apps/desktop/src/main/core/app';
import type { CoreDeps, CorePaths } from '../../../../apps/desktop/src/main/core/context';
import { checkRole } from '../../../../apps/desktop/src/main/core/handlers';
import { FakeRuntime } from '../../../../apps/desktop/src/main/core/testing/fakeRuntime';
import { silentLogger } from '../../../../apps/desktop/src/main/core/util';
import { pathsFor, Registry, registryFile } from '../src';
import { FAILED_DIR, PENDING_DIR, listPending, writePending } from '../src/copy';
import { WorkspaceSwitcher, type SwitchInfo } from '../src/switcher';

let root: string;
let personal: CorePaths;
let registry: Registry;
let sw: WorkspaceSwitcher;
const clients: GatewayClient[] = [];

const FACE = { character: null, shape: 'cloud', colour: 7, expression: 'happy', eye_size: 1.2 };
const until = async (ok: () => boolean, ms = 8000) => { const t0 = Date.now(); while (!ok()) { if (Date.now() - t0 > ms) throw new Error('timed out'); await new Promise((r) => setTimeout(r, 15)); } };

async function client(): Promise<GatewayClient> {
  const c = new GatewayClient({
    baseUrl: `http://127.0.0.1:${sw.core.gateway.port}`, token: sw.core.ownerToken, device: { id: 'owner-window', name: 'owner-window', platform: 'cli' },
    WebSocketImpl: WebSocket as unknown as typeof globalThis.WebSocket, callTimeoutMs: 15_000,
  });
  clients.push(c);
  await new Promise<void>((resolve, reject) => {
    const off = c.onState((s, err) => { if (s === 'connected') { off(); resolve(); } if (s === 'unauthorized') { off(); reject(new Error(String(err))); } });
    c.connect();
  });
  return c;
}

async function switchTo(id: string): Promise<SwitchInfo> {
  const done = new Promise<SwitchInfo>((resolve) => { const off = sw.onSwitched((i) => { off(); resolve(i); }); });
  await (await client()).call('workspaces.switch', { id });
  return done;
}

const studioData = (w: Workspace) => pathsFor(personal, registry.require(w.id)).dataDir;

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'labib-ws-copy-'));
  personal = { dataDir: join(root, 'data'), botsRoot: join(root, 'home', 'Labib'), filesDir: join(root, 'data', 'files'), logsDir: join(root, 'logs'), bridgePath: '/nonexistent/bridge.mjs' };
  registry = new Registry(registryFile(personal));
  const deps: CoreDeps = {
    paths: pathsFor(personal, { id: 'personal' }),
    runtime: (hooks) => new FakeRuntime(hooks),
    openExternal: () => undefined, openTerminal: () => undefined, nativeNotify: () => undefined,
    version: '0.0.0-test', hostName: 'test-computer', log: silentLogger, validate: true, port: 0, quiet: true,
    computerBackends: () => [], helperTransport: () => null,
  };
  sw = new WorkspaceSwitcher({ personal, registry, make: createCore, deps, delayMs: 20, host: { planView: async () => null } });
  await sw.core.start();
});
afterAll(async () => {
  for (const c of clients) c.close();
  await sw.stop();
  rmSync(root, { recursive: true, force: true });
});

describe('who may copy a bot into another workspace', () => {
  it('the owner and a full phone may; a limited device, a bot and a team member may not', () => {
    const m = 'bots.copyToWorkspace' as const;
    expect(() => checkRole(m, {}, { role: 'owner', deviceId: 'desktop' })).not.toThrow();
    expect(() => checkRole(m, {}, { role: 'full', deviceId: 'phone' })).not.toThrow();
    expect(() => checkRole(m, {}, { role: 'limited', deviceId: 'phone' })).toThrow(/not allowed/);
    expect(() => checkRole(m, {}, { role: 'agent', deviceId: 'bot', botId: 'b1' } as never)).toThrow(/not allowed/);
    expect(() => checkRole(m, {}, { role: 'full', deviceId: 'phone', member: 'm1' } as never)).toThrow(/not allowed/);
  });
});

describe('a copy into a second workspace, round trip', () => {
  let studio: Workspace;
  let ada: Bot;
  let bob: Bot;
  const work = () => join(root, 'work', 'ledgers');

  it('Personal has Ada (a face, a folder of her own choosing, a memory) and Bob; Studio already has an Ada', async () => {
    mkdirSync(work(), { recursive: true });
    const owner = await client();
    ada = await owner.call('bots.create', { name: 'Ada', providerId: 'claude-code', avatarStyle: FACE, folder: work() } as never);
    await owner.call('bots.memory.set', { id: ada.id, memory: '# Ada\n- likes tidy ledgers\n' });
    writeFileSync(join(ada.workspace, 'inbox', 'note.txt'), 'from Personal');
    bob = await owner.call('bots.create', { name: 'Bob', providerId: 'claude-code' });
    expect(existsSync(bob.workspace)).toBe(true);

    // Studio, with an Ada of its own, then back to Personal
    const made = new Promise<SwitchInfo>((resolve) => { const off = sw.onSwitched((i) => { off(); resolve(i); }); });
    studio = await owner.call('workspaces.create', { name: 'Studio', mark: { colour: 4, pattern: 7 } });
    await made;
    const there = await client();
    await there.call('bots.create', { name: 'Ada', providerId: 'claude-code' });
    await switchTo('personal');
    expect(registry.current).toBe('personal');
  });

  it('refuses the workspace it is in, one that isn’t there, and a bot that isn’t there', async () => {
    const owner = await client();
    await expect(owner.call('bots.copyToWorkspace', { botId: ada.id, workspaceId: 'personal' })).rejects.toMatchObject({ code: 'invalid' });
    await expect(owner.call('bots.copyToWorkspace', { botId: ada.id, workspaceId: 'wnothere123' })).rejects.toMatchObject({ code: 'not_found' });
    await expect(owner.call('bots.copyToWorkspace', { botId: 'bot_nope', workspaceId: studio.id })).rejects.toMatchObject({ code: 'not_found' });
    expect(listPending(studioData(studio))).toEqual([]);
  });

  it('a copy waits in Studio’s pending-imports, and Ada is still here', async () => {
    const owner = await client();
    const r = await owner.call('bots.copyToWorkspace', { botId: ada.id, workspaceId: studio.id, include: { memory: true, skills: true, files: true, routines: false, chats: false }, nameIfTaken: 'Ada (copy)' });
    expect(r).toMatchObject({ removed: false, workspace: { id: studio.id, name: 'Studio', current: false } });
    const waiting = listPending(studioData(studio));
    expect(waiting).toHaveLength(1);
    // whole: no part-written file beside it, and its words are there
    const dir = join(studioData(studio), PENDING_DIR);
    expect(readdirSync(dir).some((n) => n.endsWith('.part'))).toBe(false);
    expect(JSON.parse(readFileSync(join(dir, waiting[0]!.replace('.appubot-bot.zip', '.json')), 'utf8'))).toMatchObject({ name: 'Ada', from: 'personal', nameIfTaken: 'Ada (copy)', routines: false });
    // the bundle made here was only the way over
    expect(sw.core.ctx.store.files.get().some((f) => f.name.endsWith('.appubot-bot.zip'))).toBe(false);
    expect((await owner.call('bots.list', {})).some((b: Bot) => b.id === ada.id)).toBe(true);
    // a bot arriving is activity: Studio counts as used
    expect(registry.get(studio.id)?.usedAt).toBeDefined();
  });

  it('remove after copying: Bob is removed here only once his bundle is written', async () => {
    const owner = await client();
    const r = await owner.call('bots.copyToWorkspace', { botId: bob.id, workspaceId: studio.id, removeAfter: true, nameIfTaken: 'Bob (copy)' });
    expect(r.removed).toBe(true);
    expect(listPending(studioData(studio))).toHaveLength(2);
    expect((await owner.call('bots.list', {})).some((b: Bot) => b.id === bob.id)).toBe(false);
    expect(existsSync(bob.workspace)).toBe(false);
    // a move's routines arrive as they were: no `routines: false` in its words
    const dir = join(studioData(studio), PENDING_DIR);
    const words = listPending(studioData(studio)).map((n) => JSON.parse(readFileSync(join(dir, n.replace('.appubot-bot.zip', '.json')), 'utf8')) as { name: string; routines?: boolean });
    expect(words.find((w) => w.name === 'Bob')?.routines).toBeUndefined();
  });

  it('a bundle that won’t unpack is put aside, and doesn’t stop the others', () => {
    const junk = join(root, 'junk.zip');
    writeFileSync(junk, 'not a zip');
    writePending(studioData(studio), junk, { v: 1, name: 'Junk', from: 'personal', at: Date.now() + 1 });
    expect(listPending(studioData(studio))).toHaveLength(3);
  });

  it('opening Studio unpacks them: the name, the face, the folder and the memory', async () => {
    await switchTo(studio.id);
    const owner = await client();
    await until(() => sw.core.ctx.s.bots.list().some((b) => b.name === 'Bob'));
    const bots = (await owner.call('bots.list', {})) as Bot[];
    const names = bots.map((b) => b.name);
    expect(names.filter((n) => n === 'Ada')).toHaveLength(1);
    expect(names).toContain('Ada (copy)');
    expect(names).toContain('Bob');
    const copy = bots.find((b) => b.name === 'Ada (copy)')!;
    // her face, as Personal keeps it
    // (an old look became a woman's face with her name)
    expect(ada.avatarStyle).toMatchObject({ character: expect.stringMatching(/^woman-\d+$/), shape: null });
    expect(copy.avatarStyle).toEqual(ada.avatarStyle);
    // the same computer: the folder she works in is kept
    expect(copy.folder).toBe(work());
    // her own folder is Studio's now, with her memory and files in it
    expect(copy.workspace.startsWith(join(root, 'home', 'Labib Workspaces', 'Studio'))).toBe(true);
    expect((await owner.call('bots.memory.get', { id: copy.id })).memory).toContain('likes tidy ledgers');
    expect(readFileSync(join(copy.workspace, 'inbox', 'note.txt'), 'utf8')).toBe('from Personal');
    // nothing left waiting; the junk kept aside
    const dir = join(studioData(studio), PENDING_DIR);
    expect(listPending(studioData(studio))).toEqual([]);
    expect(readdirSync(join(dir, FAILED_DIR)).some((n) => n.endsWith('.appubot-bot.zip'))).toBe(true);
    // and Personal's Ada is still in Personal
    await switchTo('personal');
    const back = await client();
    expect(((await back.call('bots.list', {})) as Bot[]).some((b) => b.id === ada.id)).toBe(true);
  });
});
