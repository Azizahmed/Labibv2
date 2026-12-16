/**
 * Real-time speech-to-speech call (`voice.live.start` / `voice.live.audio` / `voice.live.event`) for the phone,
 * mirroring the desktop's `LiveSession` (`apps/desktop/src/renderer/src/features/voice/liveCall.ts`): opens the mic,
 * streams 100 ms PCM16 chunks without waiting for client-side Silero endpointing or local STT, and hands incoming
 * 24 kHz PCM chunks straight to the native streaming audio track. Pure so it runs in unit tests.
 */
import type { EventPayload, VoiceSpeechWhy } from '@appubot/protocol';
import type { CallPhase, CallState } from './call';
import type { MicPermission } from './speechRoute';
import { createLoudness, playbackLevel, stepLoudness } from './shared';

export type LiveEvent = EventPayload<'voice.live.event'>;

/** 100 ms at 16 kHz mono */
export const LIVE_CHUNK_SAMPLES = 1600;
/** keep-alive interval while muted or waiting for the microphone */
export const KEEP_ALIVE_MS = 10_000;

export interface LiveCallState extends CallState {
  live: boolean;
  working: boolean;
  speakLevel: number;
  why: VoiceSpeechWhy | null;
}

export const LIVE_CALL_IDLE: LiveCallState = {
  phase: 'starting',
  muted: false,
  heard: '',
  said: '',
  level: 0,
  speakLevel: 0,
  error: null,
  unspoken: {},
  live: true,
  working: false,
  why: null,
};

export interface LiveCallDeps {
  connected(): boolean;
  askMic(): Promise<MicPermission>;
  warmThread(): void;
  language(): 'ar' | 'en';
  liveStart(p: { botId: string; threadId?: string; language: 'ar' | 'en' }): Promise<{ sessionId: string; threadId: string; allowance?: unknown }>;
  liveAudio(p: { sessionId: string; pcm: string; end?: boolean }): Promise<void>;
  liveStop(sessionId: string): void;
  onLiveEvent(fn: (e: LiveEvent) => void): () => void;
  openMic(onChunk: (c: { pcm: Int16Array; db: number }) => void): Promise<void>;
  closeMic(): void;
  encodePcm(pcm: Int16Array): string;
  enqueueAudio(base64Pcm: string, sampleRate: number): void;
  flushAudio(): void;
  onAudioState(fn: (e: { state: 'start' | 'level' | 'idle'; db: number }) => void): () => void;
  setInterval(fn: () => void, ms: number): ReturnType<typeof setInterval>;
  clearInterval(id: ReturnType<typeof setInterval>): void;
  onState(s: LiveCallState): void;
  onFallback(reason: 'unsupported' | 'unavailable', why?: VoiceSpeechWhy, code?: string): void;
  onThread?(threadId: string): void;
  log?(what: string, data?: Record<string, unknown>): void;
  now?: () => number;
  onTiming?(ms: number): void;
}

export class LiveCall {
  alive = true;
  private sessionId: string | null = null;
  private early: LiveEvent[] = [];
  private micOpen = false;
  private pending: Int16Array[] = [];
  private pendingLen = 0;
  private loudness = createLoudness();
  private keepAlive: ReturnType<typeof setInterval> | null = null;
  private offEvents: (() => void) | null = null;
  private offAudio: (() => void) | null = null;
  private readonly asks = new Set<string>();
  private playing = false;
  private dropTurn = false;
  private starting = false;
  private spoke = false;
  private lastSpokeAt = 0;
  private state: LiveCallState = { ...LIVE_CALL_IDLE };

  constructor(
    private readonly d: LiveCallDeps,
    readonly botId: string,
    public threadId: string | null,
  ) {}

