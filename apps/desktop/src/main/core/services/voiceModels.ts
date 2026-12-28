/**
 * The speech model's files: where they come from (pinned Hugging Face revisions, sha256 each), where they go
 * (`<dataDir>/voice-models/<dir>/`) and whether they're there. A model is ready once every file has its size and the
 * `.ok` marker, written after every file's hash checked out, names the same hashes. Downloads stream to `<file>.part`,
 * hashing as they go, and are renamed only once the hash matches, so a file under its own name was checked; a failed
 * or cancelled download keeps the files already checked (the next try skips them after hashing them again) and drops
 * the rest. One download per model at a time: a second call joins the first.
 */
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { VOICE_MODEL_SPECS, voiceFileUrl as fileUrl, voiceModelInfo, voiceModelMarker as markerOf, voiceSpecBytes as specBytes, type VoiceModelFile, type VoiceModelId, type VoiceModelPhase, type VoiceModelSpec } from '@appubot/protocol';
import { errMsg, silentLogger, type Logger } from '../util';

// LABIB: the files of each model (and `specBytes`, `fileUrl`, `markerOf`) moved to @appubot/protocol
// (`voiceModelFiles.ts`), so the phone downloads the same files into the same folders
export { VOICE_MODEL_SPECS, voiceSpecBytes as specBytes, voiceFileUrl as fileUrl, voiceModelMarker as markerOf, type VoiceModelFile, type VoiceModelSpec } from '@appubot/protocol';

export interface ModelState { phase: VoiceModelPhase; progress: number | null; message: string | null }

/** no bytes for this long and the download gives up */
const STALL_MS = 60_000;
/** progress reaches `onChange` at most this often */
const PROGRESS_MS = 250;
const MARKER = '.ok';

interface Running { promise: Promise<void>; abort: AbortController; done: number; total: number; cancelled: boolean }

export interface VoiceModelsOptions {
  /** `<dataDir>/voice-models` */
  root: string;
  /** read at each download, so tests can swap it */
  fetch?: () => typeof fetch;
  log?: Logger;
  /** a model's state moved (progress throttled) */
  onChange?: (id: VoiceModelId) => void;
  /** override the specs (tests: small files) */
  specs?: Partial<Record<VoiceModelId, VoiceModelSpec>>;
}

export class VoiceModelsStore {
  private running = new Map<VoiceModelId, Running>();
  private errors = new Map<VoiceModelId, string>();
  private log: Logger;

  constructor(private o: VoiceModelsOptions) {
    this.log = o.log ?? silentLogger;
  }

  spec(id: VoiceModelId): VoiceModelSpec { return this.o.specs?.[id] ?? VOICE_MODEL_SPECS[id]; }
  dir(id: VoiceModelId): string { return join(this.o.root, this.spec(id).dir); }

  /** every file is there at its size and the marker names their hashes (stats only, no hashing) */
  onDisk(id: VoiceModelId): boolean {
    const spec = this.spec(id);
    const dir = this.dir(id);
    try {
      if (readFileSync(join(dir, MARKER), 'utf8') !== markerOf(spec)) return false;
      return spec.files.every((f) => statSync(join(dir, f.name)).size === f.bytes);
    } catch { return false; }
  }

  state(id: VoiceModelId): ModelState {
    const r = this.running.get(id);
    // cancelled: missing at once, though it takes a moment to wind down
    if (r?.cancelled) return { phase: 'missing', progress: null, message: null };
    if (r) return { phase: 'downloading', progress: r.total ? Math.min(1, r.done / r.total) : 0, message: null };
    const error = this.errors.get(id);
    if (error) return { phase: 'error', progress: null, message: error };
    return this.onDisk(id) ? { phase: 'ready', progress: null, message: null } : { phase: 'missing', progress: null, message: null };
  }

  downloading(id: VoiceModelId): boolean { const r = this.running.get(id); return !!r && !r.cancelled; }

  /** drops the `.part` files a crash left behind */
  sweep(): void {
    for (const id of Object.keys(VOICE_MODEL_SPECS) as VoiceModelId[]) {
      if (this.running.has(id)) continue;
      const dir = this.dir(id);
      try {
        for (const f of readdirSync(dir, { recursive: true, encoding: 'utf8' })) if (f.endsWith('.part')) rmSync(join(dir, f), { force: true });
      } catch { /* no folder yet */ }
    }
  }

  /** downloads what is missing (joins a download already running); rejects with why it failed, resolves on cancel */
  download(id: VoiceModelId): Promise<void> {
    const running = this.running.get(id);
    if (running?.cancelled) return running.promise.then(() => this.download(id));
    if (running) return running.promise;
    if (this.onDisk(id)) return Promise.resolve();
    const spec = this.spec(id);
    const r: Running = { promise: Promise.resolve(), abort: new AbortController(), done: 0, total: specBytes(spec), cancelled: false };
    this.errors.delete(id);
    this.running.set(id, r);
    r.promise = this.run(spec, r).then(
      () => { this.running.delete(id); this.changed(id); },
      (e: unknown) => {
        this.running.delete(id);
        if (!r.cancelled) {
          const msg = downloadError(voiceModelInfo(id).name, e);
          this.errors.set(id, msg);
          this.log.warn(`voice: ${id} download failed`, errMsg(e));
          this.changed(id);
          throw new Error(msg);
        }
        this.changed(id);
      },
    );
    this.changed(id);
    return r.promise;
  }

