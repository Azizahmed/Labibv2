/**
 * What the voice host process does (`src/main/voiceHost.ts` wires it to its IPC channel): runs sherpa-onnx's N-API
 * addon on requests from the app, one at a time, and answers every request, failures included, as a message with the
 * request's id. LABIB: it hears with Cohere Transcribe alone; AppuBot's other models, and its voices, are gone.
 *
 * Pure apart from loading the addon (`loadAddon`, injected in tests), and self-contained: the host bundle carries no
 * app code but this, so nothing here imports beyond node:*.
 */
import { availableParallelism } from 'node:os';
import { join } from 'node:path';

export type HostRequest =
  | { id: number; type: 'transcribe'; addonPath: string; modelDir: string; language: string; pcm16: Int16Array }
  | { id: number; type: 'warm'; addonPath: string; modelDir: string; language: string };

export type HostErrorCode = 'runtime-unavailable' | 'model-load-failed' | 'inference-failed';
export type HostResponse =
  | { id: number; text: string }
  | { id: number; ok: true }
  | { id: number; error: HostErrorCode; detail: string };

/** The part of the sherpa-onnx 2.0 addon used here (its exports, as `process.dlopen` gives them). */
export interface SherpaAddon {
  createOfflineRecognizerAsync(config: unknown): Promise<unknown>;
  offlineRecognizerSetConfig(rec: unknown, config: unknown): void;
  createOfflineStream(rec: unknown): unknown;
  acceptWaveformOffline(stream: unknown, wave: { samples: Float32Array; sampleRate: number }): void;
  decodeOfflineStreamAsync(rec: unknown, stream: unknown): Promise<unknown>;
  getOfflineStreamResultAsJson(stream: unknown): string;
}

/** what the recognizer hears at */
export const STT_RATE = 16_000;
/** the longest piece Cohere Transcribe reads in one pass… */
export const LONG_PART_SEC = 25;
/** …each cut at the quietest point of its last seconds */
export const LOOK_SEC = 3;
/**
 * LABIB: Cohere Transcribe stops early on its own: Arabic came back without its last word or two in half of FLEURS'
 * sentences (2026-11-29, Cohere Transcribe Arabic: 10.3% words wrong, 3.3% with this). Each part gets silence after
 * it, `COHERE_PAD_RATIO` times its length (at least `COHERE_PAD_SEC`), a part and its silence at most `COHERE_MAX_SEC`.
 */
export const COHERE_PAD_RATIO = 0.5;
export const COHERE_PAD_SEC = 0.5;
export const COHERE_MAX_SEC = 35;

/** the silence after a part of `n` samples */
export function coherePad(n: number, rate = STT_RATE): number {
  const max = Math.max(0, Math.floor(COHERE_MAX_SEC * rate) - n);
  return Math.min(max, Math.max(Math.round(COHERE_PAD_SEC * rate), Math.round(n * COHERE_PAD_RATIO)));
}

export function dlopenAddon(path: string): SherpaAddon {
  const m = { exports: {} as SherpaAddon };
  process.dlopen(m, path);
  return m.exports;
}

class HostError extends Error {
  constructor(public code: HostErrorCode, detail: string) { super(detail); }
}
const msgOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));
/** runs `fn`, failing as `code` unless it already failed as a HostError */
async function as<T>(code: HostErrorCode, fn: () => T | Promise<T>): Promise<T> {
  try { return await fn(); } catch (e) { throw e instanceof HostError ? e : new HostError(code, msgOf(e)); }
}

/**
 * Where to cut `n` samples at `rate` into parts of at most `maxSec`: each cut is the middle of the quietest 20 ms
 * window in the last `lookSec` of its part. Returns the part boundaries (start of each part after the first).
 */
export function quietCuts(samples: ArrayLike<number>, rate: number, maxSec = LONG_PART_SEC, lookSec = LOOK_SEC): number[] {
  const max = Math.floor(maxSec * rate);
  const look = Math.floor(lookSec * rate);
  const win = Math.max(1, Math.floor(rate / 50));
  const cuts: number[] = [];
  let start = 0;
  while (samples.length - start > max) {
    const end = start + max;
    let best = end;
    let bestEnergy = Infinity;
    for (let w = end - look; w + win <= end; w += win) {
      let e = 0;
      for (let i = w; i < w + win; i++) e += samples[i]! * samples[i]!;
      if (e < bestEnergy) { bestEnergy = e; best = w + (win >> 1); }
    }
    cuts.push(best);
    start = best;
  }
  return cuts;
}

