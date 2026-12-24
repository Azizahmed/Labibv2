/**
 * LABIB: a cloud computer's other agents after a restore or a move to another host (`AgentSetupService.comeBack`):
 * registry agents whose programs the backup left out are added again, and after a move to another processor the makers'
 * own programs (Codex …) are installed anew, once, and tried again at the next start when that failed.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createCore, type Core } from '../app';
import { FakeRuntime } from '../testing/fakeRuntime';
import { silentLogger } from '../util';
import { AgentSetupService, PROGRAMS_FROM } from './agentSetup';

const HINTS: Record<string, string> = { codex: 'npm i -g @openai/codex', copilot: 'npm i -g @github/copilot' };
const other = process.arch === 'arm64' ? 'x64' : 'arm64';
const open: { core: Core; root: string }[] = [];
afterEach(async () => { for (const r of open.splice(0)) { await r.core.stop(); rmSync(r.root, { recursive: true, force: true }); } });

async function rig(o: { from?: string; missing?: string[]; fails?: () => boolean } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'labib-come-back-'));
  const dataDir = join(root, 'data');
  mkdirSync(dataDir, { recursive: true });
  if (o.from) writeFileSync(join(dataDir, PROGRAMS_FROM), `${o.from}\n`);
  const ran: string[] = [];
  let runtime!: FakeRuntime;
  const core = createCore({
    paths: { dataDir, botsRoot: join(root, 'bots'), filesDir: join(dataDir, 'files'), logsDir: join(root, 'logs'), bridgePath: '/nonexistent/bridge.mjs' },
    runtime: (hooks) => {
      runtime = new FakeRuntime(hooks);
      const get = runtime.getProviders.bind(runtime);
      runtime.getProviders = () => get().map((p) => (HINTS[p.id] ? { ...p, installHint: HINTS[p.id]! } : p));
      for (const id of o.missing ?? []) runtime.notInstalled.add(id);
      return runtime;
    },
    openExternal: () => undefined, openTerminal: () => { throw new Error('no terminal on a cloud computer'); }, nativeNotify: async () => ({ shown: false }),
    updateIo: { run: async (_c, args) => {
      const line = args.join(' ');
      ran.push(line);
      if (line.includes('rm -rf')) { runtime.notInstalled.add('codex'); return { ok: true, output: '' }; }
      if (o.fails?.()) return { ok: false, output: 'no network' };
      if (line.includes('@openai/codex')) runtime.notInstalled.delete('codex');
      return { ok: true, output: '' };
    } },
    version: '2026.12.23', hostName: 'My Cloud Computer', log: silentLogger, validate: true, port: 0, quiet: true,
    computerBackends: () => [], helperTransport: () => null,
    cloud: { publicUrl: '', controlToken: 'c', backendUrl: 'https://cloud.test', backendToken: 'b', maxLiveSessions: 3 },
  });
  await core.start();
  open.push({ core, root });
  const setup = () => { const s = new AgentSetupService(core.ctx, { retryDelaysMs: [5], laterMs: 60_000 }); core.services.agentSetup = s; s.start(); return s; };
  return { core, ran, setup, file: join(dataDir, PROGRAMS_FROM), codex: () => ran.filter((l) => l.includes('codex')) };
}

describe('agents’ programs after a move', () => {
  it('installs Codex anew on another processor, the old program first out of the way, and only what the person had', async () => {
    const r = await rig({ from: other, missing: ['copilot'] });
    const s = r.setup();
    expect(await s.ready('codex')).toBe(true);
    await s.back;
    expect(r.codex()).toEqual([expect.stringContaining('rm -rf "$HOME/.local/lib/node_modules/@openai/codex"'), expect.stringMatching(/npm install -g --prefix .*@openai\/codex$/)]);
    expect(r.ran.some((l) => l.includes('copilot'))).toBe(false);
    expect(existsSync(r.file)).toBe(false);
    s.stop();
  });

  it('remembers what is left when an install fails, and does it at the next start', async () => {
    let down = true;
    const r = await rig({ from: other, missing: ['copilot'], fails: () => down });
    const first = r.setup();
    expect(await first.ready('codex')).toBe(false);
    await first.back; first.stop();
    expect(readFileSync(r.file, 'utf8')).toMatch(new RegExp(`^${other} .*codex`));
    down = false;
    const second = r.setup();
    await second.back; second.stop();
    expect(r.core.services.providers.list().find((p) => p.id === 'codex')?.installed).toBe(true);
    expect(existsSync(r.file)).toBe(false);
  });

  it('leaves the makers’ programs alone on the same processor, and adds a registry agent whose program is gone', async () => {
    const r = await rig({ from: process.arch });
    const added: string[] = [];
    r.core.services.acpRegistry.add = (async (id: string) => { added.push(id); return {} as never; });
    const command = resolve(r.file, '..', 'agents', 'mimo', '1.0', 'mimo');
    r.core.ctx.store.providers.update((l) => [...l, { id: 'mimo', name: 'MiMo', description: '', command, args: [], env: {}, icon: 'bot', enabled: true, registry: { id: 'mimo', version: '1.0' } }]);
    const s = r.setup();
    await s.back; s.stop();
    expect(added).toEqual(['mimo']);
    expect(r.codex()).toEqual([]);
    expect(existsSync(r.file)).toBe(false);
  });
});
