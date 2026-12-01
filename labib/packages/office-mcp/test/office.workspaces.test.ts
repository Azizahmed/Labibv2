/**
 * The Office manager belongs to the person (contract 2E), in real cores switched in-process the way the desktop app does
 * it (`WorkspaceSwitcher` with `createCore`, @labib/workspaces), with the host plugged in as the wiring does
 * (`workspaces: officeWorkspacesOf(switcher)`): the same manager id, folder and memory in two workspaces; a read-only
 * look into the workspace that isn't open; acting there refused with a card that offers the switch; the audit's workspace.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { appendFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import WebSocket from 'ws';
import { GatewayClient } from '@appubot/client';
import { newId, type Bot, type EventPayload } from '@appubot/protocol';
import { createCore, type Core } from '../../../../apps/desktop/src/main/core/app';
import type { CoreDeps, CorePaths } from '../../../../apps/desktop/src/main/core/context';
import { FakeRuntime } from '../../../../apps/desktop/src/main/core/testing/fakeRuntime';
import { silentLogger } from '../../../../apps/desktop/src/main/core/util';
import { pathsFor, Registry, registryFile } from '../../workspaces/src';
import { officeWorkspacesOf } from '../../workspaces/src/office';
import { WorkspaceSwitcher, type SwitchInfo } from '../../workspaces/src/switcher';
import { AUDIT_FILE, createOfficeHost, MANAGER_FILE, SET_ASIDE_SUFFIX, type AuditLine, type OfficeWorkspaces } from '../src';
import { refuseElsewhere } from '../src/elsewhere';

let root: string;
let personal: CorePaths;
let registry: Registry;
let sw: WorkspaceSwitcher;
let managerId: string;
let folder: string;
let ada: Bot;
let adaThread: string;
let clientsId: string;

const core = (): Core => sw.current();
const office = () => core().services.office!;
const managerCtx = () => ({ botId: managerId, threadId: core().services.threads.chatFor(managerId).id });
const call = (tool: string, args: Record<string, unknown> = {}) => office().call(managerCtx(), tool, args);
const nextSwitch = () => new Promise<SwitchInfo>((resolve) => { const off = sw.onSwitched((i) => { off(); resolve(i); }); });
const nextCard = () => new Promise<EventPayload<'question.asked'>>((resolve) => {
  const off = core().ctx.bus.on((e) => { if (e.event === 'question.asked') { off(); resolve(e.payload as EventPayload<'question.asked'>); } });
});
const audit = (): AuditLine[] => {
  const f = join(personal.dataDir, AUDIT_FILE);
  return existsSync(f) ? readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as AuditLine) : [];
};
const managersIn = (dataDir: string): Bot[] => (JSON.parse(readFileSync(join(dataDir, 'bots.json'), 'utf8')) as Bot[]).filter((b) => b.id === managerId);
const dataOf = (id: string) => pathsFor(personal, registry.require(id)).dataDir;

/** the window: a gateway client with the running core's owner token */
async function asOwner(): Promise<GatewayClient> {
  const c = new GatewayClient({
    baseUrl: `http://127.0.0.1:${core().gateway.port}`, token: core().ownerToken, device: { id: 'owner-window', name: 'owner-window', platform: 'cli' },
    WebSocketImpl: WebSocket as unknown as typeof globalThis.WebSocket, callTimeoutMs: 10_000,
  });
  await new Promise<void>((resolve, reject) => {
    const off = c.onState((s, err) => { if (s === 'connected') { off(); resolve(); } if (s === 'unauthorized') { off(); reject(new Error(String(err))); } });
    c.connect();
  });
  return c;
}

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'labib-office-ws-'));
  personal = { dataDir: join(root, 'data'), botsRoot: join(root, 'home', 'Labib'), filesDir: join(root, 'data', 'files'), logsDir: join(root, 'logs'), bridgePath: '/nonexistent/bridge.mjs' };
  registry = new Registry(registryFile(personal));
  const deps: CoreDeps = {
    paths: pathsFor(personal, { id: 'personal' }),
    runtime: (hooks) => new FakeRuntime(hooks),
    openExternal: () => undefined, openTerminal: () => undefined, nativeNotify: () => undefined,
    version: '0.0.0-test', hostName: 'test-computer', log: silentLogger, validate: true, port: 0, quiet: true,
    computerBackends: () => [], helperTransport: () => null,
    // as `@labib/wiring/main` does it, with a quick poll for the switch a card agrees to
    office: (ctx) => createOfficeHost(ctx, { waitMs: 2000, workspaces: () => officeWorkspacesOf(sw, { pollMs: 20 }) }),
  };
  sw = new WorkspaceSwitcher({ personal, registry, make: createCore, deps, delayMs: 20, host: { planView: async () => null } });
  await sw.core.start();
  managerId = core().services.system.info().officeManagerId!;
  folder = core().services.bots.require(managerId).workspace;
});
afterAll(async () => {
  await sw.stop();
  rmSync(root, { recursive: true, force: true });
});

