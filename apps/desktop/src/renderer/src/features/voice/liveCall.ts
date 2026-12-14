// LABIB: a live call (item 83, the owner's decision of 2026-12-10): you talk with the agent speech to speech. The
// computer on screen holds the call (`voice.live.start`): this window sends the mic as it comes, 16 kHz mono in pieces
// of about a tenth of a second (`voice.live.audio`), and plays the voice's 24 kHz pieces the moment they arrive
// (`voice.live.event`, livePlayer.ts). The voice itself hears when you finished and when you talk over it: on
// `interrupted` everything still waiting to play is dropped at once. Nothing is downloaded and no speech model runs
// here: a fresh install signed in to Labib with voice minutes can call. Real work goes to the bot's own agent on the
// computer (`toolStart`/`toolDone`); its cards land in the thread and show on the call's canvas.
import type { EventPayload, VoiceSpeechWhy } from '@appubot/protocol';
import { GatewayError, errorMessage, gateway, rpc } from '../../lib/gateway';
import { t } from '../../lib/i18n';
import { getState, setState } from '../../lib/store';
import { analyserLevel, audioContext, capturePcm, closeStream, createMeter, fromBase64, openMic, toBase64, type Meter, type PcmCapture } from './audio';
import { noteCallEnded } from './callEnded';
import { playEarcon } from './earcons';
import { LEVEL_INTERVAL_MS } from './levels';
import { LivePlayer } from './livePlayer';
import { useReading } from './speech';
import { TurnClock } from './timing';
import { voiceLog } from './voiceLog';
import { setVoiceState as set, useVoiceState } from './voiceState';

type LiveEvent = EventPayload<'voice.live.event'>;

/** the mic goes up in pieces of this many samples (100 ms at 16 kHz) */
export const LIVE_CHUNK_SAMPLES = 1600;
/** while muted, the computer is told the call is still on this often */
const KEEP_ALIVE_MS = 10_000;
/** the mic counts as you talking above this level (for the turn's timing only: the voice itself decides what is speech) */
const LOUD = 0.3;
/** who the orb takes the playing voice's level from */
const LIVE_OWNER = 'live-call';
const WHYS: readonly VoiceSpeechWhy[] = ['signed_out', 'allowance', 'unreachable', 'off', 'failed'];

/** what a call does on screen, whichever way it runs */
export interface CallSession {
  alive: boolean;
  readonly botId: string;
  threadId: string | null;
  start(): Promise<void>;
  end(): void;
  interrupt(byVoice?: boolean): void;
  switchMic(): void;
  setMuted(muted: boolean): void;
  onConn(conn: string): void;
  onConvo(): void;
}

/** why a call can't be had, as the person reads it */
export const liveWhyLine = (why: string): string => t(`labib.live.why.${(WHYS as readonly string[]).includes(why) ? why : 'failed'}`);

export class LiveSession implements CallSession {
  alive = true;
  private sessionId: string | null = null;
  /** starting: events that came before the call's id was known */
  private early: LiveEvent[] = [];
  private stream: MediaStream | null = null;
  private meter: Meter | null = null;
  private capture: PcmCapture | null = null;
  /** the mic's samples not sent yet */
  private pending: Int16Array[] = [];
  private pendingLen = 0;
  private keepAlive: ReturnType<typeof setInterval> | null = null;
  private levelTimer: ReturnType<typeof setInterval> | null = null;
  private offEvents: (() => void) | null = null;
  /** the agent's tasks under way (ids) */
  private readonly asks = new Set<string>();
  /** the Interrupt button: the rest of this answer is not played */
  private dropTurn = false;
  /** when you were last heard talking, on `performance.now()`'s clock */
  private lastLoudAt = 0;
  /** you spoke since the voice last answered: its next first sound is timed */
  private spoke = false;
  private clock: TurnClock | null = null;
  private starting = false;
  private chimed = false;
  private readonly player: LivePlayer;

  constructor(readonly botId: string, public threadId: string | null, private readonly fallback: () => void) {
    this.player = new LivePlayer(audioContext, {
      start: () => { this.clock?.mark('firstAudio'); this.clock = null; this.settle(); },
      idle: () => { if (this.alive) { set({ said: '' }); this.settle(); } },
    });
  }

