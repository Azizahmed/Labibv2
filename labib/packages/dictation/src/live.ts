/**
 * Live dictation as the window uses it: `startDictation` takes the microphone's sound (16 kHz, 16-bit) and says the
 * words heard so far each time they change; `finish` gives the text to keep. Sound given before the model is here
 * waits for it, so the person can talk while it downloads. The workers, and the memory they hold (about 120 MB each),
 * go a minute after the last dictation.
 */
import type { FromEar, ToEar, EarRole } from './ear';
import { packFor } from './packs';
import { finalText } from './words';

export interface WorkerLike { postMessage(m: ToEar): void; terminate(): void; onmessage: ((e: MessageEvent<FromEar>) => void) | null; onerror: ((e: ErrorEvent) => void) | null }

export const RELEASE_MS = 60_000;
/** how long Done waits for the second reading: on a slow computer the live words are kept after it */
export const SECOND_WAIT_MS = 4000;
/** the second reading gets its sound in pieces of a second */
const SECOND_BLOCK = 16_000;

const realWorker = (): WorkerLike => new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }) as unknown as WorkerLike;

/** One worker: what is sent before it has loaded waits here. */
class Helper {
  readonly loaded: Promise<void>;
  onText: (id: number, text: string) => void = () => undefined;
  onProgress: (p: number) => void = () => undefined;
  dead: Error | null = null;
  private w: WorkerLike;
  private waiting: ToEar[] | null = [];
  private asked = new Map<number, { ok: (s: string) => void; no: (e: Error) => void }>();
  private isLoaded!: () => void;
  private isDead!: (e: Error) => void;

  constructor(make: () => WorkerLike) {
    this.loaded = new Promise((ok, no) => { this.isLoaded = ok; this.isDead = no; });
    this.loaded.catch(() => undefined);
    this.w = make();
    this.w.onmessage = (e) => this.hear(e.data);
    this.w.onerror = (e) => this.fail(new Error(e.message || 'the dictation worker stopped'));
  }

  load(role: EarRole, language: string, kept: boolean): void { this.w.postMessage({ type: 'load', role, language, kept }); }

  send(m: ToEar): void { if (this.waiting) this.waiting.push(m); else if (!this.dead) this.w.postMessage(m); }

  finish(id: number): Promise<string> {
    if (this.dead) return Promise.reject(this.dead);
    const p = new Promise<string>((ok, no) => { this.asked.set(id, { ok, no }); });
    this.send({ type: 'finish', id });
    return p;
  }

  end(): void { this.fail(new Error('dictation ended')); }

  private hear(m: FromEar): void {
    if (m.type === 'progress') this.onProgress(m.value);
    else if (m.type === 'loaded') {
      const held = this.waiting ?? [];
      this.waiting = null;
      for (const h of held) this.w.postMessage(h);
      this.isLoaded();
    } else if (m.type === 'text') this.onText(m.id, m.text);
    else if (m.type === 'done') { this.asked.get(m.id)?.ok(m.text); this.asked.delete(m.id); }
    else this.fail(new Error(m.detail));
  }

  private fail(e: Error): void {
    if (this.dead) return;
    this.dead = e;
    this.waiting = null;
    this.w.terminate();
    this.isDead(e);
    for (const a of this.asked.values()) a.no(e);
    this.asked.clear();
  }
}

const inTime = (p: Promise<string | null>, ms: number): Promise<string | null> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([p, new Promise<null>((r) => { timer = setTimeout(() => r(null), ms); })]).finally(() => clearTimeout(timer));
};

export interface Dictation {
  push(pcm: Int16Array): void;
  /** the text to keep; fails when live couldn't hear it (the model didn't download, the worker stopped) */
  finish(): Promise<string>;
  cancel(): void;
}

export interface DictationOptions {
  language: string;
  /** the words so far, each time they change */
  onText(text: string): void;
  /** the model's download, 0 to 1; null once it is ready */
  onProgress?(p: number | null): void;
  /** live can't go on: what is said is only in the recording */
  onFailed?(e: Error): void;
}

