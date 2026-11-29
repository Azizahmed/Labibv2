/**
 * The speech models' downloads on the phone, as the desktop keeps them (apps/desktop/.../voiceModels.ts
 * `VoiceModelsStore`): each model in `<root>/<its dir>/`, its files under their names, ready once every file is there
 * at its size and the `.ok` marker names their hashes (`voiceModelMarker`, the same marker the desktop writes). One
 * download per model at a time, file after file; a cancelled or failed one keeps what was checked and its `.part`
 * (the native downloader resumes it). Pure: the file system and the downloader are passed in (the native module in the
 * app, a fake in tests).
 */
import {
  VOICE_MODEL_SPECS, voiceFileUrl, voiceModelMarker, voiceSpecBytes, type VoiceModelId, type VoiceModelSpec,
} from '@appubot/protocol';

export const MARKER = '.ok';

export interface ModelFs {
  /** each path's size and its `.part`'s (-1: none) */
  stat(paths: string[]): Promise<{ size: number; part: number }[]>;
  readText(path: string): Promise<string | null>;
  writeText(path: string, text: string): Promise<unknown>;
  remove(path: string): Promise<unknown>;
  /** bytes under a folder */
  usage(path: string): Promise<number>;
  sha256(path: string): Promise<string>;
  /** one file to `dest`, resumed from `<dest>.part`, checked; `onBytes`: how much of it is there */
  download(o: { id: string; url: string; dest: string; bytes: number; sha256: string }, onBytes: (have: number) => void): Promise<unknown>;
  cancel(id: string): void;
}

export type ModelPhase = 'missing' | 'downloading' | 'ready' | 'error';
export interface ModelState {
  phase: ModelPhase;
  /** bytes there (checked files and parts) and of all its files */
  have: number;
  total: number;
  /** what the folder takes on the phone now */
  used: number;
  /** why it failed (an error code the screen words: `nospace`, `network`, `checksum`…) */
  error?: string;
  /** some of it is there from before (a stopped download): it goes on from there */
  partial: boolean;
}

interface Running { cancelled: boolean; promise: Promise<void> }

export const errorCode = (e: unknown): string => {
  const code = (e as { code?: unknown } | null)?.code;
  const s = typeof code === 'string' ? code : '';
  const m = /^ERR_DOWNLOAD_([A-Z]+)$/.exec(s);
  return m ? m[1]!.toLowerCase() : s ? s.toLowerCase() : 'unknown';
};

export class ModelStore {
  private states = new Map<VoiceModelId, ModelState>();
  private running = new Map<VoiceModelId, Running>();
  private listeners = new Set<() => void>();

  constructor(private readonly root: string, private readonly fs: ModelFs, private readonly specs: Partial<Record<VoiceModelId, VoiceModelSpec>> = {}) {}

  spec(id: VoiceModelId): VoiceModelSpec { return this.specs[id] ?? VOICE_MODEL_SPECS[id]; }
  dir(id: VoiceModelId): string { return `${this.root}/${this.spec(id).dir}`; }
  path(id: VoiceModelId, name: string): string { return `${this.dir(id)}/${name}`; }

  subscribe(fn: () => void): () => void { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; }
  private changed(): void { for (const l of this.listeners) l(); }

  state(id: VoiceModelId): ModelState {
    return this.states.get(id) ?? { phase: 'missing', have: 0, total: voiceSpecBytes(this.spec(id)), used: 0, partial: false };
  }
  ready(id: VoiceModelId): boolean { return this.state(id).phase === 'ready'; }

  private set(id: VoiceModelId, patch: Partial<ModelState>): void {
    this.states.set(id, { ...this.state(id), ...patch });
    this.changed();
  }

  /** Looks at what is on the phone (no hashing): ready, partly there, or missing. */
  async refresh(id: VoiceModelId): Promise<ModelState> {
    if (this.running.has(id)) return this.state(id);
    const spec = this.spec(id);
    const files = await this.fs.stat(spec.files.map((f) => this.path(id, f.name)));
    const marker = await this.fs.readText(this.path(id, MARKER)).catch(() => null);
    const whole = spec.files.every((f, i) => files[i]!.size === f.bytes);
    const have = spec.files.reduce((n, f, i) => n + (files[i]!.size === f.bytes ? f.bytes : Math.max(0, files[i]!.part)), 0);
    const used = await this.fs.usage(this.dir(id)).catch(() => 0);
    const ready = whole && marker === voiceModelMarker(spec);
    const prev = this.states.get(id);
    this.set(id, { phase: ready ? 'ready' : prev?.phase === 'error' ? 'error' : 'missing', have: ready ? voiceSpecBytes(spec) : have, used, partial: !ready && have > 0 });
    return this.state(id);
  }