describe('one manager across workspaces', () => {
  it('Personal: the manager is made once, its state in the computer’s own folder, its folder in Personal’s bots folder', () => {
    expect(managerId).toBeTruthy();
    expect(folder).toBe(join(personal.botsRoot, 'office-manager'));
    expect(JSON.parse(readFileSync(join(personal.dataDir, MANAGER_FILE), 'utf8'))).toEqual({ botId: managerId, pinnedOnce: true, folder });
    // the person tells it something it keeps
    appendFileSync(join(folder, 'MEMORY.md'), '\n- The person runs a bakery called Qamar.\n');
    // and a bot of Personal's has a conversation
    ada = core().services.bots.create({ name: 'Ada', providerId: core().services.settings.get().defaultProviderId, computerUse: false });
    adaThread = core().services.threads.chatFor(ada.id).id;
    const now = Date.now();
    core().services.threads.addMessage({ id: newId('m'), threadId: adaThread, role: 'user', parts: [{ type: 'text', text: 'Draft the price list for the Eid boxes.' }], status: 'complete', via: 'desktop', createdAt: now, updatedAt: now });
  });

  it('a second workspace has the same manager: one id, one folder, one memory, and no second identity', async () => {
    const done = nextSwitch();
    const made = await core().services.workspaces!.create({ name: 'Clients', mark: { colour: 2, pattern: 5 }, switchTo: true });
    clientsId = made.id;
    await done;
    expect(registry.current).toBe(clientsId);
    const clients = pathsFor(personal, registry.require(clientsId));
    expect(core().ctx.paths.dataDir).toBe(clients.dataDir);

    const here = core().services.bots.require(managerId);
    expect(office().isManager(managerId)).toBe(true);
    expect(core().services.system.info().officeManagerId).toBe(managerId);
    expect(here.workspace).toBe(folder);
    expect(here.workspace.startsWith(clients.botsRoot)).toBe(false);
    expect(readFileSync(join(here.workspace, 'MEMORY.md'), 'utf8')).toContain('bakery called Qamar');
    expect(here.pinned).toBe(true);
    // one manager among this workspace's bots, beside its own default bot; Ada is Personal's only
    expect(core().services.bots.list().filter((b) => b.name === 'Office manager')).toHaveLength(1);
    expect(core().services.bots.list().some((b) => b.id === ada.id)).toBe(false);
    // the state stayed in the computer's own folder: this workspace has no manager file or audit of its own
    expect(existsSync(join(clients.dataDir, MANAGER_FILE))).toBe(false);
    expect(JSON.parse(readFileSync(join(personal.dataDir, MANAGER_FILE), 'utf8'))).toEqual({ botId: managerId, pinnedOnce: true, folder });
  });

  it('is built in here too: the window cannot delete it, and its folder and memory stay', async () => {
    const owner = await asOwner();
    try {
      await expect(owner.call('bots.delete', { id: managerId, deleteWorkspace: true })).rejects.toMatchObject({ code: 'forbidden' });
    } finally { owner.close(); }
    expect(core().services.bots.get(managerId)?.workspace).toBe(folder);
    expect(readFileSync(join(folder, 'MEMORY.md'), 'utf8')).toContain('bakery called Qamar');
  });
});

