// LABIB: a live call in the window (item 83): it starts with no speech model downloaded, sends the mic in pieces of a
// tenth of a second, plays the voice's pieces end to end, and drops everything waiting the moment the person talks
// over it. Dictation still hears with the one model on the computer.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

class GatewayError extends Error { constructor(public code: string, message: string, public data?: unknown) { super(message); } }
const calls: { method: string; params: any }[] = [];
let answer: (method: string, params: any) => unknown = () => ({ ok: true });
const rpc = vi.fn((method: string, params?: unknown) => { calls.push({ method, params }); try { return Promise.resolve(answer(method, params)); } catch (e) { return Promise.reject(e); } });
const listeners = new Set<(event: string, payload: unknown) => void>();
const emit = (payload: unknown) => { for (const l of [...listeners]) l('voice.live.event', payload); };
const store: any = { conn: 'connected', voice: { supported: true, models: [{ id: 'cohere-transcribe-2-nano', kind: 'stt', name: 'Cohere', bytes: 688_000_000, phase: 'missing', progress: null, message: null }], busy: { stt: false, tts: false } }, settings: null, voiceMode: { botId: 'bot1', threadId: 'th1' }, voiceAllowance: null };
vi.mock('../../lib/gateway', () => ({
  rpc: (m: string, p?: unknown) => rpc(m, p),
  gateway: () => ({ onAny: (fn: (event: string, payload: unknown) => void) => { listeners.add(fn); return () => listeners.delete(fn); } }),
  errorMessage: (e: unknown) => (e instanceof Error ? e.message : String(e)),
  GatewayError,
}));
vi.mock('../../lib/store', () => ({
  getState: () => store,
  setState: (p: unknown) => { Object.assign(store, typeof p === 'function' ? (p as (s: unknown) => object)(store) : p); },
  isVoiceThread: () => true,
}));
vi.mock('../../lib/i18n', () => ({ t: (key: string) => key }));
vi.mock('./earcons', () => ({ playEarcon: () => undefined }));
vi.mock('./speech', async () => { const { create } = await import('zustand'); return { useReading: create(() => ({ owner: null, text: '', paused: false, level: 0, startedAt: 0 })) }; });

/** the window's audio: a context whose clock the test moves, sources that end when it passes them */
class FakeSource {
  buffer: { duration: number } | null = null;
  onended: (() => void) | null = null;
  startedAt: number | null = null;
  stopped = false;
  connect() {} disconnect() {}
  start(when: number) { this.startedAt = when; ctx.sources.push(this); }
  stop() { this.stopped = true; }
}
const node = () => ({ connect() {}, disconnect() {}, fftSize: 0, gain: { value: 1 } });
const ctx = {
  currentTime: 0,
  destination: node(),
  sources: [] as FakeSource[],
  createBuffer: (_c: number, length: number, rate: number) => ({ duration: length / rate, getChannelData: () => new Float32Array(length) }),
  createBufferSource: () => new FakeSource(),
  createGain: node, createAnalyser: node,
  /** time passes: every source that was due to end by then ends */
  advance(s: number) { this.currentTime += s; for (const src of this.sources) if (!src.stopped && src.onended && src.startedAt! + src.buffer!.duration <= this.currentTime + 1e-9) { const f = src.onended; src.onended = null; f(); } },
};
let onPcm: ((pcm: Int16Array) => void) | null = null;
let micOpened = 0;
vi.mock('./audio', () => ({
  audioContext: () => ctx,
  analyserLevel: () => 0.4,
  openMic: async () => { micOpened++; return { getTracks: () => [] }; },
  closeStream: () => undefined,
  createMeter: () => ({ stop() {} }),
  capturePcm: async (_s: unknown, fn: (pcm: Int16Array) => void) => { onPcm = fn; return { stop() { onPcm = null; } }; },
  toBase64: (pcm: Int16Array) => `pcm:${pcm.length}`,
  fromBase64: (b: string) => new ArrayBuffer(Number(b) * 2),
}));

const { LIVE_CHUNK_SAMPLES, LiveSession } = await import('./liveCall');
const { LIVE_LEAD_S, LivePlayer } = await import('./livePlayer');
const { IDLE, useVoiceState } = await import('./voiceState');
const { offeredModelIds, readiness } = await import('./models');

/** `ms` of the voice at 24 kHz, as the computer sends it */
const voice = (seq: number, ms = 100) => ({ sessionId: 'vlive_1', type: 'audio', seq, audio: String(ms * 24), sampleRate: 24_000 });
const tick = () => new Promise((r) => setTimeout(r, 0));
const of = (method: string) => calls.filter((c) => c.method === method);
let fellBack = 0;
async function call() {
  const s = new LiveSession('bot1', 'th1', () => { fellBack++; });
  await s.start();
  return s;
}

