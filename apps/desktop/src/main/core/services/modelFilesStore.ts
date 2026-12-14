/**
 * Generic verified model files store (ported from AppuBot's ModelFilesStore):
 * pinned Hugging Face revisions, sha256 verification per file, `.ok` marker, `.part` atomic download.
 */
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { VoiceModelPhase } from '@appubot/protocol';
import { errMsg, silentLogger, type Logger } from '../util';
import { t } from '../i18n';

export interface ModelFile {
  name: string;
  bytes: number;
  sha256: string;
  from?: string;
}
export interface ModelFilesSpec<Id extends string = string> {
  id: Id;
  dir: string;
  base: string;
  files: ModelFile[];
}

export const specBytes = (spec: ModelFilesSpec): number => spec.files.reduce((n, f) => n + f.bytes, 0);

export interface ModelState { phase: VoiceModelPhase; progress: number | null; message: string | null }

const STALL_MS = 60_000;
const PROGRESS_MS = 250;
const MARKER = '.ok';

interface Running { promise: Promise<void>; abort: AbortController; done: number; total: number; cancelled: boolean }

export interface ModelFilesStoreOptions<Id extends string> {
  root: string;
  fetch?: () => typeof fetch;
  log?: Logger;
  onChange?: (id: Id) => void;
  specs: Record<Id, ModelFilesSpec<Id>>;
  label: (id: Id) => string;
  tag: string;
}

export class ModelFilesStore<Id extends string> {
  private running = new Map<Id, Running>();
  private errors = new Map<Id, string>();
  private log: Logger;
  private lastProgress = new Map<Id, number>();

  constructor(private o: ModelFilesStoreOptions<Id>) {
    this.log = o.log ?? silentLogger;
  }

  spec(id: Id): ModelFilesSpec<Id> { return this.o.specs[id]; }
  dir(id: Id): string { return join(this.o.root, this.spec(id).dir); }

  onDisk(id: Id): boolean {
    const spec = this.spec(id);
    const dir = this.dir(id);
    try {
      if (readFileSync(join(dir, MARKER), 'utf8') !== markerOf(spec)) return false;
      return spec.files.every((f) => statSync(join(dir, f.name)).size === f.bytes);
    } catch { return false; }
  }

  state(id: Id): ModelState {
    const r = this.running.get(id);
    if (r?.cancelled) return { phase: 'missing', progress: null, message: null };
    if (r) return { phase: 'downloading', progress: r.total ? Math.min(1, r.done / r.total) : 0, message: null };
    const error = this.errors.get(id);
    if (error) return { phase: 'error', progress: null, message: error };
    return this.onDisk(id) ? { phase: 'ready', progress: null, message: null } : { phase: 'missing', progress: null, message: null };
  }

  downloading(id: Id): boolean { const r = this.running.get(id); return !!r && !r.cancelled; }

  sweep(): void {
    for (const id of Object.keys(this.o.specs) as Id[]) {
      if (this.running.has(id)) continue;
      const dir = this.dir(id);
      try {
        for (const f of readdirSync(dir, { recursive: true, encoding: 'utf8' })) if (f.endsWith('.part')) rmSync(join(dir, f), { force: true });
      } catch { /* no folder yet */ }
    }
  }

  download(id: Id): Promise<void> {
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
          const msg = downloadError(this.o.label(id), e);
          this.errors.set(id, msg);
          this.log.warn(`${this.o.tag}: ${id} download failed`, errMsg(e));
          this.changed(id);
          throw new Error(msg);
        }
        this.changed(id);
      },
    );
    this.changed(id);
    return r.promise;
  }

  cancel(id: Id): void {
    const r = this.running.get(id);
    if (!r || r.cancelled) return;
    r.cancelled = true;
    r.abort.abort();
    this.changed(id);
  }

  cancelAll(): void { for (const id of this.running.keys()) this.cancel(id); }

  settled(id: Id): Promise<void> { return this.running.get(id)?.promise.catch(() => undefined) ?? Promise.resolve(); }

  remove(id: Id): void {
    if (this.running.has(id)) throw new Error(t('main.voiceModels.downloading'));
    rmSync(this.dir(id), { recursive: true, force: true });
    this.errors.delete(id);
    this.changed(id);
  }

  private changed(id: Id, progress = false): void {
    if (progress) {
      const now = Date.now();
      if (now - (this.lastProgress.get(id) ?? 0) < PROGRESS_MS) return;
      this.lastProgress.set(id, now);
    }
    try { this.o.onChange?.(id); } catch (e) { this.log.warn(`${this.o.tag}: change listener failed`, errMsg(e)); }
  }

  private async run(spec: ModelFilesSpec<Id>, r: Running): Promise<void> {
    const dir = this.dir(spec.id);
    mkdirSync(dir, { recursive: true });
    rmSync(join(dir, MARKER), { force: true });
    for (const f of spec.files) {
      if (r.abort.signal.aborted) throw new Error('cancelled');
      const file = join(dir, f.name);
      mkdirSync(dirname(file), { recursive: true });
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

  private async fetchFile(spec: ModelFilesSpec<Id>, f: ModelFile, file: string, r: Running): Promise<void> {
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

export const fileUrl = (spec: ModelFilesSpec, f: ModelFile): string => spec.base + (f.from ?? f.name).split('/').map(encodeURIComponent).join('/');

class ChecksumError extends Error {
  constructor(name: string) { super(`${name} doesn't match its checksum`); this.name = 'ChecksumError'; }
}

export const markerOf = (spec: ModelFilesSpec): string => JSON.stringify(spec.files.map((f) => [f.name, f.sha256]));

async function hashFile(file: string, signal: AbortSignal): Promise<string> {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file, { signal })) hash.update(chunk as Buffer);
  return hash.digest('hex');
}

function downloadError(name: string, e: unknown): string {
  const code = (e as { code?: string } | null)?.code;
  if (code === 'ENOSPC') return t('main.voiceModels.noSpace', { name });
  if (e instanceof ChecksumError) return t('main.voiceModels.damaged', { name });
  const msg = errMsg(e);
  if (/fetch failed|ENOTFOUND|ECONNRESET|ECONNREFUSED|ETIMEDOUT|EAI_AGAIN|network|socket/i.test(msg)) return t('main.voiceModels.offline', { name });
  return t('main.voiceModels.failed', { name, error: msg });
}
