import { describe, expect, test, vi } from 'vitest';
import { KEEP_ALIVE_MS, LIVE_CHUNK_SAMPLES, LiveCall, type LiveCallDeps, type LiveCallState, type LiveEvent } from './liveCall';

function makeHarness(overrides: Partial<LiveCallDeps> = {}) {
  let state: LiveCallState | null = null;
  let onLive: ((e: LiveEvent) => void) | null = null;
  let onMic: ((c: { pcm: Int16Array; db: number }) => void) | null = null;
  let onAudio: ((e: { state: 'start' | 'level' | 'idle'; db: number }) => void) | null = null;
  let keepAliveFn: (() => void) | null = null;
  let keepAliveId = 0;

  const liveAudio = vi.fn<LiveCallDeps['liveAudio']>(async () => {});
  const liveStop = vi.fn<LiveCallDeps['liveStop']>(() => {});
  const enqueueAudio = vi.fn<LiveCallDeps['enqueueAudio']>(() => {});
  const flushAudio = vi.fn<LiveCallDeps['flushAudio']>(() => {});
  const closeMic = vi.fn<LiveCallDeps['closeMic']>(() => {});
  const onFallback = vi.fn<LiveCallDeps['onFallback']>(() => {});
  const onThread = vi.fn<NonNullable<LiveCallDeps['onThread']>>(() => {});
  const liveStart = vi.fn<LiveCallDeps['liveStart']>(async () => ({ sessionId: 'sess_1', threadId: 'th_voice' }));

  const deps: LiveCallDeps = {
    connected: () => true,
    askMic: async () => 'granted',
    warmThread: vi.fn(),
    language: () => 'ar',
    liveStart,
    liveAudio,
    liveStop,
    onLiveEvent: (fn) => {
      onLive = fn;
      return () => { onLive = null; };
    },
    openMic: async (fn) => { onMic = fn; },
    closeMic,
    encodePcm: (pcm) => `b64:${pcm.length}`,
    enqueueAudio,
    flushAudio,
    onAudioState: (fn) => {
      onAudio = fn;
      return () => { onAudio = null; };
    },
    setInterval: (fn, ms) => {
      expect(ms).toBe(KEEP_ALIVE_MS);
      keepAliveFn = fn;
      return (++keepAliveId) as unknown as ReturnType<typeof setInterval>;
    },
    clearInterval: () => { keepAliveFn = null; },
    onState: (s) => { state = s; },
    onFallback,
    onThread,
    ...overrides,
  };

  return {
    deps,
    state: () => state!,
    emitLive: (e: LiveEvent) => onLive?.(e),
    emitMic: (samples: number, db = -20) => onMic?.({ pcm: new Int16Array(samples), db }),
    emitAudio: (s: 'start' | 'level' | 'idle', db = -18) => onAudio?.({ state: s, db }),
    tickKeepAlive: () => keepAliveFn?.(),
    mocks: { liveStart, liveAudio, liveStop, enqueueAudio, flushAudio, closeMic, onFallback, onThread },
  };
}