describe('it sees into the workspace that isn’t open, read only', () => {
  it('office_overview lists the workspaces, and shows Personal from its files, changing nothing there', async () => {
    const before = ['bots.json', 'threads.json', join('threads', `${adaThread}.json`)].map((f) => readFileSync(join(personal.dataDir, f), 'utf8'));
    const here = await call('office_overview');
    expect(here.isError).toBeFalsy();
    expect(here.text).toContain('"workspaces"');
    expect(here.text).toContain('"Personal"');
    expect(here.text).toContain('"Clients"');
    expect(here.text).not.toContain('"Ada"');

    const there = await call('office_overview', { workspace: 'Personal' });
    expect(there.isError).toBeFalsy();
    expect(there.text).toContain('"Ada"');
    expect(there.text).toContain('"open": false');
    expect(there.text).toContain('nothing in it runs');
    const after = ['bots.json', 'threads.json', join('threads', `${adaThread}.json`)].map((f) => readFileSync(join(personal.dataDir, f), 'utf8'));
    expect(after).toEqual(before);
  });

  it('office_conversations and office_read reach a bot of Personal’s with `workspace`, and point there without it', async () => {
    const list = await call('office_conversations', { bot: 'Ada', workspace: 'personal' });
    expect(list.isError).toBeFalsy();
    expect(list.text).toContain(adaThread);
    expect(list.text).toContain('price list for the Eid boxes');
    const read = await call('office_read', { conversation: adaThread, workspace: 'Personal' });
    expect(read.text).toContain('Draft the price list for the Eid boxes.');
    expect(read.text).toContain('the person');
    const lost = await call('office_conversations', { bot: 'Ada' });
    expect(lost.isError).toBe(true);
    expect(lost.text).toContain('the workspace "Personal": pass that as workspace');
    const nowhere = await call('office_overview', { workspace: 'Nowhere' });
    expect(nowhere.isError).toBe(true);
    expect(nowhere.text).toContain('No workspace "Nowhere"');
  });
});

describe('acting in another workspace', () => {
  it('is refused, and the person is offered the switch on a card; "Not now" keeps everything as it is', async () => {
    const messagesBefore = readFileSync(join(personal.dataDir, 'threads', `${adaThread}.json`), 'utf8');
    const card = nextCard();
    const done = call('office_message', { bot: 'Ada', text: 'Send me the price list.' });
    const c = await card;
    expect(c.options).toEqual(['Open Personal', 'Not now']);
    expect(c.question).toContain('needs “Personal” open to message its bots');
    expect(c.question).toContain('that is “Clients”');
    core().services.agentBridge.answer(c.questionId, 'Not now');
    const r = await done;
    expect(r.isError).toBe(true);
    expect(r.text).toContain('"Personal" isn\'t open');
    expect(r.text).toContain('keeps "Clients" open');
    expect(registry.current).toBe(clientsId);
    expect(readFileSync(join(personal.dataDir, 'threads', `${adaThread}.json`), 'utf8')).toBe(messagesBefore);
    expect(audit().at(-1)).toMatchObject({ botId: managerId, tool: 'office_message', workspace: clientsId, target: 'personal', outcome: 'refused: workspace_not_open (kept)' });
  });

  it('naming the workspace refuses a change too; accepting the card opens it, and nothing is made there', async () => {
    // the person renames the manager here: the next workspace's copy follows the newest
    core().services.bots.update(managerId, { name: 'Hannah' });
    const switched = nextSwitch();
    const card = nextCard();
    const done = call('office_create_bot', { name: 'Bob', workspace: 'Personal' });
    const c = await card;
    expect(c.question).toContain('make a bot there');
    core().services.agentBridge.answer(c.questionId, 'Open Personal');
    const r = await done;
    expect(r.isError).toBe(true);
    expect(r.text).toContain('The person agreed to open it');
    const info = await switched;
    expect(info).toMatchObject({ from: clientsId, to: 'personal' });
    expect(registry.current).toBe('personal');
    // nothing was made, here or there
    expect(core().services.bots.list().some((b) => b.name === 'Bob')).toBe(false);
    expect(managersIn(dataOf(clientsId))).toHaveLength(1);
    // back in Personal: the same manager, carrying the name the person gave it in Clients
    const back = core().services.bots.require(managerId);
    expect(back.name).toBe('Hannah');
    expect(back.workspace).toBe(folder);
    expect(office().isManager(managerId)).toBe(true);
    expect(managersIn(personal.dataDir)).toHaveLength(1);
  });

  it('in the open workspace, the same tools act as before', async () => {
    const r = await call('office_conversations', { bot: 'Ada' });
    expect(r.isError).toBeFalsy();
    expect(r.text).toContain(adaThread);
  });
});