  async start(): Promise<void> {
    if (this.starting || !this.alive) return;
    this.starting = true;
    this.early = [];
    this.asks.clear();
    this.playing = false;
    this.dropTurn = false;
    this.patch({ phase: 'starting', error: null, why: null, said: '', speakLevel: 0, working: false });

    try {
      if (!this.d.connected()) {
        this.patch({ phase: 'offline' });
        return;
      }

      const perm = await this.d.askMic();
      if (!this.alive) return;
      if (perm !== 'granted') {
        this.patch({ phase: 'error', error: perm === 'blocked' ? 'mic-blocked' : 'mic-denied' });
        return;
      }

      this.d.warmThread();
      this.listen();

      let started: { sessionId: string; threadId: string };
      try {
        started = await this.d.liveStart({
          botId: this.botId,
          ...(this.threadId ? { threadId: this.threadId } : {}),
          language: this.d.language(),
        });
      } catch (e) {
        if (!this.alive) return;
        const err = e as { code?: string; data?: { why?: VoiceSpeechWhy }; message?: string };
        if (err?.code === 'unknown_method' || err?.code === 'method_not_found' || err?.code === 'unsupported') {
          this.d.log?.('live unsupported', { fallback: 'turns', code: err.code });
          this.release();
          this.alive = false;
          this.d.onFallback('unsupported', undefined, err.code);
          return;
        }
        if (err?.code === 'voice_unavailable') {
          const why = err.data?.why ?? 'failed';
          this.d.log?.('live unavailable', { why });
          this.release();
          this.alive = false;
          this.d.onFallback('unavailable', why, err.code);
          return;
        }
        throw e;
      }

      if (!this.alive) {
        this.d.liveStop(started.sessionId);
        return;
      }

      this.sessionId = started.sessionId;
      if (started.threadId && started.threadId !== this.threadId) {
        this.threadId = started.threadId;
        this.d.onThread?.(started.threadId);
      }
      this.d.log?.('live ready', { sessionId: started.sessionId, threadId: started.threadId });

      for (const e of this.early.splice(0)) this.onEvent(e);

      if (this.keepAlive) this.d.clearInterval(this.keepAlive);
      this.keepAlive = this.d.setInterval(() => {
        if (this.sessionId && (this.state.muted || !this.micOpen)) this.sendAudio('');
      }, KEEP_ALIVE_MS);

      if (!this.state.muted) await this.openMicStream();
      this.settle();
    } catch (e) {
      if (!this.alive) return;
      this.release();
      this.patch({ phase: 'error', error: e instanceof Error ? e.message : String(e) });
    } finally {
      this.starting = false;
    }
  }

  private listen(): void {
    if (!this.offEvents) {
      this.offEvents = this.d.onLiveEvent((e) => {
        if (!this.alive) return;
        if (!this.sessionId) {
          this.early.push(e);
          return;
        }
        this.onEvent(e);
      });
    }
    if (!this.offAudio) {
      this.offAudio = this.d.onAudioState((e) => this.onAudioState(e));
    }
  }

  private onAudioState(e: { state: 'start' | 'level' | 'idle'; db: number }): void {
    if (!this.alive) return;
    if (e.state === 'start') {
      this.playing = true;
      this.patch({ speakLevel: playbackLevel(e.db) });
      this.settle();
      return;
    }
    if (e.state === 'level') {
      if (this.playing) this.patch({ speakLevel: playbackLevel(e.db) });
      return;
    }
    this.playing = false;
    this.patch({ said: '', speakLevel: 0 });
    this.settle();
  }

  private onEvent(e: LiveEvent): void {
    if (e.sessionId !== this.sessionId || !this.alive) return;
    switch (e.type) {
      case 'audio':
        if (this.dropTurn) return;
        if (this.spoke && this.lastSpokeAt) {
          const ms = Math.max(0, (this.d.now ?? Date.now)() - this.lastSpokeAt);
          this.spoke = false;
          this.d.onTiming?.(ms);
        }
        this.d.enqueueAudio(e.audio, e.sampleRate);
        return;
      case 'inputTranscript':
        this.patch({ heard: e.text, error: null });
        return;
      case 'outputTranscript':
        if (!this.dropTurn) this.patch({ said: e.text });
        return;
      case 'interrupted':
        this.d.log?.('live interrupted');
        this.d.flushAudio();
        this.playing = false;
        this.dropTurn = false;
        this.spoke = false;
        this.patch({ said: '', speakLevel: 0 });
        this.settle();
        return;
      case 'turnComplete':
        this.dropTurn = false;
        this.settle();
        return;
      case 'toolStart':
        this.asks.add(e.id);
        this.settle();
        return;
      case 'toolDone':
        this.asks.delete(e.id);
        this.settle();
        return;
      case 'ended':
        this.d.log?.('live ended', { why: e.why });
        this.sessionId = null;
        this.release();
        if (e.why !== 'stopped') {
          this.patch({ phase: 'error', error: e.why, why: e.why, said: '', speakLevel: 0, working: false });
        } else {
          this.patch({ phase: 'error', error: null, why: null, said: '', speakLevel: 0, working: false });
        }
        return;
    }
  }

