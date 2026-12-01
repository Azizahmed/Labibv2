// Silero VAD v5 (MIT, snakers4/silero-vad; the .onnx as @ricky0123/vad-web ships it) on onnxruntime-web's wasm build,
// single-threaded (no SharedArrayBuffer), in this window. Model and wasm are bundled as the app's own files and read
// LABIB: the VAD's memory is released when a call ends
// from there (no fetch leaves the computer), loaded on demand when voice mode opens and released after voice mode ends.
// Frames are 512 samples at 16 kHz with the previous frame's last 64 in front and the LSTM state carried, as
// silero-vad's own `OnnxWrapper` does. About 0.15 ms a frame.
import type { InferenceSession, Tensor } from 'onnxruntime-web';
import modelUrl from './silero_vad_v5.onnx?url';
import wasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url';
import { VAD_FRAME, type VadModel } from './vad';

const CONTEXT = 64;
const RATE = 16_000;

// LABIB: the VAD's memory is released when a call ends
/** Grace period after voice mode ends before releasing the cached Silero VAD WASM session. */
export const VAD_RELEASE_MS = 15_000;

// LABIB: the VAD's memory is released when a call ends
interface LoadedVad {
  create: () => VadModel;
  dispose: () => Promise<void>;
}

interface LoadEntry {
  promise: Promise<LoadedVad>;
  markReleased: () => void;
}

let loading: LoadEntry | null = null;
let releasing: Promise<void> = Promise.resolve();
let releaseTimer: ReturnType<typeof setTimeout> | null = null;

function cancelScheduledRelease(): void {
  if (releaseTimer !== null) {
    clearTimeout(releaseTimer);
    releaseTimer = null;
  }
}

function ensureLoading(): Promise<LoadedVad> {
  cancelScheduledRelease();
  if (!loading) {
    let released = false;
    const prevRelease = releasing;
    const promise: Promise<LoadedVad> = load(prevRelease, () => released).catch((e: unknown) => {
      if (loading?.promise === promise) loading = null;
      throw e;
    });
    loading = { promise, markReleased: () => { released = true; } };
  }
  return loading.promise;
}

/** A new Silero stream (each has its own state); the runtime and model load on demand. */
export async function loadVad(): Promise<VadModel> {
  // LABIB: the VAD's memory is released when a call ends
  return (await ensureLoading()).create();
}

/** Starts loading the runtime and model now (voice mode opening), so the mic has them when it opens. */
export function preloadVad(): void {
  // LABIB: the VAD's memory is released when a call ends
  ensureLoading().catch(() => undefined);
}

/**
 * Releases the cached Silero VAD ONNX session and tensor references once any queued inference settles.
 * Safe to call concurrently with `loadVad()` / `preloadVad()`: a newer load starts cleanly and is never wiped.
 */
export function releaseVad(): Promise<void> {
  cancelScheduledRelease();
  const target = loading;
  if (!target) return releasing;
  loading = null;
  target.markReleased();
  const run = releasing.then(async () => {
    let runtime: LoadedVad | null = null;
    try {
      runtime = await target.promise;
    } catch {
      return;
    }
    await runtime.dispose();
  });
  releasing = run;
  return run;
}

/** Schedules releasing the cached VAD session after `delayMs`; cancelled if `loadVad` or `preloadVad` is called first. */
export function scheduleReleaseVad(delayMs = VAD_RELEASE_MS): void {
  cancelScheduledRelease();
  if (!loading) return;
  releaseTimer = setTimeout(() => {
    releaseTimer = null;
    void releaseVad();
  }, delayMs);
}

/** A file of the app's own (fetch, else XHR where a file:// page can't fetch). */
async function bytes(url: string): Promise<ArrayBuffer> {
  try {
    const res = await fetch(url);
    if (res.ok) return await res.arrayBuffer();
  } catch { /* try XHR */ }
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open('GET', url);
    x.responseType = 'arraybuffer';
    x.onload = () => (x.response instanceof ArrayBuffer && x.response.byteLength ? resolve(x.response) : reject(new Error(`couldn’t read ${url}`)));
    x.onerror = () => reject(new Error(`couldn’t read ${url}`));
    x.send();
  });
}

// LABIB: the VAD's memory is released when a call ends
async function load(prevRelease: Promise<void>, isReleased: () => boolean): Promise<LoadedVad> {
  const [ort, wasm, model] = await Promise.all([import('onnxruntime-web/wasm'), bytes(wasmUrl), bytes(modelUrl), prevRelease]);
  if (isReleased()) {
    return {
      create: () => ({
        prob: () => Promise.reject(new Error('VAD session released')),
        reset: () => undefined,
      }),
      dispose: async () => undefined,
    };
  }
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.proxy = false;
  ort.env.wasm.wasmBinary = wasm;
  ort.env.logLevel = 'error';
  // LABIB: the VAD's memory is released when a call ends
  let session: InferenceSession | null = null;
  try {
    session = await ort.InferenceSession.create(new Uint8Array(model), { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
  } finally {
    // ORT only reads wasmBinary once during WASM initialization; drop our reference so the 14 MB ArrayBuffer can be GC'd.
    if (ort.env.wasm.wasmBinary === wasm) ort.env.wasm.wasmBinary = undefined;
  }
  let sr: Tensor | null = new ort.Tensor('int64', BigInt64Array.from([BigInt(RATE)]), []);
  const zero = () => new ort.Tensor('float32', new Float32Array(2 * 128), [2, 1, 128]);
  // one session for every stream: runs never overlap (each stream runs its frames one at a time, one stream at a time)
  let queue: Promise<unknown> = Promise.resolve();
  const run = (feeds: InferenceSession.FeedsType) => {
    // LABIB: the VAD's memory is released when a call ends
    if (isReleased() || !session) return Promise.reject(new Error('VAD session released'));
    const p = queue.then(() => {
      if (isReleased() || !session) throw new Error('VAD session released');
      return session.run(feeds);
    });
    queue = p.catch(() => undefined);
    return p;
  };
  // LABIB: the VAD's memory is released when a call ends
  let disposing: Promise<void> | null = null;
  const dispose = (): Promise<void> => {
    if (disposing) return disposing;
    disposing = (async () => {
      await queue.catch(() => undefined);
      const activeSession = session;
      session = null;
      const sampleRate = sr;
      sr = null;
      try { sampleRate?.dispose?.(); } catch { /* ignore */ }
      try { await activeSession?.release(); } catch { /* ignore */ }
    })();
    return disposing;
  };
  return {
    create: () => {
      let state: Tensor | null = zero();
      let context = new Float32Array(CONTEXT);
      return {
        async prob(frame) {
          if (frame.length !== VAD_FRAME) throw new Error(`a VAD frame is ${VAD_FRAME} samples`);
          if (isReleased() || !sr) {
            state = null;
            throw new Error('VAD session released');
          }
          const input = new Float32Array(CONTEXT + VAD_FRAME);
          input.set(context);
          input.set(frame, CONTEXT);
          context = frame.slice(VAD_FRAME - CONTEXT);
          const currentState = state ?? zero();
          const out = await run({ input: new ort.Tensor('float32', input, [1, input.length]), state: currentState, sr });
          state = isReleased() ? null : (out.stateN ?? null);
          const p = out.output?.data[0];
          if (typeof p !== 'number') throw new Error('no output from the VAD');
          return p;
        },
        reset() {
          state = isReleased() ? null : zero();
          context = new Float32Array(CONTEXT);
        },
      };
    },
    dispose,
  };
}
