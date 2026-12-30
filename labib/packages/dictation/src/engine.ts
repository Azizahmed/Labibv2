/**
 * TinyASR's C interface (its include/tinyasr.h, version 10) as its WebAssembly build exports it, one model at a time.
 * Runs in a worker (`worker.ts`), and in Node for the tests.
 */
import type { EngineEvent, EngineWord } from './words';

export const RATE = 16_000;
/** TinyASR drops the start of a recording that begins in the middle of a word, and the end of one that stops there (its issue 107): quiet is put around it */
export const QUIET = RATE / 2;
/** the live reading's search: the fastest (1), for a computer that does other things meanwhile */
const LIVE_BEAM = 1;
/** the second reading's search: TinyASR's own default */
const REREAD_BEAM = 4;
const ERR = 512;

interface Exports {
  memory: WebAssembly.Memory;
  tinyasr_alloc(n: number): number;
  tinyasr_dealloc(p: number, n: number): void;
  tinyasr_clock(): number;
  tinyasr_load(asr: number, asrLen: number, vad: number, vadLen: number, err: number, errLen: number): number;
  tinyasr_free(m: number): void;
  tinyasr_session_new(m: number, lang: number, clock: number, beam: number, lowCpu: number, err: number, errLen: number): number;
  tinyasr_session_push(s: number, pcm: number, n: number): number;
  tinyasr_session_finish(s: number): number;
  tinyasr_session_free(s: number): void;
  tinyasr_file_new(m: number, lang: number, beam: number, err: number, errLen: number): number;
  tinyasr_file_push(f: number, pcm: number, n: number): void;
  tinyasr_file_finish(f: number): void;
  tinyasr_file_next(f: number): number;
  tinyasr_file_free(f: number): void;
}

/** One dictation being heard live. */
export interface LiveReading { push(pcm: Int16Array): EngineEvent[]; finish(): EngineEvent[]; free(): void }
/** The second reading: takes the sound as it comes, gives words sentence by sentence. */
export interface SecondReading { push(pcm: Int16Array): EngineWord[]; finish(): EngineWord[]; free(): void }

export class Engine {
  private constructor(private x: Exports, private model: number) {}

  static async load(o: { wasm: BufferSource; model: Uint8Array; vad: Uint8Array }): Promise<Engine> {
    const { instance } = await WebAssembly.instantiate(o.wasm, { env: { now: () => performance.now() / 1000 } });
    const x = instance.exports as unknown as Exports;
    const e = new Engine(x, 0);
    e.model = e.withBytes(o.model, (asr) => e.withBytes(o.vad, (vad) => e.orThrow((err) => x.tinyasr_load(asr, o.model.length, vad, o.vad.length, err, ERR))));
    return e;
  }

  live(code: string): LiveReading {
    const { x } = this;
    const s = this.withText(code, (lang) => this.orThrow((err) => x.tinyasr_session_new(this.model, lang, x.tinyasr_clock(), LIVE_BEAM, 1, err, ERR)));
    return {
      push: (pcm) => this.withPcm(pcm, (p) => this.json<EngineEvent>(x.tinyasr_session_push(s, p, pcm.length))),
      finish: () => this.json<EngineEvent>(x.tinyasr_session_finish(s)),
      free: () => x.tinyasr_session_free(s),
    };
  }

  second(code: string): SecondReading {
    const { x } = this;
    const f = this.withText(code, (lang) => this.orThrow((err) => x.tinyasr_file_new(this.model, lang, REREAD_BEAM, err, ERR)));
    const add = (pcm: Int16Array) => this.withPcm(pcm, (p) => x.tinyasr_file_push(f, p, pcm.length));
    const ready = (): EngineWord[] => {
      const words: EngineWord[] = [];
      for (let p = x.tinyasr_file_next(f); p; p = x.tinyasr_file_next(f)) words.push(...this.json<EngineWord>(p));
      return words;
    };
    add(new Int16Array(QUIET));
    return {
      push: (pcm) => { add(pcm); return ready(); },
      finish: () => { add(new Int16Array(QUIET)); x.tinyasr_file_finish(f); return ready(); },
      free: () => x.tinyasr_file_free(f),
    };
  }

  private get bytes(): Uint8Array { return new Uint8Array(this.x.memory.buffer); }

  private withBytes<T>(b: Uint8Array, use: (p: number) => T): T {
    const p = this.x.tinyasr_alloc(b.length);
    try { this.bytes.set(b, p); return use(p); } finally { this.x.tinyasr_dealloc(p, b.length); }
  }

  private withText<T>(s: string, use: (p: number) => T): T { return this.withBytes(new TextEncoder().encode(`${s}\0`), use); }

  /** samples as the floats the engine reads */
  private withPcm<T>(pcm: Int16Array, use: (p: number) => T): T {
    const p = this.x.tinyasr_alloc(pcm.length * 4);
    try {
      const f = new Float32Array(this.x.memory.buffer, p, pcm.length);
      for (let i = 0; i < pcm.length; i++) f[i] = pcm[i]! / 32768;
      return use(p);
    } finally { this.x.tinyasr_dealloc(p, pcm.length * 4); }
  }

  private read(p: number): string {
    const m = this.bytes;
    let end = p;
    while (m[end]) end++;
    return new TextDecoder().decode(m.slice(p, end));
  }

  private json<T>(p: number): T[] { return p ? (JSON.parse(this.read(p)) as T[]) : []; }

  /** what `make` returns, or the engine's own reason as an error */
  private orThrow(make: (err: number) => number): number {
    const err = this.x.tinyasr_alloc(ERR);
    try {
      this.bytes[err] = 0;
      const p = make(err);
      if (!p) throw new Error(`tinyasr: ${this.read(err) || 'failed'}`);
      return p;
    } finally { this.x.tinyasr_dealloc(err, ERR); }
  }
}