  private async openMicStream(): Promise<void> {
    if (this.micOpen || !this.alive || !this.sessionId || this.state.muted) return;
    this.micOpen = true;
    try {
      await this.d.openMic((c) => this.onMicChunk(c));
    } catch (e) {
      this.micOpen = false;
      throw e;
    }
    if (!this.alive || !this.sessionId || this.state.muted || !this.micOpen) {
      this.closeMicStream();
    }
  }

  private closeMicStream(): void {
    if (this.micOpen) {
      this.micOpen = false;
      this.d.closeMic();
    }
    this.pending = [];
    this.pendingLen = 0;
    this.patch({ level: 0 });
  }

  private onMicChunk(chunk: { pcm: Int16Array; db: number }): void {
    if (!this.sessionId || !this.micOpen || !this.alive) return;
    const level = stepLoudness(this.loudness, chunk.db);
    if (level !== this.state.level) this.patch({ level });
    if (level >= 0.3) {
      this.lastSpokeAt = (this.d.now ?? Date.now)();
      this.spoke = true;
    }

    this.pending.push(chunk.pcm);
    this.pendingLen += chunk.pcm.length;
    if (this.pendingLen < LIVE_CHUNK_SAMPLES) return;

    const all = new Int16Array(this.pendingLen);
    let at = 0;
    for (const p of this.pending) {
      all.set(p, at);
      at += p.length;
    }
    this.pending = [];
    this.pendingLen = 0;
    this.sendAudio(this.d.encodePcm(all));
  }

  private sendAudio(pcm: string, end = false): void {
    const sid = this.sessionId;
    if (!sid) return;
    void this.d.liveAudio({ sessionId: sid, pcm, ...(end ? { end: true } : {}) }).catch((e: unknown) => {
      const code = (e as { code?: string })?.code;
      if (this.sessionId !== sid || code !== 'not_found') return;
      this.onEvent({ sessionId: sid, type: 'ended', why: 'failed' });
    });
  }

  private settle(): void {
    if (!this.alive) return;
    if (this.state.phase === 'error' && !this.sessionId) return;
    const working = this.asks.size > 0;
    const phase: CallPhase = !this.d.connected()
      ? 'offline'
      : !this.sessionId
        ? 'starting'
        : this.playing
          ? 'speaking'
          : working
            ? 'thinking'
            : 'listening';
    this.patch({ phase, working });
  }

  interrupt(_byVoice = false): void {
    if (!this.playing && !this.state.said) return;
    this.d.log?.('live interrupt pressed');
    this.dropTurn = true;
    this.playing = false;
    this.d.flushAudio();
    this.patch({ said: '', speakLevel: 0 });
    this.settle();
  }

  setMuted(muted: boolean): void {
    if (muted === this.state.muted) return;
    this.patch({ muted });
    if (muted) {
      this.closeMicStream();
      if (this.sessionId) this.sendAudio('', true);
      return;
    }
    if (this.sessionId && this.alive && this.d.connected()) {
      void this.openMicStream();
    }
  }

  onConn(connected: boolean): void {
    if (!this.alive) return;
    if (!connected) {
      this.closeMicStream();
      this.settle();
      return;
    }
    if (this.sessionId && !this.state.muted && !this.micOpen) {
      void this.openMicStream();
    }
    this.settle();
  }

  onConvo(): void {
    // Live calls receive responses over voice.live.event rather than message deltas.
  }

  private release(): void {
    this.closeMicStream();
    this.d.flushAudio();
    this.playing = false;
    this.spoke = false;
    if (this.keepAlive) {
      this.d.clearInterval(this.keepAlive);
      this.keepAlive = null;
    }
    this.offEvents?.();
    this.offEvents = null;
    this.offAudio?.();
    this.offAudio = null;
    this.asks.clear();
    this.early = [];
  }

  end(): void {
    this.alive = false;
    const sid = this.sessionId;
    this.sessionId = null;
    if (sid) this.d.liveStop(sid);
    this.release();
  }

  private patch(p: Partial<LiveCallState>): void {
    this.state = { ...this.state, ...p };
    this.d.onState(this.state);
  }
}