  cancel(id: VoiceModelId): void {
    const r = this.running.get(id);
    if (!r || r.cancelled) return;
    r.cancelled = true;
    r.abort.abort();
    this.changed(id);
  }

  cancelAll(): void { for (const id of this.running.keys()) this.cancel(id); }

  /** resolves once nothing runs for this model (a cancelled download wound down) */
  settled(id: VoiceModelId): Promise<void> { return this.running.get(id)?.promise.catch(() => undefined) ?? Promise.resolve(); }

  /** deletes the model's folder; refuses while it downloads */
  remove(id: VoiceModelId): void {
    if (this.running.has(id)) throw new Error('It is downloading: cancel the download first.');
    rmSync(this.dir(id), { recursive: true, force: true });
    this.errors.delete(id);
    this.changed(id);
  }

  private lastProgress = new Map<VoiceModelId, number>();
  private changed(id: VoiceModelId, progress = false): void {
    if (progress) {
      const now = Date.now();
      if (now - (this.lastProgress.get(id) ?? 0) < PROGRESS_MS) return;
      this.lastProgress.set(id, now);
    }
    try { this.o.onChange?.(id); } catch (e) { this.log.warn('voice: change listener failed', errMsg(e)); }
  }

  private async run(spec: VoiceModelSpec, r: Running): Promise<void> {
    const dir = this.dir(spec.id);
    mkdirSync(dir, { recursive: true });
    rmSync(join(dir, MARKER), { force: true });
    for (const f of spec.files) {
      if (r.abort.signal.aborted) throw new Error('cancelled');
      const file = join(dir, f.name);
      mkdirSync(dirname(file), { recursive: true });
      // checked before (a download that stopped later on): hash it again rather than fetch it again
      if (existsSync(file) && statSync(file).size === f.bytes && (await hashFile(file, r.abort.signal)) === f.sha256) {
        r.done += f.bytes;
        this.changed(spec.id, true);
        continue;
      }
      rmSync(file, { force: true });
      await this.fetchFile(spec, f, file, r);
    }
    writeFileSync(join(dir, MARKER), markerOf(spec));
  }

  private async fetchFile(spec: VoiceModelSpec, f: VoiceModelFile, file: string, r: Running): Promise<void> {
    const part = `${file}.part`;
    const start = r.done;
    const stall = new AbortController();
    const signal = AbortSignal.any([r.abort.signal, stall.signal]);
    let timer: NodeJS.Timeout | undefined;
    const arm = () => { clearTimeout(timer); timer = setTimeout(() => stall.abort(new Error('the download stalled')), STALL_MS); timer.unref?.(); };
    try {
      arm();
      const fetchFn = this.o.fetch?.() ?? fetch;
      const res = await fetchFn(fileUrl(spec, f), { signal, redirect: 'follow' });
      if (!res.ok || !res.body) throw new Error(`the server answered ${res.status}`);
      const hash = createHash('sha256');
      let size = 0;
      const meter = new Transform({
        transform: (chunk: Buffer, _enc, done) => {
          size += chunk.length;
          if (size > f.bytes) return done(new Error(`${f.name} is larger than expected`));
          hash.update(chunk);
          r.done = start + size;
          arm();
          this.changed(spec.id, true);
          done(null, chunk);
        },
      });
      await pipeline(Readable.fromWeb(res.body as import('node:stream/web').ReadableStream), meter, createWriteStream(part), { signal });
      if (size !== f.bytes) throw new Error(`${f.name} came incomplete (${size} of ${f.bytes} bytes)`);
      if (hash.digest('hex') !== f.sha256) throw new ChecksumError(f.name);
      renameSync(part, file);
      r.done = start + f.bytes;
    } catch (e) {
      rmSync(part, { force: true });
      if (stall.signal.aborted && !r.abort.signal.aborted) throw stall.signal.reason;
      throw e;
    } finally {
      clearTimeout(timer);
    }
  }
}

// LABIB: the models' file list is shared with the phone
class ChecksumError extends Error {
  constructor(name: string) { super(`${name} doesn't match its checksum`); this.name = 'ChecksumError'; }
}

// LABIB: the models' file list is shared with the phone
async function hashFile(file: string, signal: AbortSignal): Promise<string> {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file, { signal })) hash.update(chunk as Buffer);
  return hash.digest('hex');
}

/** what the user reads when a download fails */
function downloadError(name: string, e: unknown): string {
  const code = (e as { code?: string } | null)?.code;
  if (code === 'ENOSPC') return `There isn't enough free space on this computer for ${name}.`;
  if (e instanceof ChecksumError) return `${name}'s download was damaged on the way. Try again.`;
  const msg = errMsg(e);
  if (/fetch failed|ENOTFOUND|ECONNRESET|ECONNREFUSED|ETIMEDOUT|EAI_AGAIN|network|socket/i.test(msg)) return `Could not download ${name}: check the internet connection and try again.`;
  return `Could not download ${name}: ${msg}.`;
}