describe('the switch card in Arabic', () => {
  it('speaks the person’s language, names Personal as the window does, and opens nothing on «ليس الآن»', async () => {
    let asked: { question: string; options: string[] } | undefined;
    const opened: string[] = [];
    const fakeCore = {
      deps: { systemLanguage: () => 'ar-SA' },
      s: {
        bots: { get: () => ({ name: 'مدير المكتب' }) },
        agentBridge: { open: async (_a: unknown, q: { question: string; options: string[] }) => { asked = q; return { answer: 'ليس الآن' }; } },
      },
    } as unknown as Parameters<typeof refuseElsewhere>[0];
    const ws: OfficeWorkspaces = {
      list: () => [{ id: 'personal', name: 'Personal', kind: 'local', archived: false, current: false }, { id: 'wstudio01', name: 'الاستوديو', kind: 'local', archived: false, current: true }],
      dataDir: () => undefined, home: () => '/nowhere', open: (id) => { opened.push(id); },
    };
    const target = ws.list()[0]!;
    await expect(refuseElsewhere(fakeCore, ws, { botId: 'b', threadId: 't' }, 'office_create_routine', target)).rejects.toMatchObject({ outcome: 'refused: workspace_not_open (kept)' });
    expect(asked?.options).toEqual(['افتح المساحة الشخصية', 'ليس الآن']);
    expect(asked?.question).toContain('يحتاج مدير المكتب أن تكون «المساحة الشخصية» مفتوحة كي ينشئ روتينًا فيها.');
    expect(asked?.question).toContain('وهي «الاستوديو»');
    expect(opened).toEqual([]);
  });
});

describe('the audit', () => {
  it('is one log in the computer’s own folder, and each line says the workspace it ran in', () => {
    const lines = audit();
    expect(lines.some((l) => l.workspace === clientsId && l.tool === 'office_overview' && l.target === 'personal' && l.outcome === 'ok')).toBe(true);
    expect(lines.some((l) => l.workspace === clientsId && l.tool === 'office_create_bot' && l.outcome === 'refused: workspace_not_open (opening)')).toBe(true);
    expect(lines.some((l) => l.workspace === 'personal' && l.tool === 'office_conversations' && l.outcome === 'ok')).toBe(true);
    expect(existsSync(join(dataOf(clientsId), AUDIT_FILE))).toBe(false);
  });
});

describe('a workspace made before the manager was the person’s', () => {
  it('has its own manager file set aside, and its old manager is an ordinary bot; the person’s manager is added', async () => {
    // what 2A's build left in a workspace: a manager of its own, named in its own data folder
    const done = nextSwitch();
    const old = await core().services.workspaces!.create({ name: 'Old', mark: { colour: 3, pattern: 1 }, switchTo: false });
    const oldData = dataOf(old.id);
    const stale = { id: 'bot_staleoldmanager01', slug: 'office-manager', name: 'Office manager', providerId: core().services.settings.get().defaultProviderId, workspace: join(root, 'stale-office-manager'), createdAt: 1, updatedAt: 1, pinned: true, computerUse: false };
    writeFileSync(join(oldData, 'bots.json'), JSON.stringify([stale]));
    writeFileSync(join(oldData, MANAGER_FILE), JSON.stringify({ botId: stale.id, pinnedOnce: true }));
    sw.requestSwitch(old.id);
    await done;
    expect(existsSync(join(oldData, MANAGER_FILE))).toBe(false);
    expect(existsSync(join(oldData, `${MANAGER_FILE}${SET_ASIDE_SUFFIX}`))).toBe(true);
    expect(office().isManager(stale.id)).toBe(false);
    expect(office().isManager(managerId)).toBe(true);
    expect(core().services.bots.require(managerId).workspace).toBe(folder);
    expect(core().services.bots.get(stale.id)).toBeDefined();
  });
});
