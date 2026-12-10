/**
 * Workspaces in a real AppuBot core (its services, its gateway, a fake agent runtime), switched in-process the way the
 * desktop app does it (`WorkspaceSwitcher` with `createCore`): the methods and their roles, refusing a switch while a
 * bot works and forcing it, deleting and archiving, and a round trip that leaves Personal's bots as they were.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import WebSocket from 'ws';
import { GatewayClient } from '@appubot/client';
import type { Workspace } from '@appubot/protocol';
import { createCore } from '../../../../apps/desktop/src/main/core/app';
import type { CoreDeps, CorePaths } from '../../../../apps/desktop/src/main/core/context';
import { checkRole } from '../../../../apps/desktop/src/main/core/handlers';
import { FakeRuntime } from '../../../../apps/desktop/src/main/core/testing/fakeRuntime';
import { silentLogger } from '../../../../apps/desktop/src/main/core/util';
import { pathsFor, Registry, registryFile } from '../src';
import { WorkspaceSwitcher, type SwitchInfo } from '../src/switcher';

let root: string;
let personal: CorePaths;
let registry: Registry;
let sw: WorkspaceSwitcher;
let runtime: FakeRuntime;
const clients: GatewayClient[] = [];
const switches: SwitchInfo[] = [];
let phoneTok = '';

const until = async (ok: () => boolean, ms = 8000) => { const t0 = Date.now(); while (!ok()) { if (Date.now() - t0 > ms) throw new Error('timed out'); await new Promise((r) => setTimeout(r, 15)); } };
const base = () => `http://127.0.0.1:${sw.core.gateway.port}`;

async function client(token = sw.core.ownerToken, id = 'owner-window'): Promise<GatewayClient> {
  const c = new GatewayClient({
    baseUrl: base(), token, device: { id, name: id, platform: 'cli' },
    WebSocketImpl: WebSocket as unknown as typeof globalThis.WebSocket, callTimeoutMs: 10_000,
  });
  clients.push(c);
  await new Promise<void>((resolve, reject) => {
    const off = c.onState((s, err) => { if (s === 'connected') { off(); resolve(); } if (s === 'unauthorized') { off(); reject(new Error(String(err))); } });
    c.connect();
  });
  return c;
}

/** the next switch, finished */
const nextSwitch = () => new Promise<SwitchInfo>((resolve) => { const off = sw.onSwitched((i) => { off(); switches.push(i); resolve(i); }); });

