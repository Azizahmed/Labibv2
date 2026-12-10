import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.fn();
const toasts: string[] = [];
// LABIB: the error the gateway hands on (its code and data say why a reply can't be spoken)
class GatewayError extends Error { constructor(public code: string, message: string, public data?: unknown) { super(message); } }
/** LABIB: the computer's events, as the speaker listens for them (a streamed reading's audio) */
const listeners: ((event: string, payload: unknown) => void)[] = [];
const computer = { onAny: (fn: (event: string, payload: unknown) => void) => { listeners.push(fn); return () => undefined; } };
/** a piece of a streamed reading, `ms` long (the fake context's rate is 1000: a sample a millisecond) */
const piece = (stream: string, seq: number, ms: number) => { for (const l of listeners) l('voice.speak.audio', { stream, seq, audio: String(ms), sampleRate: 1000 }); };
vi.mock('../../lib/gateway', () => ({
  rpc: (...a: unknown[]) => rpc(...a),
  gateway: () => computer,
  localGateway: () => computer,
  errorMessage: (e: unknown) => (e instanceof Error ? e.message : String(e)),
  GatewayError,
}));
vi.mock('../../lib/store', () => ({
  getState: () => ({ settings: { voice: { voice: 'F1', language: 'auto' } } }),
  pushToast: (t: { title: string }) => { toasts.push(t.title); return 't'; },
}));
// LABIB: a streamed piece's audio is written here as its length in samples
vi.mock('./audio', () => ({ analyserLevel: () => 0.5, fromBase64: (b: string) => new ArrayBuffer((Number(b) || 0) * 2) }));

const { DUCK_GAIN } = await import('./bargeIn');
const { STALL_MS, Speaker, useReading } = await import('./speech');

/** A Web Audio stand-in: buffers are their length, sources end after it (unless `stall`). */
let stall = false;
const gains: { value: number }[] = [];
class Node { connect() {} disconnect() {} }
class FakeContext {
  state = 'running';
  private t0 = Date.now();
  get currentTime() { return (Date.now() - this.t0) / 1000; }
  sampleRate = 1000;
  destination = new Node();
  createBuffer(_channels: number, length: number, rate: number) { return { duration: length / rate, getChannelData: () => new Float32Array(length) }; }
  createGain() {
    const gain = { value: 1, cancelScheduledValues() {}, setTargetAtTime(v: number) { gain.value = v; } };
    gains.push(gain);
    return Object.assign(new Node(), { gain });
  }
  createAnalyser() { return Object.assign(new Node(), { fftSize: 512 }); }
  createBufferSource() {
    const ctx = this;
    const src = Object.assign(new Node(), {
      buffer: null as { duration: number } | null,
      onended: null as (() => void) | null,
      // LABIB: a piece is set to start when the one before it ends
      start(when = 0) { if (!stall) setTimeout(() => src.onended?.(), (Math.max(0, when - ctx.currentTime) + src.buffer!.duration) * 1000); },
      stop() {},
    });
    return src;
  }
  resume() { return Promise.resolve(); }
  suspend() { return Promise.resolve(); }
}

/** what voice.speak answers: the dev mock's silence, 50 ms a part */
const spoken = () => Promise.resolve({ audio: '', durationMs: 50 });

let logArrivals = false;
function listen(s: InstanceType<typeof Speaker>) {
  const log: string[] = [];
  s.on({
    start: (o, text) => log.push(`start ${o} ${text}`),
    arrived: (o) => { if (logArrivals) log.push(`arrived ${o}`); },
    idle: (o) => log.push(`idle ${o}`),
    error: (o, m) => log.push(`error ${o} ${m}`),
  });
  return log;
}