  async refreshAll(ids: readonly VoiceModelId[]): Promise<void> {
    for (const id of ids) await this.refresh(id);
  }

  /** bytes still to download */
  left(id: VoiceModelId): number { const s = this.state(id); return Math.max(0, s.total - s.have); }

  downloading(id: VoiceModelId): boolean { const r = this.running.get(id); return !!r && !r.cancelled; }

  /** Downloads what is missing (joins one already running); resolves when it's there or cancelled, rejects with the error code. */
  download(id: VoiceModelId): Promise<void> {
    const running = this.running.get(id);
    if (running && !running.cancelled) return running.promise;
    const r: Running = { cancelled: false, promise: Promise.resolve() };
    this.running.set(id, r);
    const prev = running?.promise.catch(() => undefined) ?? Promise.resolve();
    r.promise = prev.then(() => this.run(id, r)).then(
      () => { if (this.running.get(id) === r) this.running.delete(id); },
      (e: unknown) => {
        if (this.running.get(id) === r) this.running.delete(id);
        if (r.cancelled) { this.set(id, { phase: 'missing', partial: this.state(id).have > 0 }); return; }
        const code = errorCode(e);
        this.set(id, { phase: 'error', error: code });
        throw Object.assign(new Error(code), { code });
      },
    );
    return r.promise;
  }

  private async run(id: VoiceModelId, r: Running): Promise<void> {
    const spec = this.spec(id);
    const total = voiceSpecBytes(spec);
    await this.fs.remove(this.path(id, MARKER));
    const stats = await this.fs.stat(spec.files.map((f) => this.path(id, f.name)));
    let done = 0;
    const partOf = new Map<number, number>();
    spec.files.forEach((f, i) => { const s = stats[i]!; partOf.set(i, s.size === f.bytes ? f.bytes : Math.max(0, s.part)); });
    const shown = () => done + [...partOf.values()].reduce((n, v) => n + v, 0);
    this.set(id, { phase: 'downloading', error: undefined, total, have: shown(), partial: false });
    for (let i = 0; i < spec.files.length; i++) {
      if (r.cancelled) throw new Error('cancelled');
      const f = spec.files[i]!;
      const dest = this.path(id, f.name);
      partOf.delete(i);
      // there under its own name: checked once, hashed again as the desktop does before trusting it
      if (stats[i]!.size === f.bytes && (await this.fs.sha256(dest).catch(() => '')) === f.sha256) {
        done += f.bytes;
        this.set(id, { have: shown() });
        continue;
      }
      if (stats[i]!.size >= 0) await this.fs.remove(dest);
      await this.fs.download({ id, url: voiceFileUrl(spec, f), dest, bytes: f.bytes, sha256: f.sha256 }, (have) => {
        if (!r.cancelled) this.set(id, { have: done + have + [...partOf.values()].reduce((n, v) => n + v, 0) });
      });
      done += f.bytes;
      this.set(id, { have: shown() });
    }
    await this.fs.writeText(this.path(id, MARKER), voiceModelMarker(spec));
    const used = await this.fs.usage(this.dir(id)).catch(() => total);
    this.set(id, { phase: 'ready', have: total, used, partial: false });
  }

  cancel(id: VoiceModelId): void {
    const r = this.running.get(id);
    if (!r || r.cancelled) return;
    r.cancelled = true;
    this.fs.cancel(id);
    this.set(id, { phase: 'missing', partial: true });
  }

  /** Deletes the model's folder (and any part of it); refuses while it downloads. */
  async remove(id: VoiceModelId): Promise<void> {
    if (this.downloading(id)) throw Object.assign(new Error('downloading'), { code: 'downloading' });
    await this.fs.remove(this.dir(id));
    this.states.delete(id);
    this.set(id, { phase: 'missing', have: 0, used: 0, partial: false, error: undefined });
  }

  /** what every model takes on the phone */
  usedBytes(ids: readonly VoiceModelId[]): number { return ids.reduce((n, id) => n + this.state(id).used, 0); }
}