beforeEach(() => {
  calls.length = 0; listeners.clear(); fellBack = 0; micOpened = 0; onPcm = null;
  ctx.currentTime = 0; ctx.sources = [];
  store.conn = 'connected';
  useVoiceState.setState(IDLE);
  answer = (method) => (method === 'voice.live.start' ? { sessionId: 'vlive_1', threadId: 'th1' } : { ok: true });
});
afterEach(() => { vi.useRealTimers(); });

describe('a live call starts with nothing downloaded', () => {
  it('starts with the speech model missing, and never asks for it', async () => {
    // the hearing model is not on this computer: dictation would have to download it
    expect(readiness(store.voice, store.settings, 'dictate').state).toBe('missing');
    const s = await call();
    expect(of('voice.live.start')[0]!.params).toMatchObject({ botId: 'bot1', threadId: 'th1' });
    for (const m of ['voice.prepare', 'voice.models.download', 'voice.transcribe', 'voice.warm', 'voice.speak', 'chat.send']) expect(of(m)).toEqual([]);
    expect(useVoiceState.getState()).toMatchObject({ phase: 'listening', live: true, error: null });
    expect(micOpened).toBe(1);
    s.end();
    expect(of('voice.live.stop')[0]!.params).toEqual({ sessionId: 'vlive_1' });
    // told once, so the agent remembers what was said
    expect(of('threads.callEnded').length).toBe(1);
  });

  it('dictation still hears with the one model on the computer, and only dictation asks for it', () => {
    expect(offeredModelIds('dictate')).toEqual(['cohere-transcribe-2-nano']);
    const src = (f: string) => readFileSync(join(__dirname, f), 'utf8');
    expect(src('Dictation.tsx')).toMatch(/voice\.prepare/);
    expect(src('Dictation.tsx')).toMatch(/readiness\([^)]*'dictate'\)/);
    for (const gone of ['voice.prepare', 'voice.transcribe', 'readiness(', 'askedForVoice']) expect(src('liveCall.ts')).not.toContain(gone);
  });

  it('sends the mic as it comes, a tenth of a second at a time', async () => {
    const s = await call();
    // the tap hands over 50 ms (800 samples) at a time
    onPcm!(new Int16Array(800));
    expect(of('voice.live.audio')).toEqual([]);
    onPcm!(new Int16Array(800));
    onPcm!(new Int16Array(800));
    onPcm!(new Int16Array(800));
    expect(of('voice.live.audio').map((c) => c.params)).toEqual([{ sessionId: 'vlive_1', pcm: `pcm:${LIVE_CHUNK_SAMPLES}` }, { sessionId: 'vlive_1', pcm: `pcm:${LIVE_CHUNK_SAMPLES}` }]);
    // muted: the mic closes and the voice is told it went quiet
    s.setMuted(true);
    expect(onPcm).toBeNull();
    expect(of('voice.live.audio').at(-1)!.params).toEqual({ sessionId: 'vlive_1', pcm: '', end: true });
    s.end();
  });

  it('runs the call turn by turn on a computer from before live calls', async () => {
    answer = (method) => { if (method === 'voice.live.start') throw new GatewayError('unknown_method', 'Unknown method'); return { ok: true }; };
    const s = await call();
    expect(fellBack).toBe(1);
    expect(s.alive).toBe(false);
    expect(micOpened).toBe(0);
  });

  it('says why in one line when the voice can’t be had, and keeps the call screen', async () => {
    for (const why of ['signed_out', 'allowance', 'off', 'unreachable', 'failed']) {
      useVoiceState.setState(IDLE);
      answer = (method) => { if (method === 'voice.live.start') throw new GatewayError('voice_unavailable', 'no', { why }); return { ok: true }; };
      await call();
      expect(useVoiceState.getState()).toMatchObject({ phase: 'error', error: `labib.live.why.${why}` });
    }
    expect(micOpened).toBe(0);
    expect(fellBack).toBe(0);
  });

  it('ends in one line when the minutes run out mid-call', async () => {
    await call();
    emit(voice(0));
    emit({ sessionId: 'vlive_1', type: 'ended', why: 'allowance' });
    expect(useVoiceState.getState()).toMatchObject({ phase: 'error', error: 'labib.live.why.allowance' });
    expect(ctx.sources.every((x) => x.stopped)).toBe(true);
    expect(onPcm).toBeNull();
  });
});