  async start(): Promise<void> {
    if (this.starting || !this.alive) return;
    this.starting = true;
    voiceLog('live call', { botId: this.botId, threadId: this.threadId ?? undefined });
    set({ phase: 'starting', error: null, why: null, live: true, working: false });
    try {
      if (getState().conn !== 'connected') { set({ phase: 'offline' }); return; }
      // the bot's agent starts now, so the first task doesn't wait for it
      void rpc('threads.warm', { botId: this.botId, ...(this.threadId ? { threadId: this.threadId } : {}), session: true }).catch(() => undefined);
      this.listen();
      const t0 = performance.now();
      const lang = (typeof document !== 'undefined' ? document.documentElement.lang : '') === 'ar' ? 'ar' : 'en';
      let r: Awaited<ReturnType<typeof rpc<'voice.live.start'>>>;
      try {
        r = await rpc('voice.live.start', { botId: this.botId, ...(this.threadId ? { threadId: this.threadId } : {}), language: lang }, { timeoutMs: 30_000 });
      } catch (e) {
        // a computer from before live calls: the call runs turn by turn, as it did
        if (e instanceof GatewayError && e.code === 'unknown_method') { voiceLog('live call unsupported', { fallback: 'turns' }); this.release(); this.alive = false; this.fallback(); return; }
        throw e;
      }
      if (!this.alive) { void rpc('voice.live.stop', { sessionId: r.sessionId }).catch(() => undefined); return; }
      this.sessionId = r.sessionId;
      voiceLog('live call ready', { ms: Math.round(performance.now() - t0) });
      if (r.allowance) setState({ voiceAllowance: r.allowance });
      if (r.threadId !== this.threadId) {
        this.threadId = r.threadId;
        setState((s) => ({ voiceMode: s.voiceMode ? { ...s.voiceMode, threadId: r.threadId } : s.voiceMode }));
      }
      for (const e of this.early.splice(0)) this.onEvent(e);
      if (!this.chimed) { playEarcon('start'); this.chimed = true; }
      this.keepAlive = setInterval(() => { if (this.sessionId && (useVoiceState.getState().muted || !this.capture)) this.send(''); }, KEEP_ALIVE_MS);
      if (useVoiceState.getState().muted) this.settle();
      else await this.openMic();
      this.settle();
    } catch (e) {
      if (!this.alive) return;
      const why = e instanceof GatewayError && e.code === 'voice_unavailable' ? (e.data as { why?: VoiceSpeechWhy } | undefined)?.why : undefined;
      voiceLog('live call failed', { why, message: errorMessage(e) });
      this.release();
      set({ phase: 'error', error: why ? liveWhyLine(why) : errorMessage(e), why: why ?? null });
    } finally {
      this.starting = false;
    }
  }

  /** the computer's events for this call (it sends them to this window alone) */
  private listen(): void {
    if (this.offEvents) return;
    this.offEvents = gateway().onAny((event, payload) => {
      if (event !== 'voice.live.event' || !this.alive) return;
      const e = payload as LiveEvent;
      if (!this.sessionId) { this.early.push(e); return; }
      this.onEvent(e);
    });
  }

  private onEvent(e: LiveEvent): void {
    if (e.sessionId !== this.sessionId || !this.alive) return;
    switch (e.type) {
      case 'audio': {
        if (this.dropTurn) return;
        const bytes = fromBase64(e.audio);
        const pcm = new Int16Array(bytes, 0, bytes.byteLength >> 1);
        if (this.spoke && !this.clock) {
          // the wait as you felt it: from when you were last heard to the voice's first sound
          this.clock = new TurnClock(0, this.lastLoudAt || performance.now());
          this.clock.mark('audioIn');
          this.spoke = false;
        }
        this.player.enqueue(pcm, e.sampleRate);
        return;
      }
      case 'inputTranscript':
        set({ heard: e.text, error: null });
        return;
      case 'outputTranscript':
        if (!this.dropTurn) set({ said: e.text });
        return;
      case 'interrupted':
        // you talked over it: nothing more of that answer may be heard
        voiceLog('reading stopped', { why: 'you talked over it', queued: this.player.queued });
        this.player.flush();
        this.clock?.close('interrupted');
        this.clock = null;
        this.dropTurn = false;
        set({ said: '' });
        this.settle();
        return;
      case 'turnComplete':
        this.dropTurn = false;
        this.settle();
        return;
      case 'toolStart':
        voiceLog('agent working', { id: e.id });
        this.asks.add(e.id);
        this.settle();
        return;
      case 'toolDone':
        voiceLog('agent done', { id: e.id, ok: e.ok, cards: e.cards });
        this.asks.delete(e.id);
        this.settle();
        return;
      case 'ended':
        voiceLog('live call ended', { why: e.why });
        this.sessionId = null;
        if (e.allowance) setState({ voiceAllowance: e.allowance });
        this.release();
        // hung up from here, or the minutes ran out, the voice broke off: said in one line, with Retry
        if (e.why !== 'stopped') set({ phase: 'error', error: liveWhyLine(e.why), why: e.why, said: '', working: false });
        else set({ phase: 'error', error: null, why: null, said: '', working: false });
        return;
    }
  }

  /** The phase that follows from where things are. */
  private settle(): void {
    if (!this.alive) return;
    const cur = useVoiceState.getState().phase;
    if (cur === 'error' && !this.sessionId) return;
    const working = this.asks.size > 0;
    const phase = getState().conn !== 'connected' ? 'offline' : !this.sessionId ? 'starting' : this.player.playing ? 'speaking' : working ? 'thinking' : 'listening';
    set({ phase, working });
    this.followLevel(phase === 'speaking');
  }

