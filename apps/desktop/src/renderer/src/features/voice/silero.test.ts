import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { VAD_FRAME } from './vad';

interface Deferred<T = void> {
  promise: Promise<T>;
  resolve: (value: T | PromiseLike<T>) => void;
  reject: (reason?: unknown) => void;
}

function deferred<T = void>(): Deferred<T> {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

interface FakeSession {
  id: number;
  run: ReturnType<typeof vi.fn>;
  release: ReturnType<typeof vi.fn>;
}

const mockEnv = {
  wasm: { numThreads: 0, proxy: true, wasmBinary: undefined as ArrayBuffer | undefined },
  logLevel: 'warning',
};

const createdTensors: FakeTensor[] = [];
class FakeTensor {
  dispose = vi.fn();
  constructor(
    public type: string,
    public data: Float32Array | BigInt64Array,
    public dims: number[],
  ) {
    createdTensors.push(this);
  }
}

const createdSessions: FakeSession[] = [];
let createSessionImpl: (model: Uint8Array, opts: unknown) => Promise<FakeSession>;

const createSessionSpy = vi.fn((model: Uint8Array, opts: unknown) => createSessionImpl(model, opts));

vi.mock('onnxruntime-web/wasm', () => ({
  env: mockEnv,
  Tensor: FakeTensor,
  InferenceSession: { create: createSessionSpy },
}));

function makeSession(overrides: Partial<Pick<FakeSession, 'run' | 'release'>> = {}): FakeSession {
  const id = createdSessions.length + 1;
  const session: FakeSession = {
    id,
    run: overrides.run ?? vi.fn(async () => ({
      output: new FakeTensor('float32', new Float32Array([0.75]), [1, 1]),
      stateN: new FakeTensor('float32', new Float32Array(2 * 128), [2, 1, 128]),
    })),
    release: overrides.release ?? vi.fn(async () => undefined),
  };
  createdSessions.push(session);
  return session;
}

const frame = () => new Float32Array(VAD_FRAME).fill(0.1);

let silero: typeof import('./silero');

beforeEach(async () => {
  vi.resetModules();
  vi.useRealTimers();
  createdSessions.length = 0;
  createdTensors.length = 0;
  mockEnv.wasm.wasmBinary = undefined;
  createSessionSpy.mockClear();
  createSessionImpl = async () => makeSession();
  vi.stubGlobal('fetch', vi.fn(async () => ({
    ok: true,
    arrayBuffer: async () => new ArrayBuffer(16),
  })));
  silero = await import('./silero');
});

afterEach(async () => {
  await silero.releaseVad();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('silero VAD lifecycle', () => {
  it('loads, runs inference, releases the ONNX session and tensors, and reloads cleanly', async () => {
    const model1 = await silero.loadVad();
    // wasmBinary is cleared as soon as InferenceSession.create finishes so the 14 MB buffer can be GC'd
    expect(mockEnv.wasm.wasmBinary).toBeUndefined();
    expect(createdSessions).toHaveLength(1);

    const srTensor = createdTensors.find((t) => t.type === 'int64');
    expect(srTensor).toBeDefined();

    await expect(model1.prob(frame())).resolves.toBeCloseTo(0.75);
    expect(createdSessions[0]!.run).toHaveBeenCalledTimes(1);

    await silero.releaseVad();
    expect(createdSessions[0]!.release).toHaveBeenCalledTimes(1);
    expect(srTensor!.dispose).toHaveBeenCalledTimes(1);

    // Calling prob() on a released stream rejects without touching the released session
    await expect(model1.prob(frame())).rejects.toThrow(/released/i);
    expect(createdSessions[0]!.run).toHaveBeenCalledTimes(1);

    // Next loadVad() creates a fresh session cleanly
    const model2 = await silero.loadVad();
    expect(createdSessions).toHaveLength(2);
    await expect(model2.prob(frame())).resolves.toBeCloseTo(0.75);
    expect(createdSessions[1]!.run).toHaveBeenCalledTimes(1);
  });

  it('waits for an in-flight inference to settle before calling session.release()', async () => {
    const firstRun = deferred<{ output: FakeTensor; stateN: FakeTensor }>();
    const runStarted = deferred<void>();
    const order: string[] = [];

    createSessionImpl = async () => makeSession({
      run: vi.fn(() => {
        order.push('run-start');
        runStarted.resolve();
        return firstRun.promise.then((res) => {
          order.push('run-end');
          return res;
        });
      }),
      release: vi.fn(async () => {
        order.push('release');
      }),
    });

    try {
      const model = await silero.loadVad();
      const p1 = model.prob(frame());
      const p2 = model.prob(frame());
      await runStarted.promise;
      expect(order).toEqual(['run-start']);

      const rel = silero.releaseVad();
      // Give releaseVad a turn to reach the queue barrier; release must not run yet
      await new Promise((r) => setTimeout(r, 0));
      expect(createdSessions[0]!.release).not.toHaveBeenCalled();

      firstRun.resolve({
        output: new FakeTensor('float32', new Float32Array([0.6]), [1, 1]),
        stateN: new FakeTensor('float32', new Float32Array(2 * 128), [2, 1, 128]),
      });

      await expect(p1).resolves.toBeCloseTo(0.6);
      await expect(p2).rejects.toThrow(/released/i);
      await rel;

      expect(order).toEqual(['run-start', 'run-end', 'release']);
      expect(createdSessions[0]!.run).toHaveBeenCalledTimes(1);
      expect(createdSessions[0]!.release).toHaveBeenCalledTimes(1);
    } finally {
      firstRun.resolve({
        output: new FakeTensor('float32', new Float32Array([0.6]), [1, 1]),
        stateN: new FakeTensor('float32', new Float32Array(2 * 128), [2, 1, 128]),
      });
    }
  });

  it('handles loadVad() called while releaseVad() is still releasing without race conditions', async () => {
    const releaseStarted = deferred<void>();
    const releaseGate = deferred<void>();
    const events: string[] = [];

    createSessionImpl = async () => {
      const idx = createdSessions.length + 1;
      events.push(`create-${idx}`);
      return makeSession({
        release: vi.fn(async () => {
          events.push(`release-${idx}-start`);
          if (idx === 1) {
            releaseStarted.resolve();
            await releaseGate.promise;
          }
          events.push(`release-${idx}-end`);
        }),
      });
    };

    try {
      await silero.loadVad();
      const releasing = silero.releaseVad();
      await releaseStarted.promise;
      expect(events).toEqual(['create-1', 'release-1-start']);

      // Start a fresh load while session 1 is still releasing
      const reloading = silero.loadVad();
      await new Promise((r) => setTimeout(r, 0));
      // Session 2 must wait for session 1's release to finish before creating
      expect(createdSessions).toHaveLength(1);

      releaseGate.resolve();
      await releasing;
      const model2 = await reloading;

      expect(events).toEqual(['create-1', 'release-1-start', 'release-1-end', 'create-2']);
      await expect(model2.prob(frame())).resolves.toBeCloseTo(0.75);

      // Calling loadVad() again reuses session 2 (releaseVad did NOT wipe the newer load)
      const model2b = await silero.loadVad();
      expect(createdSessions).toHaveLength(2);
      await expect(model2b.prob(frame())).resolves.toBeCloseTo(0.75);
    } finally {
      releaseGate.resolve();
    }
  });

  it('skips creating a session if releaseVad() is called while bytes are still loading', async () => {
    const fetchGate = deferred<ArrayBuffer>();
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      arrayBuffer: () => fetchGate.promise,
    })));

    try {
      silero.preloadVad();
      const rel = silero.releaseVad();
      fetchGate.resolve(new ArrayBuffer(16));
      await rel;

      expect(createSessionSpy).not.toHaveBeenCalled();

      // Subsequent load succeeds normally
      const model = await silero.loadVad();
      expect(createSessionSpy).toHaveBeenCalledTimes(1);
      await expect(model.prob(frame())).resolves.toBeCloseTo(0.75);
    } finally {
      fetchGate.resolve(new ArrayBuffer(16));
    }
  });

  it('releases the session if releaseVad() is called while InferenceSession.create is in flight', async () => {
    const createStarted = deferred<void>();
    const createGate = deferred<FakeSession>();
    let first = true;
    let createResolved = false;
    createSessionImpl = async () => {
      if (first) {
        first = false;
        createStarted.resolve();
        return createGate.promise;
      }
      return makeSession();
    };

    try {
      const load1 = silero.loadVad();
      await createStarted.promise;
      expect(createSessionSpy).toHaveBeenCalledTimes(1);

      const rel = silero.releaseVad();
      // Start a fresh load while the first create + release is pending
      const load2 = silero.loadVad();

      const session1 = makeSession();
      createResolved = true;
      createGate.resolve(session1);

      await load1;
      await rel;
      const model2 = await load2;

      expect(session1.release).toHaveBeenCalledTimes(1);
      expect(createdSessions).toHaveLength(2);
      expect(createdSessions[1]!.release).not.toHaveBeenCalled();
      await expect(model2.prob(frame())).resolves.toBeCloseTo(0.75);
    } finally {
      if (!createResolved) createGate.resolve(makeSession());
    }
  });

  it('tolerates session.release() throwing and still reloads cleanly', async () => {
    createSessionImpl = async () => makeSession({
      release: vi.fn(async () => { throw new Error('ort release boom'); }),
    });

    await silero.loadVad();
    await expect(silero.releaseVad()).resolves.toBeUndefined();

    createSessionImpl = async () => makeSession();
    const model = await silero.loadVad();
    expect(createdSessions).toHaveLength(2);
    await expect(model.prob(frame())).resolves.toBeCloseTo(0.75);
  });

  it('scheduleReleaseVad releases after the grace period and is cancelled by preloadVad/loadVad', async () => {
    vi.useFakeTimers();

    await silero.loadVad();
    expect(createdSessions).toHaveLength(1);

    // Schedule release, then cancel via preloadVad before grace expires
    silero.scheduleReleaseVad(15_000);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(createdSessions[0]!.release).not.toHaveBeenCalled();

    silero.preloadVad();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(createdSessions[0]!.release).not.toHaveBeenCalled();
    expect(createdSessions).toHaveLength(1);

    // Schedule release again and let it fire
    silero.scheduleReleaseVad(15_000);
    await vi.advanceTimersByTimeAsync(14_999);
    expect(createdSessions[0]!.release).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    expect(createdSessions[0]!.release).toHaveBeenCalledTimes(1);
  });
});