describe('LiveCall', () => {
  test('starts session, batches 100 ms mic PCM chunks, plays audio stream, and returns to listening', async () => {
    const h = makeHarness();
    const call = new LiveCall(h.deps, 'bot_1', null);
    await call.start();

    expect(h.state().phase).toBe('listening');
    expect(h.state().live).toBe(true);
    expect(h.mocks.onThread).toHaveBeenCalledWith('th_voice');

    // < 1600 samples does not flush yet; crossing 1600 sends batched PCM
    h.emitMic(800);
    expect(h.mocks.liveAudio).not.toHaveBeenCalled();
    h.emitMic(LIVE_CHUNK_SAMPLES - 800);
    expect(h.mocks.liveAudio).toHaveBeenCalledTimes(1);
    expect(h.mocks.liveAudio).toHaveBeenCalledWith({ sessionId: 'sess_1', pcm: `b64:${LIVE_CHUNK_SAMPLES}` });

    // Incoming audio streams directly to native player and updates phase/level
    h.emitLive({ sessionId: 'sess_1', type: 'inputTranscript', text: 'أهلا' });
    expect(h.state().heard).toBe('أهلا');

    h.emitLive({ sessionId: 'sess_1', type: 'outputTranscript', text: 'هلا بك' });
    h.emitLive({ sessionId: 'sess_1', type: 'audio', seq: 0, audio: 'pcm_chunk', sampleRate: 24000 });
    expect(h.mocks.enqueueAudio).toHaveBeenCalledWith('pcm_chunk', 24000);

    h.emitAudio('start', -16);
    expect(h.state().phase).toBe('speaking');
    expect(h.state().said).toBe('هلا بك');
    expect(h.state().speakLevel).toBeGreaterThan(0);

    h.emitAudio('idle', -100);
    expect(h.state().phase).toBe('listening');
    expect(h.state().said).toBe('');
    expect(h.state().speakLevel).toBe(0);

    call.end();
    expect(h.mocks.liveStop).toHaveBeenCalledWith('sess_1');
  });

  test('replays early live events received while voice.live.start is in flight', async () => {
    let finishStart!: (v: { sessionId: string; threadId: string }) => void;
    const h = makeHarness({
      liveStart: () => new Promise((r) => { finishStart = r; }),
    });
    const call = new LiveCall(h.deps, 'bot_1', 'th_1');
    const p = call.start();

    // Yield microtask so askMic + listen complete before emitting early event
    await Promise.resolve();
    h.emitLive({ sessionId: 'sess_2', type: 'outputTranscript', text: 'ready early' });
    h.emitLive({ sessionId: 'sess_2', type: 'audio', seq: 0, audio: 'early_pcm', sampleRate: 24000 });

    finishStart({ sessionId: 'sess_2', threadId: 'th_1' });
    await p;

    expect(h.state().said).toBe('ready early');
    expect(h.mocks.enqueueAudio).toHaveBeenCalledWith('early_pcm', 24000);
  });

  test('handles server interruption and manual Interrupt button by flushing audio', async () => {
    const h = makeHarness();
    const call = new LiveCall(h.deps, 'bot_1', 'th_1');
    await call.start();

    h.emitLive({ sessionId: 'sess_1', type: 'outputTranscript', text: 'long answer' });
    h.emitAudio('start', -20);
    expect(h.state().phase).toBe('speaking');

    // Manual interrupt drops remaining chunks of this turn until turnComplete
    call.interrupt();
    expect(h.mocks.flushAudio).toHaveBeenCalledTimes(1);
    expect(h.state().phase).toBe('listening');
    expect(h.state().said).toBe('');

    h.emitLive({ sessionId: 'sess_1', type: 'audio', seq: 1, audio: 'stale', sampleRate: 24000 });
    expect(h.mocks.enqueueAudio).not.toHaveBeenCalled();

    h.emitLive({ sessionId: 'sess_1', type: 'turnComplete' });
    h.emitLive({ sessionId: 'sess_1', type: 'audio', seq: 2, audio: 'next_turn', sampleRate: 24000 });
    expect(h.mocks.enqueueAudio).toHaveBeenCalledWith('next_turn', 24000);

    // Server interrupted event flushes immediately
    h.emitAudio('start', -15);
    h.emitLive({ sessionId: 'sess_1', type: 'interrupted' });
    expect(h.mocks.flushAudio).toHaveBeenCalledTimes(2);
    expect(h.state().phase).toBe('listening');
  });

  test('tracks agent tool work in thinking phase and sends mute end + keepalive', async () => {
    const h = makeHarness();
    const call = new LiveCall(h.deps, 'bot_1', 'th_1');
    await call.start();

    h.emitLive({ sessionId: 'sess_1', type: 'toolStart', id: 't1', task: 'search' });
    expect(h.state().working).toBe(true);
    expect(h.state().phase).toBe('thinking');

    h.emitLive({ sessionId: 'sess_1', type: 'toolDone', id: 't1', ok: true, cards: 1 });
    expect(h.state().working).toBe(false);
    expect(h.state().phase).toBe('listening');

    call.setMuted(true);
    expect(h.mocks.closeMic).toHaveBeenCalledTimes(1);
    expect(h.mocks.liveAudio).toHaveBeenCalledWith({ sessionId: 'sess_1', pcm: '', end: true });

    h.tickKeepAlive();
    expect(h.mocks.liveAudio).toHaveBeenLastCalledWith({ sessionId: 'sess_1', pcm: '' });
  });

  test('triggers fallback when gateway returns unknown_method, method_not_found, or voice_unavailable and reports first-audio timing', async () => {
    const h1 = makeHarness({
      liveStart: async () => {
        throw Object.assign(new Error('Unknown method'), { code: 'unknown_method' });
      },
    });
    const call1 = new LiveCall(h1.deps, 'bot_1', 'th_1');
    await call1.start();
    expect(call1.alive).toBe(false);
    expect(h1.mocks.onFallback).toHaveBeenCalledWith('unsupported', undefined, 'unknown_method');

    const h1b = makeHarness({
      liveStart: async () => {
        throw Object.assign(new Error('Method not found'), { code: 'method_not_found' });
      },
    });
    const call1b = new LiveCall(h1b.deps, 'bot_1', 'th_1');
    await call1b.start();
    expect(call1b.alive).toBe(false);
    expect(h1b.mocks.onFallback).toHaveBeenCalledWith('unsupported', undefined, 'method_not_found');

    const h2 = makeHarness({
      liveStart: async () => {
        throw Object.assign(new Error('Out of minutes'), { code: 'voice_unavailable', data: { why: 'allowance' } });
      },
    });
    const call2 = new LiveCall(h2.deps, 'bot_1', 'th_1');
    await call2.start();
    expect(call2.alive).toBe(false);
    expect(h2.mocks.onFallback).toHaveBeenCalledWith('unavailable', 'allowance', 'voice_unavailable');

    let nowMs = 1000;
    const timings: number[] = [];
    const h3 = makeHarness({ now: () => nowMs, onTiming: (ms) => timings.push(ms) });
    const call3 = new LiveCall(h3.deps, 'bot_1', 'th_1');
    await call3.start();
    h3.emitMic(400, -18);
    nowMs = 1420;
    h3.emitLive({ sessionId: 'sess_1', type: 'audio', seq: 0, audio: 'pcm_chunk', sampleRate: 24000 });
    expect(timings).toEqual([420]);
    call3.end();
  });
});
