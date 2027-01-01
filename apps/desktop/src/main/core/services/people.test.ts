// LABIB: the whole file is Labib's (registered in docs/UPSTREAM.md)
/**
 * A company's computer keeps each person's agents to themselves (`CoreDeps.people`, apps/headless/src/people.ts; what the
 * system itself does is tested there, on a real Linux): the core says whose every program is, closes every agent's folder
 * to the others before it works, and opens for an agent only what its person could.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Bot } from '@appubot/protocol';
import { createCore, type Core } from '../app';
import { buildHandlers, type CallCtx } from '../handlers';
import { FakeRuntime } from '../testing/fakeRuntime';
import { silentLogger } from '../util';
import { NOT_THEIR_FOLDER } from './fileAccess';

let core: Core;
let runtime: FakeRuntime;
let root: string;
let ada: CallCtx;
let bo: CallCtx;
/** folder -> whose it is, as the system would hold it */
const owner = new Map<string, string>();
const until = async (test: () => boolean, ms = 4000) => { const end = Date.now() + ms; while (!test()) { if (Date.now() > end) throw new Error('timed out'); await new Promise((r) => setTimeout(r, 10)); } };
const ownerOf = (path: string): string | undefined => [...owner].filter(([d]) => path === d || path.startsWith(d + (process.platform === 'win32' ? '\\' : '/'))).sort((a, b) => b[0].length - a[0].length)[0]?.[1];

async function pairMember(id: string, role: 'owner' | 'full'): Promise<CallCtx> {
  const info = await core.services.devices.startPairing(120, { role, member: { id, email: `${id}@acme.test` } });
  const [status] = await core.services.devices.pair({ code: info.code, device: { id: `${id}-mac`, name: id, platform: 'ios' } }, '203.0.113.9');
  expect(status).toBe(200);
  return { role, deviceId: `${id}-mac`, member: id };
}
const make = async (name: string, cx: CallCtx, more: Record<string, unknown> = {}): Promise<Bot> => await buildHandlers(core.ctx)['bots.create']({ name, providerId: 'claude-code', ...more } as never, cx) as Bot;

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'labib-people-'));
  core = createCore({
    paths: { dataDir: join(root, 'data'), agentDir: join(root, 'agents'), botsRoot: join(root, 'bots'), filesDir: join(root, 'data', 'files'), logsDir: join(root, 'logs'), bridgePath: '/nonexistent/bridge.mjs' },
    runtime: (hooks) => (runtime = new FakeRuntime(hooks)),
    openExternal: () => undefined, openTerminal: () => undefined, nativeNotify: async () => ({ shown: false, error: 'headless' }),
    version: '2027.102.1', hostName: 'Acme', log: silentLogger, validate: true, port: 0, quiet: true,
    computerBackends: () => [], helperTransport: () => null,
    cloud: { publicUrl: 'https://ab12cd34ef.c.labib.test', controlToken: 'ctl', backendUrl: 'https://cloud.test', backendToken: 'bk', maxLiveSessions: 6 },
    people: {
      env: (scope) => ({ LABIB_RUN_AS: `secret of ${scope}` }),
      keep: (path, scope) => { const dir = path.replace(/^\\\\\?\\/, '') /* Windows: what mkdir made */; const was = owner.get(dir); owner.set(dir, scope); return was !== scope; },
      may: (scope, path) => (ownerOf(path) ?? scope) === scope,
    },
  });
  await core.start();
  runtime.reply = () => 'ok';
});
afterAll(async () => { await core.stop(); rmSync(root, { recursive: true, force: true }); });

