/**
 * What runs the speech model in the app: a voice host process (`src/main/voiceHost.ts`). It starts on first use
 * (`fork` under Electron-as-Node, like the MCP bridge), answers requests by id, and is let go after `IDLE_MS` without
 * one (the model's memory goes with it) and at shutdown; a lease (`hold`, voice mode's `voice.warm`) keeps it up
 * meanwhile. A host that exits or hangs fails what it was asked. LABIB: it only hears; Labib's server speaks.
 */
import { fork } from 'node:child_process';
import type { EventEmitter } from 'node:events';
import { delimiter, dirname } from 'node:path';
import { createInterface } from 'node:readline';
import type { Readable } from 'node:stream';
import { errMsg, silentLogger, type Logger } from '../util';
import type { VoiceSttModelId } from '@appubot/protocol';
import type { VoiceEngine } from './voice';
import type { HostErrorCode, HostRequest, HostResponse } from './voiceHostCore';

/** a host with nothing to do for this long exits */
// LABIB: the model's memory is released sooner
export const IDLE_MS = 30_000;
/** long enough for 3 min of speech (`VOICE_MAX_SECONDS`) on a slow computer */
export const STT_TIMEOUT_MS = 360_000;

export type VoiceEngineErrorCode = HostErrorCode | 'host-exited' | 'timeout';
export class VoiceEngineError extends Error {
  constructor(public code: VoiceEngineErrorCode, detail: string) {
    super(detail);
    this.name = 'VoiceEngineError';
  }
}

/** the part of a ChildProcess used here (a fake in tests) */
export interface HostChild extends EventEmitter {
  send(msg: unknown): boolean;
  kill(): boolean;
  readonly connected: boolean;
  stderr?: Readable | null;
}

export function forkVoiceHost(hostPath: string, execPath = process.execPath, addonPath?: string): HostChild {
  const env: NodeJS.ProcessEnv = { ...process.env, ELECTRON_RUN_AS_NODE: '1' };
  // Windows: sherpa-onnx.node dynamically loads sibling DLLs (onnxruntime.dll, sherpa-onnx-*.dll) from its own folder,
  // which LoadLibrary does not search unless that directory is on PATH.
  if (process.platform === 'win32' && addonPath) {
    const dir = dirname(addonPath);
    const key = Object.keys(env).find((k) => k.toLowerCase() === 'path') ?? 'PATH';
    const cur = env[key] ?? '';
    if (!cur.toLowerCase().split(delimiter).includes(dir.toLowerCase())) {
      env[key] = cur ? `${dir}${delimiter}${cur}` : dir;
    }
  }
  return fork(hostPath, [], {
    execPath,
    env,
    serialization: 'advanced',
    stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
  });
}

type Body<R = HostRequest> = R extends HostRequest ? Omit<R, 'id'> : never;
interface Pending { resolve: (r: HostResponse) => void; reject: (e: Error) => void; timer: NodeJS.Timeout }

/** One host process: started on demand, requests matched to answers by id, let go when idle. */
export class HostConnection {
  private child: HostChild | null = null;
  private pending = new Map<number, Pending>();
  private nextId = 1;
  private idle: NodeJS.Timeout | undefined;
  /** a lease: not let go for being idle before this (ms, wall clock) */
  private heldUntil = 0;

  constructor(private o: { name: string; spawn: () => HostChild; idleMs?: number; log?: Logger }) {}

  get running(): boolean { return !!this.child; }

  /** Keeps the process (and its model) up, idle or not, until `until`; a later lease extends it. */
  hold(until: number): void {
    this.heldUntil = Math.max(this.heldUntil, until);
    if (this.child && !this.pending.size) this.armIdle();
  }