async function pair(owner: GatewayClient, deviceId: string): Promise<string> {
  const info = await owner.call('pairing.start', {});
  const res = await fetch(`${base()}/api/pair`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: info.code, device: { id: deviceId, name: deviceId, platform: 'ios' } }) });
  return ((await res.json()) as { token: string }).token;
}

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'labib-ws-core-'));
  personal = { dataDir: join(root, 'data'), botsRoot: join(root, 'home', 'Labib'), filesDir: join(root, 'data', 'files'), logsDir: join(root, 'logs'), bridgePath: '/nonexistent/bridge.mjs' };
  registry = new Registry(registryFile(personal));
  const deps: CoreDeps = {
    paths: pathsFor(personal, { id: 'personal' }),
    runtime: (hooks) => (runtime = new FakeRuntime(hooks)),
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

describe('roles', () => {
  const methods = ['workspaces.list', 'workspaces.create', 'workspaces.update', 'workspaces.delete', 'workspaces.restore', 'workspaces.switch', 'workspaces.members', 'workspaces.suspendMember'] as const;
  it('the owner and a full phone may; a limited device, a bot and a team member may not', () => {
    for (const m of methods) {
      expect(() => checkRole(m, {}, { role: 'owner', deviceId: 'desktop' })).not.toThrow();
      expect(() => checkRole(m, {}, { role: 'full', deviceId: 'phone' })).not.toThrow();
      expect(() => checkRole(m, {}, { role: 'limited', deviceId: 'ipad' })).toThrow(/not allowed/);
      expect(() => checkRole(m, {}, { role: 'agent', deviceId: 'agent', agent: { botId: 'b', threadId: 't', sessionToken: 'x' } as never })).toThrow(/not allowed/);
      expect(() => checkRole(m, {}, { role: 'full', deviceId: 'phone', member: 'm1' })).toThrow(/not allowed/);
    }
  });

  it('through the gateway: a paired phone lists them, a limited device is refused', async () => {
    const owner = await client();
    phoneTok = await pair(owner, 'phone-1');
    const phone = await client(phoneTok, 'phone-1');
    expect(phone.role).toBe('full');
    expect((await phone.call('workspaces.list', {})).items.map((i: Workspace) => i.id)).toEqual(['personal']);
    const limitedToken = await pair(owner, 'ipad-1');
    sw.core.ctx.store.devices.update((f) => ({ ...f, devices: f.devices.map((d) => (d.id.includes('ipad-1') || d.name === 'ipad-1' ? { ...d, role: 'limited' as const } : d)) }));
    const ipad = await client(limitedToken, 'ipad-1');
    expect(ipad.role).toBe('limited');
    await expect(ipad.call('workspaces.list', {})).rejects.toMatchObject({ code: 'forbidden' });
  });
});

describe('a switch round trip', () => {
  let personalBots: string;
  let adaWorkspace: string;
  let clients0: Workspace;

  it('Personal: a bot of its own in ~/Labib', async () => {
    const owner = await client();
    const ada = await owner.call('bots.create', { name: 'Ada', providerId: 'claude-code' });
    adaWorkspace = ada.workspace;
    expect(adaWorkspace.startsWith(personal.botsRoot)).toBe(true);
    sw.core.ctx.store.flush();
    personalBots = readFileSync(join(personal.dataDir, 'bots.json'), 'utf8');
  });

  it('makes a workspace with a mark of its own and moves the computer to it', async () => {
    const owner = await client();
    await expect(owner.call('workspaces.create', { name: 'Clients', mark: { colour: 0, pattern: 0 } })).rejects.toMatchObject({ code: 'mark_taken' });
    const done = nextSwitch();
    clients0 = await owner.call('workspaces.create', { name: 'Clients', mark: { colour: 2, pattern: 5 } });
    expect(clients0).toMatchObject({ name: 'Clients', kind: 'local', state: 'active', muted: false });
    const info = await done;
    expect(info.to).toBe(clients0.id);
    expect(info.totalMs).toBeLessThan(5000);
    expect(registry.current).toBe(clients0.id);
    const again = await client();
    const list = (await again.call('workspaces.list', {})).items as Workspace[];
    expect(list.find((i) => i.current)?.id).toBe(clients0.id);
    // a fresh workspace with only its default bots is not "used"
    expect(list.find((i) => i.id === clients0.id)?.usedAt).toBeUndefined();
    expect(sw.core.ctx.paths.dataDir).toBe(join(personal.dataDir, 'workspaces', clients0.id));
    expect(sw.core.ctx.paths.systemDir).toBe(personal.dataDir);
  });

  it('the new workspace has its own bots, in its own folder; a phone paired in Personal still gets in', async () => {
    const owner = await client();
    expect((await owner.call('bots.list', {})).map((b: { name: string }) => b.name)).not.toContain('Ada');
    const bea = await owner.call('bots.create', { name: 'Bea', providerId: 'claude-code' });
    expect(bea.workspace.startsWith(join(root, 'home', 'Labib Workspaces', 'Clients'))).toBe(true);
    expect(existsSync(bea.workspace)).toBe(true);
    // the phone's token lives in the computer's own folder (`systemDir`), shared by every workspace
    const phone = await client(phoneTok, 'phone-1');
    expect(phone.role).toBe('full');
    expect((await phone.call('workspaces.list', {})).items.find((i: Workspace) => i.current)?.name).toBe('Clients');
  });

  it('a chat marks it used', async () => {
    const owner = await client();
    const bea = (await owner.call('bots.list', {})).find((b: { name: string }) => b.name === 'Bea')!;
    runtime.reply = () => 'Hello.';
    const thread = sw.core.services.chat.startThread(bea.id);
    sw.core.services.chat.send({ threadId: thread.id, text: 'hello' });
    await until(() => registry.get(clients0.id)?.usedAt !== undefined);
    await until(() => sw.core.services.threads.get(thread.id)?.status === 'idle');
  });

  it('switching back: Personal\'s bots are as they were, and Bea stays in her own folder', async () => {
    const owner = await client();
    const done = nextSwitch();
    expect(await owner.call('workspaces.switch', { id: 'personal' })).toEqual({ ok: true });
    await done;
    const back = await client();
    const names = (await back.call('bots.list', {})).map((b: { name: string }) => b.name);
    expect(names).toContain('Ada');
    expect(names).not.toContain('Bea');
    sw.core.ctx.store.flush();
    expect(readFileSync(join(personal.dataDir, 'bots.json'), 'utf8')).toBe(personalBots);
    expect(existsSync(adaWorkspace)).toBe(true);
    expect(readdirSync(personal.botsRoot).some((d) => d.toLowerCase().includes('bea'))).toBe(false);
    expect(readdirSync(join(root, 'home', 'Labib Workspaces', 'Clients')).some((d) => d.toLowerCase().includes('bea'))).toBe(true);
  });
});

describe('a busy bot', () => {
  it('refuses the switch and names the bot; force stops its turn and switches', async () => {
    const owner = await client();
    const ada = (await owner.call('bots.list', {})).find((b: { name: string }) => b.name === 'Ada')!;
    const thread = sw.core.services.chat.startThread(ada.id);
    sw.core.services.chat.send({ threadId: thread.id, text: 'a slow one' });
    await until(() => sw.core.services.threads.get(thread.id)?.status === 'running');
    const target = registry.items().find((i) => i.name === 'Clients')!;
    await expect(owner.call('workspaces.switch', { id: target.id })).rejects.toMatchObject({ code: 'busy', message: expect.stringContaining('Ada') });
    expect(registry.current).toBe('personal');
    const old = sw.current();
    const done = nextSwitch();
    expect(await owner.call('workspaces.switch', { id: target.id, force: true })).toEqual({ ok: true });
    await done;
    expect(old.services.threads.get(thread.id)?.status).toBe('idle');
    expect(registry.current).toBe(target.id);
  });
});

describe('deleting', () => {
  it('Personal is refused', async () => {
    const owner = await client();
    await expect(owner.call('workspaces.delete', { id: 'personal' })).rejects.toMatchObject({ code: 'forbidden' });
  });

  it('a workspace never used goes at once, folders and all', async () => {
    const owner = await client();
    const fresh = await owner.call('workspaces.create', { name: 'Spare', mark: { colour: 7, pattern: 7 }, switchTo: false });
    const p = pathsFor(personal, registry.require(fresh.id));
    expect(existsSync(p.dataDir)).toBe(true);
    expect(await owner.call('workspaces.delete', { id: fresh.id })).toEqual({ outcome: 'deleted' });
    expect(registry.get(fresh.id)).toBeUndefined();
    expect(existsSync(p.dataDir)).toBe(false);
  });

  it('the current workspace, used: archived, and the computer moves to Personal; restore brings it back', async () => {
    const owner = await client();
    const cur = registry.require(registry.current);
    expect(cur.usedAt).toBeDefined();
    const done = nextSwitch();
    expect(await owner.call('workspaces.delete', { id: cur.id })).toEqual({ outcome: 'archived' });
    await done;
    expect(registry.current).toBe('personal');
    expect(registry.require(cur.id).state).toBe('archived');
    expect(existsSync(pathsFor(personal, cur).dataDir)).toBe(true);
    const again = await client();
    await expect(again.call('workspaces.switch', { id: cur.id })).rejects.toMatchObject({ code: 'archived' });
    const restored = await again.call('workspaces.restore', { id: cur.id });
    expect(restored).toMatchObject({ state: 'active', current: false });
    expect(restored.archivedAt).toBeUndefined();
  });

  it('an archive six months old is purged when a core starts', async () => {
    const cur = registry.items().find((i) => i.name === 'Clients')!;
    const longAgo = Date.now() - 200 * 24 * 60 * 60_000;
    registry.patch(cur.id, { state: 'archived', archivedAt: longAgo, usedAt: longAgo - 1000 });
    const p = pathsFor(personal, cur);
    const done = nextSwitch();
    await sw.switchNow('personal').catch(() => undefined); // already on Personal: a restart is what matters
    void done;
    await until(() => registry.get(cur.id) === undefined);
    expect(existsSync(p.dataDir)).toBe(false);
    expect(existsSync(p.botsRoot)).toBe(false);
    // Personal untouched
    expect(readFileSync(join(personal.dataDir, 'bots.json'), 'utf8')).toContain('Ada');
  });
});

describe('muting', () => {
  it('is per workspace, and the running one\'s flag reaches the notifications', async () => {
    const owner = await client();
    const pushed: string[] = [];
    const s = sw.core.services;
    const push = s.push.notice.bind(s.push);
    s.push.notice = (n) => { pushed.push(n.text); return push(n); };
    await owner.call('workspaces.update', { id: 'personal', muted: true });
    expect(s.workspaces?.muted()).toBe(true);
    s.notifications.notify({ title: 'Ada', body: 'done', push: { kind: 'reply', botId: 'b', botName: 'Ada', text: 'muted one' } });
    await owner.call('workspaces.update', { id: 'personal', muted: false });
    s.notifications.notify({ title: 'Ada', body: 'done', push: { kind: 'reply', botId: 'b', botName: 'Ada', text: 'heard one' } });
    expect(pushed).toEqual(['heard one']);
  });
});

describe('a phone across a switch (2D)', () => {
  it('is told the busy bots by name, and after Switch anyway comes back on a new run that lists the new workspace', async () => {
    const owner = await client();
    const phone = await client(phoneTok, 'phone-1');
    const made = await phone.call('workspaces.create', { name: 'Phone side', mark: { colour: 9, pattern: 9 }, switchTo: false });
    const ada = (await owner.call('bots.list', {})).find((b: { name: string }) => b.name === 'Ada')!;
    const thread = sw.core.services.chat.startThread(ada.id);
    sw.core.services.chat.send({ threadId: thread.id, text: 'a slow one' });
    await until(() => sw.core.services.threads.get(thread.id)?.status === 'running');
    // what the phone's switcher reads (labib/mobile src/core/workspaces.ts `busyNames`): `data.names`
    await expect(phone.call('workspaces.switch', { id: made.id })).rejects.toMatchObject({ code: 'busy', data: { names: ['Ada'] } });

    const before = phone.bootId;
    expect(before).toBeTruthy();
    const hellos: { bootId: string | null; resumed: boolean }[] = [];
    phone.onAny((event) => { if ((event as string) === 'hello') hellos.push({ bootId: phone.bootId, resumed: phone.resumed }); });
    const done = nextSwitch();
    expect(await phone.call('workspaces.switch', { id: made.id, force: true })).toEqual({ ok: true });
    await done;
    // the phone's own socket comes back by itself, on the new core's run, and the stream starts over
    await until(() => hellos.some((h) => h.bootId !== before), 15_000);
    expect(hellos.find((h) => h.bootId !== before)).toMatchObject({ resumed: false });
    const { items } = await phone.call('workspaces.list', {});
    expect(items.find((w) => w.current)?.id).toBe(made.id);

    const back = nextSwitch();
    await phone.call('workspaces.switch', { id: 'personal', force: true });
    await back;
  });
});

it('reports the switch times', () => {
  // the numbers the report quotes (a fake agent runtime: the real app's stop adds the agents' own shutdown)
  console.log('workspace switches (ms):', switches.map((s) => `${s.from}→${s.to} total ${s.totalMs} (stop ${s.stopMs}, hand-over ${s.carryMs}, start ${s.startMs})`).join('; '));
  expect(switches.length).toBeGreaterThan(2);
});