describe('Speaker', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('AudioContext', FakeContext);
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    rpc.mockReset();
    toasts.length = 0;
    stall = false;
    gains.length = 0;
    logArrivals = false;
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    useReading.setState({ owner: null, text: '', paused: false, level: 0, startedAt: 0 });
  });

  it('asks again once when a part fails, and plays it', async () => {
    rpc.mockRejectedValueOnce(new Error('host exited')).mockImplementation(spoken);
    const s = new Speaker();
    const log = listen(s);
    s.enqueue('m1', 'Hello there.', 'en', { live: true });
    await vi.advanceTimersByTimeAsync(500);
    expect(rpc).toHaveBeenCalledTimes(2);
    expect(rpc.mock.calls[1]![1]).toMatchObject({ text: 'Hello there.', live: true, format: 'wav' });
    expect(log).toEqual(['start m1 Hello there.', 'idle m1']);
  });

  it('skips a part that fails twice, says so, and reads on', async () => {
    rpc.mockImplementation((_m: string, p: { text: string }) => (p.text.startsWith('Broken') ? Promise.reject(new Error('voice_failed')) : spoken()));
    const s = new Speaker();
    const log = listen(s);
    s.enqueue('m1', 'Broken part.', 'en');
    s.enqueue('m1', 'Fine part.', 'en');
    await vi.advanceTimersByTimeAsync(500);
    expect(rpc.mock.calls.filter(([, p]) => (p as { text: string }).text === 'Broken part.')).toHaveLength(2);
    expect(log).toEqual(['error m1 voice_failed', 'start m1 Fine part.', 'idle m1']);
    expect(s.busy()).toBe(false);
  });

  // LABIB: spoken replies come from Labib's server, within the account's minutes
  it('asks once for a reply the voice can’t speak, drops the rest of it and tells whoever shows it', async () => {
    // LABIB: a part being made behind the refused one is stopped on the computer (`voice.speak.stop`)
    rpc.mockImplementation((m: string, p: { text: string }) => (m === 'voice.speak.stop' ? Promise.resolve({ ok: true }) : p.text.startsWith('Other')
      ? spoken()
      : Promise.reject(new GatewayError('voice_unavailable', 'Your voice minutes are used up.', { why: 'allowance' }))));
    const s = new Speaker();
    const log = listen(s);
    s.on({ unspoken: (o, why) => { log.push(`unspoken ${o} ${why}`); return true; } });
    s.enqueue('m1', 'First sentence of a long reply that is cut into parts.', 'en', { live: true });
    s.enqueue('m1', 'A second sentence that is long enough to stay a part of its own, well past the first part’s size.', 'en', { live: true });
    s.enqueue('m1', 'And a third sentence, just as long as the one before it, so that it is never joined to the others.', 'en', { live: true });
    s.enqueue('m2', 'Other reply.', 'en');
    await vi.advanceTimersByTimeAsync(500);
    // never asked again, and the parts behind it were never asked for at all
    expect(rpc.mock.calls.filter(([m, p]) => m === 'voice.speak' && !(p as { text: string }).text.startsWith('Other')).length).toBeLessThanOrEqual(2);
    expect(log).toEqual(['unspoken m1 allowance', 'idle m1', 'start m2 Other reply.', 'idle m2']);
    expect(toasts).toEqual([]);
    expect(s.busy()).toBe(false);
  });

  it('says why in one toast when nobody shows an unspoken reading', async () => {
    rpc.mockRejectedValue(new GatewayError('voice_unavailable', 'Sign in to Labib to hear replies aloud.', { why: 'signed_out' }));
    const s = new Speaker();
    const log = listen(s);
    s.enqueue('m1', 'Read this aloud.', 'en');
    s.enqueue('m1', 'And this, which is long enough to stay a part of its own, well past the first part’s size.', 'en');
    s.enqueue('m1', 'And a third sentence, just as long as the one before it, so that it is never joined to the others.', 'en');
    await vi.advanceTimersByTimeAsync(500);
    // the part playing and the one after it are made together (a pipeline of one); nothing behind them is asked for
    expect(rpc.mock.calls.length).toBeLessThanOrEqual(2);
    expect(toasts).toEqual(['Sign in to Labib to hear replies aloud.']);
    expect(log).toEqual(['idle m1']);
  });

  it('doesn’t ask again for a part stopped meanwhile', async () => {
    rpc.mockImplementation(() => Promise.reject(new Error('host exited')));
    const s = new Speaker();
    const log = listen(s);
    s.enqueue('m1', 'Never mind.', 'en');
    s.stop('m1');
    await vi.advanceTimersByTimeAsync(500);
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(log).toEqual(['idle m1']);
  });

  it('lets go of a part that never finishes playing', async () => {
    stall = true;
    rpc.mockImplementation(spoken);
    const s = new Speaker();
    const log = listen(s);
    s.enqueue('m1', 'Stuck.', 'en');
    await vi.advanceTimersByTimeAsync(STALL_MS - 500);
    expect(log).toEqual(['start m1 Stuck.']);
    await vi.advanceTimersByTimeAsync(1000);
    expect(log).toEqual(['start m1 Stuck.', 'error m1 The voice stopped playing.', 'idle m1']);
    expect(useReading.getState().owner).toBeNull();
  });

  it('ducks the voice and brings it back, and a stop brings it back too', async () => {
    rpc.mockImplementation(spoken);
    const s = new Speaker();
    s.duck(true);
    s.enqueue('m1', 'Quietly.', 'en');
    await vi.advanceTimersByTimeAsync(10);
    // the chain is made ducked
    expect(gains[0]!.value).toBe(DUCK_GAIN);
    s.duck(false);
    expect(gains[0]!.value).toBe(1);
    s.duck(true);
    expect(gains[0]!.value).toBe(DUCK_GAIN);
    s.stop('m1');
    expect(gains[0]!.value).toBe(1);
  });

  // LABIB: a call's reading is heard while it is made
  describe('a call’s part, streamed', () => {
    /** `voice.speak` stays open until the test ends it, as the computer's does while the audio is made */
    function streaming() {
      const asked: { stream?: string; text: string }[] = [];
      const stops: string[] = [];
      let end!: (r: object) => void;
      let fail!: (e: Error) => void;
      rpc.mockImplementation((method: string, p: { stream?: string; text: string }) => {
        if (method === 'voice.speak.stop') { stops.push(p.stream!); return Promise.resolve({ ok: true }); }
        asked.push(p);
        return new Promise((res, rej) => { end = res; fail = rej; });
      });
      return { asked, stops, end: (r: object = {}) => end({ audio: '', streamed: true, durationMs: 0, ...r }), fail: (m: string) => fail(new Error(m)) };
    }

    it('starts on the first piece, long before the reading is over, and plays the rest in order without a gap', async () => {
      const c = streaming();
      const s = new Speaker();
      logArrivals = true;
      const log = listen(s);
      s.enqueue('m1', 'Paris is the capital.', 'en', { live: true });
      await vi.advanceTimersByTimeAsync(300);
      const id = c.asked[0]!.stream!;
      expect(id).toMatch(/^sp_/);
      // nothing came yet: nothing plays
      expect(log).toEqual([]);
      piece(id, 0, 100);
      await vi.advanceTimersByTimeAsync(10);
      expect(log).toEqual(['arrived m1', 'start m1 Paris is the capital.']);
      expect(useReading.getState().owner).toBe('m1');
      // the next pieces come while the first plays; the reading's answer comes last
      piece(id, 1, 100);
      piece(id, 2, 100);
      await vi.advanceTimersByTimeAsync(150);
      expect(useReading.getState().owner).toBe('m1');
      c.end({ durationMs: 300 });
      // 300 ms of audio from its first piece: not over at 250, over by 350
      await vi.advanceTimersByTimeAsync(90);
      expect(log).toEqual(['arrived m1', 'start m1 Paris is the capital.']);
      await vi.advanceTimersByTimeAsync(100);
      expect(log).toEqual(['arrived m1', 'start m1 Paris is the capital.', 'idle m1']);
      expect(c.stops).toEqual([]);
    });

    it('tells the computer to stop a reading you talked over, and takes no more of its audio', async () => {
      const c = streaming();
      const s = new Speaker();
      const log = listen(s);
      s.enqueue('m1', 'A long answer that goes on.', 'en', { live: true });
      await vi.advanceTimersByTimeAsync(10);
      const id = c.asked[0]!.stream!;
      piece(id, 0, 200);
      await vi.advanceTimersByTimeAsync(50);
      s.stop('m1');
      expect(c.stops).toEqual([id]);
      expect(log).toEqual(['start m1 A long answer that goes on.', 'idle m1']);
      piece(id, 1, 200);
      c.end({ durationMs: 200, cut: true });
      await vi.advanceTimersByTimeAsync(500);
      expect(log).toEqual(['start m1 A long answer that goes on.', 'idle m1']);
      expect(useReading.getState().owner).toBeNull();
    });

    it('stops the part being made behind the one playing too', async () => {
      const asked: string[] = [];
      const stops: string[] = [];
      rpc.mockImplementation((method: string, p: { stream: string }) => {
        if (method === 'voice.speak.stop') { stops.push(p.stream); return Promise.resolve({ ok: true }); }
        asked.push(p.stream);
        return new Promise(() => undefined);
      });
      const s = new Speaker();
      listen(s);
      s.enqueue('m1', 'First sentence here.', 'en', { live: true });
      s.enqueue('m1', 'A second sentence that is long enough to stand as a part of its own, well past the first part’s size.', 'en', { live: true });
      await vi.advanceTimersByTimeAsync(10);
      expect(asked.length).toBe(2);
      piece(asked[0]!, 0, 500);
      await vi.advanceTimersByTimeAsync(50);
      s.stop('m1');
      expect(stops.sort()).toEqual([...asked].sort());
    });

    it('plays what came of a reading that broke off, and reads on', async () => {
      const c = streaming();
      const s = new Speaker();
      const log = listen(s);
      s.enqueue('m1', 'Half of this is heard.', 'en', { live: true });
      await vi.advanceTimersByTimeAsync(10);
      piece(c.asked[0]!.stream!, 0, 100);
      await vi.advanceTimersByTimeAsync(20);
      c.fail('the connection broke off');
      await vi.advanceTimersByTimeAsync(200);
      expect(log).toEqual(['start m1 Half of this is heard.', 'idle m1']);
    });

    it('asks for a stream only in a call: a reply read aloud outside one comes whole', async () => {
      rpc.mockImplementation(spoken);
      const s = new Speaker();
      listen(s);
      s.enqueue('m1', 'Read this aloud.', 'en');
      await vi.advanceTimersByTimeAsync(200);
      expect((rpc.mock.calls[0]![1] as { stream?: string }).stream).toBeUndefined();
    });
  });
});