  /** the playing voice's loudness, for the orb */
  private followLevel(on: boolean): void {
    if (on && !this.levelTimer) {
      const buf = new Float32Array(512);
      useReading.setState({ owner: LIVE_OWNER, paused: false, level: 0, startedAt: Date.now() });
      this.levelTimer = setInterval(() => { const a = this.player.analyser; if (a) useReading.setState({ level: analyserLevel(a, buf) }); }, LEVEL_INTERVAL_MS);
    } else if (!on && this.levelTimer) {
      clearInterval(this.levelTimer);
      this.levelTimer = null;
      if (useReading.getState().owner === LIVE_OWNER) useReading.setState({ owner: null, level: 0, text: '' });
    }
  }

  private async openMic(): Promise<void> {
    if (this.stream) return;
    const stream = await openMic();
    if (!this.alive || !this.sessionId || useVoiceState.getState().muted || this.stream) { closeStream(stream); return; }
    this.stream = stream;
    this.meter = createMeter(stream, (level) => {
      if (!this.alive) return;
      set({ level });
      if (level >= LOUD) { this.lastLoudAt = performance.now(); this.spoke = true; }
    });
    const capture = await capturePcm(stream, (pcm) => this.onPcm(pcm));
    if (this.stream !== stream) { capture?.stop(); return; }
    if (!capture) throw new Error(t('labib.chat.mic.failed'));
    this.capture = capture;
  }

  /** the mic's next samples: sent on once a tenth of a second is there */
  private onPcm(pcm: Int16Array): void {
    if (!this.sessionId || !this.capture) return;
    this.pending.push(pcm);
    this.pendingLen += pcm.length;
    if (this.pendingLen < LIVE_CHUNK_SAMPLES) return;
    const all = new Int16Array(this.pendingLen);
    let at = 0;
    for (const p of this.pending) { all.set(p, at); at += p.length; }
    this.pending = [];
    this.pendingLen = 0;
    this.send(toBase64(all));
  }

  private send(pcm: string, end = false): void {
    const sessionId = this.sessionId;
    if (!sessionId) return;
    void rpc('voice.live.audio', { sessionId, pcm, ...(end ? { end: true } : {}) }).catch((e: unknown) => {
      // the computer no longer has the call (it restarted, or ended it): said once
      if (this.sessionId !== sessionId || !(e instanceof GatewayError) || e.code !== 'not_found') return;
      this.onEvent({ sessionId, type: 'ended', why: 'failed' });
    });
  }

  private closeMic(): void {
    this.capture?.stop();
    this.capture = null;
    this.meter?.stop();
    this.meter = null;
    closeStream(this.stream);
    this.stream = null;
    this.pending = [];
    this.pendingLen = 0;
    set({ level: 0 });
  }

  /** everything this window holds for the call is let go (the call on the computer is ended apart from this) */
  private release(): void {
    this.closeMic();
    this.player.flush();
    this.followLevel(false);
    if (this.keepAlive) clearInterval(this.keepAlive);
    this.keepAlive = null;
    this.asks.clear();
    this.clock?.close('ended');
    this.clock = null;
    this.early = [];
  }

  /** The Interrupt button: the voice goes quiet now, and the rest of this answer isn't played. */
  interrupt(): void {
    if (!this.player.playing) return;
    voiceLog('reading stopped', { why: 'the Interrupt button', queued: this.player.queued });
    this.dropTurn = true;
    this.player.flush();
    set({ said: '' });
    this.settle();
  }

  switchMic(): void {
    if (useVoiceState.getState().muted || !this.sessionId) return;
    this.closeMic();
    void this.openMic().catch((e) => { if (this.alive) set({ error: errorMessage(e) }); });
  }

  setMuted(muted: boolean): void {
    set({ muted });
    if (muted) { this.closeMic(); this.send('', true); this.settle(); return; }
    if (this.sessionId) void this.openMic().catch((e) => { if (this.alive) set({ error: errorMessage(e) }); });
  }

  onConn(conn: string): void {
    if (conn !== 'connected') {
      // the computer can't be heard: the call there ends by itself when nothing reaches it
      this.sessionId = null;
      this.release();
      set({ phase: 'offline', said: '', working: false });
    } else if (useVoiceState.getState().phase === 'offline') void this.start();
  }

  /** the thread's messages are the chat's own: nothing to read from them here */
  onConvo(): void { /* a live call hears events, not the conversation */ }

  end(): void {
    if (this.alive) noteCallEnded(this.threadId);
    this.alive = false;
    const sessionId = this.sessionId;
    this.sessionId = null;
    if (sessionId) void rpc('voice.live.stop', { sessionId }).catch(() => undefined);
    this.offEvents?.();
    this.offEvents = null;
    this.release();
    voiceLog('live call ended', { why: 'hung up' });
  }
}
