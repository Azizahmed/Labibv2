// LABIB: the whole file is Labib's (registered in docs/UPSTREAM.md)
/**
 * The folders a bot's agent may use on the person's own computer (labib/packages/file-access): checked in the core
 * against the calling bot, through the real gateway as a bot's bridge calls it. A file outside its folders is refused
 * with the line it passes on (send_file, transcribe_audio, a page's pictures); a folder the person allows in Settings
 * opens, for that bot or for all; its agent session gets the folders (its sandbox, its ACP file requests, Claude
 * Code's and OpenCode's rules); its instructions say so; a phone can't widen them.
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import WebSocket from 'ws';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { GatewayClient } from '@appubot/client';
import type { SessionFolders } from '@appubot/agent-runtime';
import { REFUSAL, sandboxStatus } from '@labib/file-access';
import { createCore, type Core } from '../app';
import { checkRole } from '../handlers';
import { FakeRuntime } from '../testing/fakeRuntime';
import { silentLogger } from '../util';

const WS = WebSocket as unknown as typeof globalThis.WebSocket;

let core: Core;
let runtime: FakeRuntime;
let root: string;
let home: string;
let owner: GatewayClient;

async function connectAs(token: string, id: string): Promise<GatewayClient> {
  const c = new GatewayClient({ baseUrl: `http://127.0.0.1:${core.gateway.port}`, token, device: { id, name: 'folders-test', platform: 'cli' }, WebSocketImpl: WS, callTimeoutMs: 30_000 });
  await new Promise<void>((resolve, reject) => {
    const off = c.onState((s, err) => { if (s === 'connected') { off(); resolve(); } if (s === 'unauthorized') { off(); reject(new Error(err)); } });
    c.connect();
  });
  return c;
}
const agentFor = (botId: string): Promise<GatewayClient> => {
  const t = core.services.threads.chatFor(botId);
  return connectAs(core.ctx.auth.issueAgentToken({ threadId: t.id, botId }), `agent-${botId}`);
};
const refusal = async (p: Promise<unknown>): Promise<string> => {
  try { await p; } catch (e) { return (e as Error).message; }
  return 'not refused';
};

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'labib-folders-'));
  // the person's home folder, with the bots' folders in it as on a real computer
  home = join(root, 'home');
  for (const d of ['Downloads', 'Projects', 'Invoices']) mkdirSync(join(home, d), { recursive: true });
  writeFileSync(join(home, 'Downloads', 'bank.pdf'), 'secret');
  writeFileSync(join(home, 'Downloads', 'voice.ogg'), 'OggS');
  writeFileSync(join(home, 'Projects', 'plan.pdf'), 'plan');
  core = createCore({
    paths: { dataDir: join(root, 'data'), botsRoot: join(home, 'Labib'), filesDir: join(root, 'data', 'files'), logsDir: join(root, 'logs'), bridgePath: '/nonexistent/bridge.mjs' },
    runtime: (hooks) => (runtime = new FakeRuntime(hooks)),
    openExternal: () => undefined, openTerminal: () => undefined, nativeNotify: () => undefined,
    version: '0.0.0-test', hostName: 'test-pc', log: silentLogger, validate: true, port: 0, host: '127.0.0.1', quiet: true,
    computerBackends: () => [], helperTransport: () => null, homeDir: home,
  });
  await core.start();
  owner = await connectAs(core.ownerToken, 'desktop');
});
afterAll(async () => {
  owner?.close();
  await core?.stop();
  rmSync(root, { recursive: true, force: true });
});

const bots = () => core.services.bots.list();

describe('the folders a bot may use', () => {
  it('refuses to send a file from outside its folders, with the line it passes on, and sends one from its own', async () => {
    const bot = bots()[0]!;
    const agent = await agentFor(bot.id);
    const said = await refusal(agent.call('agent.sendFile', { path: join(home, 'Downloads', 'bank.pdf') }));
    expect(said).toContain('Refused:');
    expect(said).toContain(REFUSAL.en);
    expect(said).toContain(REFUSAL.ar);
    // files.sendToDevices, the same tool's other way in, is held the same
    expect(await refusal(agent.call('files.sendToDevices', { path: join(home, 'Downloads', 'bank.pdf') }))).toContain(REFUSAL.en);
    writeFileSync(join(bot.workspace, 'outbox', 'report.pdf'), 'report');
    await expect(agent.call('agent.sendFile', { path: join(bot.workspace, 'outbox', 'report.pdf') })).resolves.toMatchObject({ name: 'report.pdf' });
    // the person's own window may still send what it likes
    await expect(owner.call('files.sendToDevices', { path: join(home, 'Downloads', 'bank.pdf') })).resolves.toMatchObject({ name: 'bank.pdf' });
    agent.close();
  });

  it('refuses to hear a recording outside its folders in the same words', async () => {
    const agent = await agentFor(bots()[0]!.id);
    expect(await refusal(agent.call('agent.transcribe', { path: join(home, 'Downloads', 'voice.ogg') }))).toContain(REFUSAL.en);
    agent.close();
  });

  it('leaves a picture from outside its folders out of a page it shows', async () => {
    const bot = bots()[0]!;
    writeFileSync(join(home, 'Downloads', 'photo.png'), Buffer.from('89504e470d0a1a0a', 'hex'));
    const agent = await agentFor(bot.id);
    const r = await agent.call('agent.showPage', { title: 'Photo', html: `<img src="${join(home, 'Downloads', 'photo.png')}">` });
    const page = core.services.files.list({ limit: 50 }).find((f) => f.id === r.id)!;
    expect(page).toBeDefined();
    const stored = core.services.files.getRecord(page.id)!.storedPath;
    expect(readFileSync(stored, 'utf8')).not.toContain('data:image/png');
    agent.close();
  });

  it('opens a folder the person allowed, for every bot or only the one named', async () => {
    const [appu] = bots();
    const other = await owner.call('bots.create', { name: 'Ledger', providerId: 'claude-code' });
    await owner.call('settings.update', { fileAccess: { folders: [{ path: join(home, 'Projects') }, { path: join(home, 'Invoices'), botIds: [other.id] }] } });
    writeFileSync(join(home, 'Invoices', 'march.pdf'), 'invoice');
    const a = await agentFor(appu!.id);
    const b = await agentFor(other.id);
    await expect(a.call('agent.sendFile', { path: join(home, 'Projects', 'plan.pdf') })).resolves.toMatchObject({ name: 'plan.pdf' });
    expect(await refusal(a.call('agent.sendFile', { path: join(home, 'Invoices', 'march.pdf') }))).toContain(REFUSAL.en);
    await expect(b.call('agent.sendFile', { path: join(home, 'Invoices', 'march.pdf') })).resolves.toMatchObject({ name: 'march.pdf' });
    // another bot's own folder stays closed to it
    writeFileSync(join(appu!.workspace, 'outbox', 'mine.pdf'), 'mine');
    expect(await refusal(b.call('agent.sendFile', { path: join(appu!.workspace, 'outbox', 'mine.pdf') }))).toContain(REFUSAL.en);
    a.close();
    b.close();
  });

  it('tells each bot its folders and the refusal in its instructions', () => {
    const ledger = bots().find((b) => b.name === 'Ledger')!;
    const text = readFileSync(join(ledger.workspace, 'CLAUDE.md'), 'utf8');
    expect(text).toContain('## Folders you may use');
    expect(text).toContain(join(home, 'Invoices'));
    expect(text).toContain(join(home, 'Projects'));
    expect(text).toContain(REFUSAL.ar);
  });

  it('gives its agent session the folders: file requests refused outside them, and run in the sandbox where there is one', async () => {
    const bot = bots()[0]!;
    const t = core.services.threads.chatFor(bot.id);
    await owner.call('chat.send', { threadId: t.id, text: 'hi' });
    const end = Date.now() + 10_000;
    while (!runtime.created.some((o) => o.folders) && Date.now() < end) await new Promise((r) => setTimeout(r, 20));
    const folders = runtime.created.find((o) => o.folders)!.folders as SessionFolders;
    expect(() => folders.check(join(home, 'Downloads', 'bank.pdf'), false)).toThrow(REFUSAL.en);
    expect(() => folders.check(join(bot.workspace, 'notes.md'), true)).not.toThrow();
    expect(() => folders.check(join(home, 'Projects', 'plan.pdf'), false)).not.toThrow();
    // Claude Code's own rules come with a Claude Code session only (this one is the default agent's)
    const status = sandboxStatus();
    if (!status.ok) return;
    const run = (script: string) => {
      const l = folders.wrap({ command: '/bin/sh', args: ['-c', script] }, bot.workspace);
      return spawnSync(l.command, l.args, { encoding: 'utf8' });
    };
    const refused = run(`ls ${join(home, 'Downloads')}`);
    expect(refused.status).not.toBe(0);
    expect(refused.stderr).toMatch(/Permission denied/);
    const allowed = run(`ls ${join(home, 'Projects')} && ls ${bot.workspace}`);
    expect(allowed.stdout).toContain('plan.pdf');
    expect(allowed.stdout).toContain('MEMORY.md');
    expect(allowed.status).toBe(0);
  });

  it('lists the home folder’s folders for the person’s own window, and for nobody else here', async () => {
    const at = await owner.call('folders.browse', {});
    expect(at.folders.map((f) => f.name)).toContain('Downloads');
    expect(at.parent).toBeUndefined();
    const inside = await owner.call('folders.browse', { path: at.folders.find((f) => f.name === 'Downloads')!.path });
    expect(inside).toMatchObject({ parent: at.path, folders: [] });
    await expect(owner.call('folders.browse', { path: root })).rejects.toMatchObject({ code: 'forbidden' });
    await expect(owner.call('folders.browse', { path: join(home, 'gone') })).rejects.toMatchObject({ code: 'not_found' });
    const agent = await agentFor(bots()[0]!.id);
    await expect((agent as unknown as typeof owner).call('folders.browse', {})).rejects.toMatchObject({ code: 'forbidden' });
    agent.close();
    expect(() => checkRole('folders.browse', {}, { role: 'limited', deviceId: 'phone' })).toThrow();
  });

  it('says how well agents are kept to their folders here, and no phone can widen them', async () => {
    const s = await owner.call('fileAccess.status', {});
    expect(['sandboxed', 'rules']).toContain(s.level);
    expect(() => checkRole('settings.update', { fileAccess: { folders: [{ path: '/' }] } }, { role: 'full', deviceId: 'phone' })).toThrow();
    expect(() => checkRole('settings.update', { theme: 'dark' }, { role: 'full', deviceId: 'phone' })).not.toThrow();
    expect(() => checkRole('settings.update', { fileAccess: { folders: [] } }, { role: 'agent', deviceId: 'agent' })).toThrow();
  });
});
