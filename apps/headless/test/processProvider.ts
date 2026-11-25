/**
 * A stand-in for CranL that really runs the computer: `create` starts the packed headless bundle as a process (the same
 * `bin/labib-headless` the image runs) with the environment the backend gave the sandbox, and answers its address; `pause`
 * and `start` freeze and thaw it as CranL's pause keeps a sandbox's memory; `delete` kills it. Everything else (backups,
 * sizes, the lifecycle bookkeeping) is the in-memory fake's.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { FakeComputerProvider } from '../../../labib/server/src/adapters/compute/fake';
import type { Sandbox, SandboxSpec } from '../../../labib/server/src/adapters/compute/types';

export interface Box { child: ChildProcess; port: number; root: string; out: string[] }

const freePort = (): Promise<number> => new Promise((res, rej) => {
  const s = createServer();
  s.listen(0, '127.0.0.1', () => { const p = (s.address() as { port: number }).port; s.close(() => res(p)); });
  s.on('error', rej);
});

export class ProcessComputerProvider extends FakeComputerProvider {
  readonly procs = new Map<string, Box>();

  /** `bundle`: the packed folder; `agent`: an ACP agent script that answers as Claude Code; `root`: where each computer's folders go */
  constructor(private o: { bundle: string; agent: string; root: string }) { super(); }

  private withUrl(s: Sandbox): Sandbox {
    const p = this.procs.get(s.id);
    return p ? { ...s, publicUrl: `http://127.0.0.1:${p.port}` } : s;
  }

  private async spawnComputer(id: string, spec: SandboxSpec): Promise<void> {
    const root = join(this.o.root, id);
    mkdirSync(join(root, 'data'), { recursive: true });
    // Claude Code is the bots' default agent: here it is the fake ACP agent (the runtime's own test agent)
    writeFileSync(join(root, 'data', 'providers.json'), JSON.stringify([{ id: 'claude-code', name: 'Claude Code', command: process.execPath, args: [this.o.agent], env: {}, enabled: true, builtin: true }]));
    const port = await freePort();
    const out: string[] = [];
    const child = spawn(join(this.o.bundle, 'bin/labib-headless'), ['--data', join(root, 'data'), '--bots', join(root, 'bots')], {
      env: { ...process.env, ...spec.env, LABIB_CLOUD_PORT: String(port), LABIB_QUIET: '1', LABIB_HEARTBEAT_MS: '300', LABIB_VNC_PORT: '1', HOME: root },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    child.stdout!.on('data', (d) => out.push(String(d)));
    child.stderr!.on('data', (d) => out.push(String(d)));
    this.procs.set(id, { child, port, root, out });
    const until = Date.now() + 60_000;
    for (;;) {
      try { if ((await fetch(`http://127.0.0.1:${port}/api/health`)).ok) return; } catch { /* not listening yet */ }
      if (child.exitCode !== null) throw new Error(`the computer exited with ${child.exitCode}: ${out.join('').slice(-800)}`);
      if (Date.now() > until) throw new Error(`the computer did not come up: ${out.join('').slice(-800)}`);
      await new Promise((r) => setTimeout(r, 100));
    }
  }

  override async create(spec: SandboxSpec): Promise<Sandbox> {
    const s = await super.create(spec);
    if (!this.procs.has(s.id)) await this.spawnComputer(s.id, spec);
    return this.withUrl(s);
  }
  override async get(id: string): Promise<Sandbox | null> { const s = await super.get(id); return s && this.withUrl(s); }
  override async start(id: string): Promise<Sandbox> { this.procs.get(id)?.child.kill('SIGCONT'); return this.withUrl(await super.start(id)); }
  override async pause(id: string): Promise<Sandbox> { this.procs.get(id)?.child.kill('SIGSTOP'); return this.withUrl(await super.pause(id)); }
  override async rebuild(id: string): Promise<Sandbox> { return this.withUrl(await super.rebuild(id)); }
  override async delete(id: string): Promise<void> { this.procs.get(id)?.child.kill('SIGKILL'); this.procs.delete(id); await super.delete(id); }

  /** the first computer's process (the tests have one) */
  get first(): Box { return [...this.procs.values()][0]!; }

  killAll(): void { for (const p of this.procs.values()) { p.child.kill('SIGCONT'); p.child.kill('SIGKILL'); } this.procs.clear(); }
}