describe('a live call plays the voice as it comes', () => {
  it('sets each piece to start where the one before ends', async () => {
    await call();
    emit({ sessionId: 'vlive_1', type: 'outputTranscript', text: 'أهلًا بك' });
    emit(voice(0)); emit(voice(1)); emit(voice(2, 50));
    expect(ctx.sources.map((x) => [Number(x.startedAt!.toFixed(3)), x.buffer!.duration])).toEqual([[LIVE_LEAD_S, 0.1], [LIVE_LEAD_S + 0.1, 0.1], [LIVE_LEAD_S + 0.2, 0.05]]);
    expect(useVoiceState.getState()).toMatchObject({ phase: 'speaking', said: 'أهلًا بك' });
    // another call's audio is not this one's
    emit({ ...voice(3), sessionId: 'someone-else' });
    expect(ctx.sources.length).toBe(3);
    // it plays out: listening again
    ctx.advance(1);
    expect(useVoiceState.getState()).toMatchObject({ phase: 'listening', said: '' });
  });

  it('drops everything waiting the moment the person talks over it', async () => {
    await call();
    for (let i = 0; i < 20; i++) emit(voice(i));
    ctx.advance(0.25);
    expect(useVoiceState.getState().phase).toBe('speaking');
    emit({ sessionId: 'vlive_1', type: 'interrupted' });
    // every piece still playing or waiting was stopped in the same tick: no timers, no fade
    const live = ctx.sources.filter((x) => x.startedAt! + x.buffer!.duration > ctx.currentTime);
    expect(live.length).toBeGreaterThan(15);
    expect(live.every((x) => x.stopped)).toBe(true);
    expect(useVoiceState.getState()).toMatchObject({ phase: 'listening', said: '' });
    // the next answer starts fresh, right away
    emit(voice(20));
    expect(ctx.sources.at(-1)!.startedAt).toBeCloseTo(ctx.currentTime + LIVE_LEAD_S, 5);
    expect(ctx.sources.at(-1)!.stopped).toBe(false);
  });

  it('the Interrupt button quiets the rest of that answer, and the next one plays', async () => {
    const s = await call();
    emit(voice(0)); emit(voice(1));
    s.interrupt();
    expect(ctx.sources.every((x) => x.stopped)).toBe(true);
    emit(voice(2));
    expect(ctx.sources.length).toBe(2);
    emit({ sessionId: 'vlive_1', type: 'turnComplete' });
    emit(voice(3));
    expect(ctx.sources.length).toBe(3);
    s.end();
  });

  it('shows the agent at work while a task runs, then listens again', async () => {
    await call();
    emit({ sessionId: 'vlive_1', type: 'inputTranscript', text: 'اعرض المصروفات' });
    expect(useVoiceState.getState().heard).toBe('اعرض المصروفات');
    emit({ sessionId: 'vlive_1', type: 'toolStart', id: 'c1', task: 'show expenses' });
    expect(useVoiceState.getState()).toMatchObject({ phase: 'thinking', working: true });
    emit({ sessionId: 'vlive_1', type: 'toolDone', id: 'c1', ok: true, cards: 1 });
    expect(useVoiceState.getState()).toMatchObject({ phase: 'listening', working: false });
  });

  it('hears events that came before the call’s id was known', async () => {
    answer = (method) => { if (method === 'voice.live.start') { emit({ sessionId: 'vlive_1', type: 'inputTranscript', text: 'early' }); return { sessionId: 'vlive_1', threadId: 'th1' }; } return { ok: true }; };
    await call();
    await tick();
    expect(useVoiceState.getState().heard).toBe('early');
  });
});

describe('LivePlayer', () => {
  it('tells when sound starts and when all of it has played, and nothing after a flush', () => {
    const seen: string[] = [];
    ctx.currentTime = 5; ctx.sources = [];
    const p = new LivePlayer(() => ctx as never, { start: () => seen.push('start'), idle: () => seen.push('idle') });
    p.enqueue(new Int16Array(2400), 24_000);
    p.enqueue(new Int16Array(2400), 24_000);
    p.enqueue(new Int16Array(0), 24_000);
    expect(p.queued).toBe(2);
    ctx.advance(0.5);
    expect(seen).toEqual(['start', 'idle']);
    expect(p.playing).toBe(false);
    p.enqueue(new Int16Array(2400), 24_000);
    p.flush();
    ctx.advance(0.5);
    expect(seen).toEqual(['start', 'idle', 'start']);
    expect(p.playing).toBe(false);
  });
});