export interface VoiceHostCoreOptions {
  /** default: `process.dlopen` */
  loadAddon?: (path: string) => SherpaAddon;
  numThreads?: number;
}

export class VoiceHostCore {
  private addons = new Map<string, SherpaAddon>();
  private loaded: { dir: string; handle: unknown; language: string } | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private loadAddon: (path: string) => SherpaAddon;
  private threads: number;

  constructor(o: VoiceHostCoreOptions = {}) {
    this.loadAddon = o.loadAddon ?? dlopenAddon;
    this.threads = o.numThreads ?? Math.max(1, Math.min(4, availableParallelism()));
  }

  /** answers one request; requests run one after another in the order they came */
  handle(req: HostRequest): Promise<HostResponse> {
    const run = this.queue.then(() => this.run(req));
    this.queue = run.catch(() => undefined);
    return run;
  }

  private async run(req: HostRequest): Promise<HostResponse> {
    try {
      const addon = this.addon(req.addonPath);
      if (req.type === 'transcribe') return { id: req.id, text: await this.transcribe(addon, req) };
      if (req.type === 'warm') {
        await this.recognizer(addon, req.modelDir, req.language);
        return { id: req.id, ok: true };
      }
      throw new HostError('inference-failed', `unknown request ${(req as { type?: string }).type}`);
    } catch (e) {
      return e instanceof HostError
        ? { id: req.id, error: e.code, detail: e.message }
        : { id: req.id, error: 'inference-failed', detail: msgOf(e) };
    }
  }

  private addon(path: string): SherpaAddon {
    let a = this.addons.get(path);
    if (!a) {
      try { a = this.loadAddon(path); } catch (e) { throw new HostError('runtime-unavailable', msgOf(e)); }
      this.addons.set(path, a);
    }
    return a;
  }

  /** the weights are in the `.data` file beside each `.onnx`, found by onnxruntime */
  private sttConfig(dir: string, language: string): unknown {
    return {
      featConfig: { sampleRate: STT_RATE, featureDim: 80 },
      modelConfig: {
        cohereTranscribe: { encoder: join(dir, 'encoder.onnx'), decoder: join(dir, 'decoder.onnx'), language: language || 'en', usePunct: 1, useItn: 1 },
        tokens: join(dir, 'tokens.txt'),
        numThreads: this.threads, provider: 'cpu', debug: 0,
      },
    };
  }

  /** the recognizer for this model, loading it when it isn't the current one; another language only needs its config */
  private async recognizer(addon: SherpaAddon, dir: string, language: string): Promise<unknown> {
    const cur = this.loaded;
    if (cur?.dir === dir) {
      if (cur.language !== language) {
        await as('model-load-failed', () => addon.offlineRecognizerSetConfig(cur.handle, this.sttConfig(dir, language)));
        cur.language = language;
      }
      return cur.handle;
    }
    this.loaded = null;
    const handle = await as('model-load-failed', () => addon.createOfflineRecognizerAsync(this.sttConfig(dir, language)));
    this.loaded = { dir, handle, language };
    return handle;
  }

  private async transcribe(addon: SherpaAddon, req: Extract<HostRequest, { type: 'transcribe' }>): Promise<string> {
    const rec = await this.recognizer(addon, req.modelDir, req.language);
    const samples = toFloat(req.pcm16);
    if (!samples.length) return '';
    const texts: string[] = [];
    let start = 0;
    for (const cut of [...quietCuts(samples, STT_RATE), samples.length]) {
      const part = new Float32Array(cut - start + coherePad(cut - start));
      part.set(samples.subarray(start, cut));
      start = cut;
      const text = await as('inference-failed', async () => {
        const stream = addon.createOfflineStream(rec);
        addon.acceptWaveformOffline(stream, { samples: part, sampleRate: STT_RATE });
        await addon.decodeOfflineStreamAsync(rec, stream);
        const json = JSON.parse(addon.getOfflineStreamResultAsJson(stream)) as { text?: unknown };
        return typeof json.text === 'string' ? cleanText(json.text) : '';
      });
      if (text) texts.push(text);
    }
    return texts.join(' ');
  }
}

/** A model's text as words: without its tags (`<|en|>`) or an unknown word's `<unk>`. */
export function cleanText(text: string): string {
  return text.replace(/<\|[^|>]*\|>/g, ' ').replace(/<unk>/gi, ' ').replace(/\s+/g, ' ').trim();
}

function toFloat(s: Int16Array): Float32Array {
  const out = new Float32Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s[i]! / 32768;
  return out;
}