interface Pair { language: string; live: Helper; second: Helper }

export class DictationRoom {
  private pair: Pair | null = null;
  private ids = 0;
  private release: ReturnType<typeof setTimeout> | undefined;
  constructor(private make: () => WorkerLike = realWorker, private releaseMs = RELEASE_MS) {}

  /** Gets a language ready (its download, the first time). */
  async prepare(language: string, onProgress: (p: number) => void): Promise<void> {
    const { live } = this.helpers(language);
    live.onProgress = onProgress;
    this.rest();
    try { await live.loaded; } finally { live.onProgress = () => undefined; }
  }

  start(o: DictationOptions): Dictation {
    clearTimeout(this.release);
    const { live, second } = this.helpers(o.language);
    const id = ++this.ids;
    let said = '';
    let over = false;
    let block: Int16Array[] = [];
    let held = 0;
    live.onProgress = (p) => { if (!over) o.onProgress?.(p); };
    live.onText = (of, text) => { if (of === id && !over) { said = text; o.onText(text); } };
    live.loaded.then(() => { if (!over) o.onProgress?.(null); }, (e: Error) => { if (!over) o.onFailed?.(e); });
    live.send({ type: 'start', id });
    second.send({ type: 'start', id });
    const flush = () => {
      if (!held) return;
      const all = new Int16Array(held);
      let at = 0;
      for (const b of block) { all.set(b, at); at += b.length; }
      block = []; held = 0;
      second.send({ type: 'pcm', id, pcm: all });
    };
    return {
      push: (pcm) => {
        if (over) return;
        live.send({ type: 'pcm', id, pcm });
        block.push(pcm); held += pcm.length;
        if (held >= SECOND_BLOCK) flush();
      },
      finish: async () => {
        if (over) throw new Error('this dictation was thrown away'); // nobody would answer
        flush();
        try {
          // the second reading is nearly done by now; the live one is asked for its end only when that one can't be kept
          await live.loaded;
          const reread = await inTime(second.finish(id).catch(() => null), SECOND_WAIT_MS);
          if (reread !== null && reread.trim() && finalText(said, reread) === reread.trim()) { live.send({ type: 'drop', id }); return reread.trim(); }
          return finalText(await live.finish(id), reread);
        } finally { over = true; this.rest(); }
      },
      cancel: () => {
        over = true;
        live.send({ type: 'drop', id });
        second.send({ type: 'drop', id });
        this.rest();
      },
    };
  }

  /** lets the workers go now */
  close(): void {
    clearTimeout(this.release);
    const p = this.pair;
    this.pair = null;
    p?.live.end();
    p?.second.end();
  }

  private rest(): void { clearTimeout(this.release); this.release = setTimeout(() => this.close(), this.releaseMs); }

  private helpers(language: string): Pair {
    if (this.pair && (this.pair.language !== language || this.pair.live.dead)) this.close();
    if (this.pair) return this.pair;
    const live = new Helper(this.make);
    const second = new Helper(this.make);
    live.load('live', language, false);
    // once the live one has downloaded it, from this device
    live.loaded.then(() => second.load('second', language, true), () => second.end());
    this.pair = { language, live, second };
    return this.pair;
  }
}

let room: DictationRoom | null = null;
const theRoom = (): DictationRoom => (room ??= new DictationRoom());

export const startDictation = (o: DictationOptions): Dictation => theRoom().start(o);
export const prepareDictation = (language: string, onProgress: (p: number) => void): Promise<void> => theRoom().prepare(language, onProgress);

/** the smallest module with a 128-bit instruction: tells whether the engine can run here */
const SIMD = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]);
let runs: boolean | undefined;
function engineRuns(): boolean {
  return (runs ??= typeof Worker !== 'undefined' && typeof indexedDB !== 'undefined' && typeof DecompressionStream !== 'undefined' && !!globalThis.crypto?.subtle
    && typeof WebAssembly !== 'undefined' && WebAssembly.validate(SIMD));
}

/** Whether this window can hear a language live. */
export const hearsLive = (language: string): boolean => !!packFor(language) && engineRuns();
