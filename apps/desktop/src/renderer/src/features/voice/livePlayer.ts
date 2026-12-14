// LABIB: a live call's voice (item 83): the pieces of 24 kHz PCM that come from the computer, played as they arrive.
// Each piece is set to start exactly where the one before it ends (no gap, no overlap); the first after a silence
// starts a few milliseconds ahead of now. `flush` stops everything at once: the person talked over the voice
// (`interrupted`), so what was still waiting must never be heard.
export interface PlayerContext {
  readonly currentTime: number;
  readonly destination: AudioNode;
  createBuffer(channels: number, length: number, sampleRate: number): AudioBuffer;
  createBufferSource(): AudioBufferSourceNode;
  createGain(): GainNode;
  createAnalyser(): AnalyserNode;
}

/** how far ahead of now the first piece after a silence starts (s): room for the next piece to arrive */
export const LIVE_LEAD_S = 0.03;

export interface LivePlayerEvents {
  /** sound starts after a silence */
  start?(): void;
  /** everything queued has played (not called by `flush`) */
  idle?(): void;
}

export class LivePlayer {
  private readonly sources = new Set<AudioBufferSourceNode>();
  /** when the last piece queued ends, on the context's clock */
  private nextAt = 0;
  private out: { gain: GainNode; analyser: AnalyserNode } | null = null;
  private ctx: PlayerContext | null = null;

  constructor(private readonly context: () => PlayerContext, private readonly on: LivePlayerEvents = {}) {}

  /** anything is playing or waiting to */
  get playing(): boolean { return this.sources.size > 0; }
  /** pieces playing or waiting */
  get queued(): number { return this.sources.size; }
  /** the analyser the voice passes through, for its level (null before the first piece) */
  get analyser(): AnalyserNode | null { return this.out?.analyser ?? null; }

  private chain(ctx: PlayerContext): GainNode {
    if (!this.out || this.ctx !== ctx) {
      const gain = ctx.createGain();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      gain.connect(analyser);
      analyser.connect(ctx.destination);
      this.out = { gain, analyser };
      this.ctx = ctx;
    }
    return this.out.gain;
  }

  /** The next piece: 16-bit mono samples at `sampleRate`, played right after what is already queued. */
  enqueue(pcm16: Int16Array, sampleRate: number): void {
    if (!pcm16.length) return;
    const ctx = this.context();
    const audioCtx = ctx as Partial<AudioContext>;
    if (audioCtx.state === 'suspended') void audioCtx.resume?.().catch(() => undefined);
    const buf = ctx.createBuffer(1, pcm16.length, sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < pcm16.length; i++) ch[i] = pcm16[i]! / 0x8000;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(this.chain(ctx));
    const was = this.playing;
    const at = Math.max(this.nextAt, ctx.currentTime + (was ? 0 : LIVE_LEAD_S));
    this.nextAt = at + buf.duration;
    this.sources.add(src);
    src.onended = () => {
      if (!this.sources.delete(src)) return;
      try { src.disconnect(); } catch { /* gone */ }
      if (!this.sources.size) { this.nextAt = 0; this.on.idle?.(); }
    };
    src.start(at);
    if (!was) this.on.start?.();
  }

  /** Everything stops now: what plays is cut, what waited is dropped. */
  flush(): void {
    const all = [...this.sources];
    this.sources.clear();
    this.nextAt = 0;
    for (const src of all) {
      src.onended = null;
      try { src.stop(); } catch { /* not started */ }
      try { src.disconnect(); } catch { /* gone */ }
    }
  }
}