  request(body: Body, timeoutMs: number): Promise<HostResponse> {
    clearTimeout(this.idle);
    const child = this.ensure();
    const id = this.nextId++;
    return new Promise<HostResponse>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new VoiceEngineError('timeout', `voice host (${this.o.name}) took longer than ${Math.round(timeoutMs / 1000)}s`));
        // it is stuck on this request and would hold up every later one
        this.stop();
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      try {
        child.send({ ...body, id });
      } catch (e) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(new VoiceEngineError('host-exited', errMsg(e)));
      }
    });
  }

  /** ends the process; what it was asked fails with `host-exited` */
  stop(): void {
    clearTimeout(this.idle);
    const child = this.child;
    if (!child) return;
    this.child = null;
    this.failAll('voice host stopped');
    try { child.kill(); } catch { /* gone already */ }
  }

  private ensure(): HostChild {
    if (this.child) return this.child;
    const log = this.o.log ?? silentLogger;
    const child = this.o.spawn();
    this.child = child;
    child.on('message', (res: HostResponse) => this.answer(res));
    const gone = (why: string) => {
      if (this.child !== child) return;
      this.child = null;
      clearTimeout(this.idle);
      this.failAll(why);
    };
    child.on('exit', (code: number | null, signal: string | null) => {
      if (this.child === child) log.warn(`voice host (${this.o.name}) exited`, { code, signal });
      gone(`voice host exited (${signal ?? code})`);
    });
    child.on('error', (e: Error) => { log.warn(`voice host (${this.o.name}) failed`, errMsg(e)); gone(errMsg(e)); });
    if (child.stderr) createInterface({ input: child.stderr }).on('line', (line) => log.debug(`voice host (${this.o.name}): ${line}`));
    return child;
  }

  private answer(res: HostResponse): void {
    const p = this.pending.get(res?.id);
    if (!p) return;
    this.pending.delete(res.id);
    clearTimeout(p.timer);
    if ('error' in res) p.reject(new VoiceEngineError(res.error, res.detail));
    else p.resolve(res);
    if (!this.pending.size) this.armIdle();
  }

  private armIdle(): void {
    clearTimeout(this.idle);
    // idle for `idleMs`, and never while a lease runs
    const wait = Math.max(this.o.idleMs ?? IDLE_MS, this.heldUntil - Date.now());
    this.idle = setTimeout(() => this.stop(), wait);
    this.idle.unref?.();
  }

  private failAll(why: string): void {
    const all = [...this.pending.values()];
    this.pending.clear();
    for (const p of all) { clearTimeout(p.timer); p.reject(new VoiceEngineError('host-exited', why)); }
  }
}

export interface HostVoiceEngineOptions {
  hostPath: string;
  /** LABIB: sherpa-onnx's, for the languages TinyASR doesn't hear (unsent: this computer has none) */
  addonPath?: string;
  /** the Node that runs the hosts (unsent: this process's own) */
  execPath?: string;
  log?: Logger;
  /** override how a host starts (tests) */
  spawn?: () => HostChild;
  idleMs?: number;
}

export class HostVoiceEngine implements VoiceEngine {
  private host: HostConnection;

  constructor(private o: HostVoiceEngineOptions) {
    const spawn = o.spawn ?? (() => forkVoiceHost(o.hostPath, o.execPath, o.addonPath));
    this.host = new HostConnection({ name: 'stt', spawn, idleMs: o.idleMs, log: o.log });
  }

  async transcribe(o: { model: VoiceSttModelId; pcm16: Int16Array; modelDir: string; language: string; languages?: string[] }): Promise<string> {
    const res = await this.host.request(o.model === 'tinyasr' // LABIB: TinyASR
      ? { type: 'tiny.transcribe', modelDir: o.modelDir, languages: o.languages ?? [o.language], pcm16: o.pcm16 }
      : { type: 'transcribe', addonPath: this.addon(), modelDir: o.modelDir, language: o.language, pcm16: o.pcm16 }, STT_TIMEOUT_MS);
    if (!('text' in res)) throw new VoiceEngineError('inference-failed', 'voice host answered without text');
    return res.text;
  }

  async warm(o: { model: VoiceSttModelId; modelDir: string; language: string; languages?: string[] }): Promise<void> {
    await this.host.request(o.model === 'tinyasr' // LABIB: TinyASR
      ? { type: 'tiny.warm', modelDir: o.modelDir, languages: o.languages ?? [o.language] }
      : { type: 'warm', addonPath: this.addon(), modelDir: o.modelDir, language: o.language }, STT_TIMEOUT_MS);
  }

  private addon(): string {
    if (!this.o.addonPath) throw new VoiceEngineError('runtime-unavailable', 'no sherpa-onnx on this computer');
    return this.o.addonPath;
  }

  hold(ms: number): void { this.host.hold(Date.now() + ms); }

  async shutdown(): Promise<void> { this.host.stop(); }
}