describe('each person of a company is a user of their own', () => {
  it('a personal computer adds nothing, and the moment it is a company\'s every agent\'s folder is closed', async () => {
    const s = core.services;
    const before = s.bots.create({ name: 'Before', providerId: 'claude-code' });
    expect(owner.size).toBe(0);
    expect(s.logins.loginEnv('')).toEqual({});
    s.system.setCloudState({ state: 'ok', logins: 'own' });
    expect(owner.get(before.workspace)).toBe('member:unassigned');
    for (const b of s.bots.list()) expect(owner.get(b.workspace)).toBe('member:unassigned');
  });

  it('closes a new agent\'s folder and its person\'s home, and starts its agent as that person', async () => {
    ada = await pairMember('acc_ada', 'owner');
    bo = await pairMember('acc_bo', 'full');
    const a = await make('Ada bot', ada);
    const b = await make('Bo bot', bo);
    expect([owner.get(a.workspace), owner.get(b.workspace)]).toEqual(['member:acc_ada', 'member:acc_bo']);
    core.services.chat.send({ botId: b.id, text: 'hi', attachments: [], images: [] });
    await until(() => runtime.created.some((c) => c.env?.APPUBOT_BOT_ID === b.id));
    const opts = runtime.created.find((c) => c.env?.APPUBOT_BOT_ID === b.id)!;
    expect(opts.personEnv).toEqual({ LABIB_RUN_AS: 'secret of member:acc_bo' });
    expect(owner.get(opts.loginHome!)).toBe('member:acc_bo');
    // the secret is the runtime's alone: not among the session's own variables
    expect(JSON.stringify(opts.env ?? {})).not.toContain('secret of');
    // its file requests: what its person could open
    expect(() => opts.folders!.check(join(b.workspace, 'x'), true)).not.toThrow();
    expect(() => opts.folders!.check(join(a.workspace, 'MEMORY.md'), false)).toThrow(/Refused/);
  });

  it('sends a file from the agent\'s own folder, and never one of a colleague\'s', async () => {
    const s = core.services;
    const [a, b] = ['Ada bot', 'Bo bot'].map((n) => s.bots.list().find((x) => x.name === n)!) as [Bot, Bot];
    for (const x of [a, b]) writeFileSync(join(x.workspace, 'outbox', 'report.txt'), x.name);
    const t = s.threads.create({ botId: b.id });
    expect(s.files.sendToDevices(join(b.workspace, 'outbox', 'report.txt'), undefined, t.id, true).name).toBe('report.txt');
    expect(() => s.files.sendToDevices(join(a.workspace, 'outbox', 'report.txt'), undefined, t.id, true)).toThrow(/Refused/);
  });

  it('gives the folder to the person an agent is given to', async () => {
    const s = core.services;
    const a = await make('Moves', ada);
    s.bots.update(a.id, { memberId: 'acc_bo' });
    expect(owner.get(a.workspace)).toBe('member:acc_bo');
  });

  it('takes a working folder that is theirs, and refuses a colleague\'s for an agent and for a room', async () => {
    const s = core.services;
    const mine = join(root, 'work', 'ada');
    const a = await make('Works there', ada, { folder: mine });
    expect(a.folder).toBe(mine);
    expect([...owner].some(([d, w]) => mine.startsWith(d) && w === 'member:acc_ada')).toBe(true);
    await expect(make('Wants it', bo, { folder: mine })).rejects.toThrow(NOT_THEIR_FOLDER);
    const b = s.bots.list().find((x) => x.name === 'Bo bot')!;
    expect(() => s.groups!.create({ name: 'Mixed', botIds: [a.id, b.id], folder: join(root, 'room') })).toThrow(/different people/);
    expect(existsSync(join(root, 'room'))).toBe(false);
    expect(() => s.groups!.create({ name: 'Bo’s', botIds: [b.id], folder: mine })).toThrow(NOT_THEIR_FOLDER);
    const room = s.groups!.create({ name: 'Ada’s', botIds: [a.id], folder: join(root, 'room') });
    expect(owner.get(room.folder!)).toBe('member:acc_ada');
    expect(() => s.groups!.update(room.id, { botIds: [a.id, b.id] })).toThrow(/different people/);
  });

  it('refuses to start in a folder that became someone else\'s', async () => {
    const s = core.services;
    const a = s.bots.list().find((x) => x.name === 'Works there')!;
    owner.set(a.folder!, 'member:acc_bo');
    await expect(s.fileAccess.forSession(a, { cwd: a.folder! }, 'claude-code', a.folder!, [])).rejects.toThrow(NOT_THEIR_FOLDER);
  });

  it('adds a second account in its person\'s home, and runs git as them', async () => {
    const s = core.services;
    const home = s.logins.homeOf('member:acc_ada')!;
    const p = await s.providers.addProfile({ of: 'claude-code', name: 'Second' }, 'member:acc_ada');
    const spec = runtime.getProviders().find((x) => x.id === p.id);
    expect(spec?.profile?.home.startsWith(home)).toBe(true);
    const env = await (s.github as unknown as { env(scope: string): Promise<Record<string, string>> }).env('member:acc_ada');
    expect(env).toMatchObject({ HOME: home, LABIB_RUN_AS: 'secret of member:acc_ada' });
  });
});
