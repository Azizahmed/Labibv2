/**
 * Reading aloud on the phone: the desktop's `Speaker` (features/voice/speech.ts) with its sound made by whatever reads
 * (the phone's own voice model, or the paired computer's `voice.speak`) and played by the native player. Texts queue
 * by owner (a reply's message id, or a sample); each part is made while the one before plays (a pipeline of one), small
 * parts queued meanwhile join into one, no more than `SPEECH_PART_GROWTH` times the part before it, so the voice runs
 * on without gaps. A part that fails to be made is asked for once more, then skipped (an `error`, never a stalled
 * queue). `duck` lowers the voice while a cut-in's words are checked. Pure: the voice is passed in.
 */
import { SPEECH_FIRST_PART_MAX, SPEECH_PART_GROWTH, SPEECH_PART_MAX, speechChunks } from '@appubot/chat-core';
import type { SpeechLanguage } from '@appubot/protocol';
import { playbackLevel } from './shared';

/** times a part is asked for before it is skipped */
export const SPEAK_TRIES = 2;
/** a part still playing this long after its length has stalled: it is let go */
export const STALL_MS = 3000;

/** `botId`: the bot whose reply it is, so the computer reads it in that bot's own voice (`voice.speak`'s `botId`) */
export interface Part { owner: string; text: string; language: SpeechLanguage; live?: boolean; voice?: string; botId?: string }

/** What makes and plays the sound. */
export interface StreamedSpeech {
  /** Resolves on the first streamed PCM chunk (`streamed: true`), or with a full WAV clip if the server fell back. */
  ready: Promise<{ streamed: true } | { streamed: false; clip: number; durationMs: number }>;
  /** Pipes buffered and incoming chunks to native playback until finished, reporting playback dB levels. */
  play(onLevel: (db: number) => void): Promise<void>;
  cancel(): void;
}

export interface SpeakerVoice {
  /** the part's audio, kept by the player until played or dropped */
  make(part: Part): Promise<{ clip: number; durationMs: number }>;
  /** optional real-time streaming playback while the computer synthesizes `live` parts */
  stream?(part: Part): StreamedSpeech | null;
  play(clip: number): void;
  drop(clip: number): void;
  /** silence what plays (and what the player holds) */
  stop(): void;
  duck(on: boolean): void;
  /** the player's news: a clip started, its loudness now (dBFS), it ended */
  onPlayback(fn: (e: { clip: number; state: 'start' | 'level' | 'end' | 'error'; db: number }) => void): () => void;
}

export interface Reading {
  /** whose words are playing (a message id, or 'sample'); null when nothing is */
  owner: string | null;
  text: string;
  /** the voice's loudness now, 0..1 */
  level: number;
}

export interface SpeakerEvents {
  start?: (owner: string, text: string) => void;
  idle?: (owner: string) => void;
  error?: (owner: string, message: string) => void;
  /**
   * `owner`'s words can't be spoken (the computer's `voice_unavailable`: signed out, the minutes ran out, the voice
   * can't be reached): asked once, what of it wasn't played yet is dropped, and whoever shows it is told once.
   */
  unspoken?: (owner: string, why: SpeechWhy, message: string) => void;
}

/** why a reply isn't spoken (the desktop's `VoiceSpeechWhy`) */
export type SpeechWhy = 'signed_out' | 'allowance' | 'unreachable' | 'off' | 'failed';
const WHYS: readonly SpeechWhy[] = ['signed_out', 'allowance', 'unreachable', 'off', 'failed'];

/** What a `voice_unavailable` error from the computer says, or null for any other failure. */
export function unspokenWhy(e: unknown): SpeechWhy | null {
  const err = e as { code?: unknown; data?: { why?: unknown } | null } | null;
  if (!err || err.code !== 'voice_unavailable') return null;
  const why = err.data?.why;
  return WHYS.includes(why as SpeechWhy) ? (why as SpeechWhy) : 'failed';
}

type ReadyAudio = { streamed: true } | { streamed: false; clip: number; durationMs: number };
interface Job extends Part { audio?: Promise<ReadyAudio | null>; stream?: StreamedSpeech }

const IDLE: Reading = { owner: null, text: '', level: 0 };

export class Speaker {
  private queue: Job[] = [];
  private gen = 0;
  private pumping = false;
  private listeners = new Set<SpeakerEvents>();
  private watchers = new Set<(r: Reading) => void>();
  private current: { clip: number; done: () => void } | null = null;
  private reading: Reading = IDLE;
  private ducked = false;
  /** the readings already told they can't be spoken (the newest few) */
  private told = new Set<string>();

  constructor(private readonly voice: SpeakerVoice, private readonly timers: { setTimeout: (fn: () => void, ms: number) => unknown; clearTimeout: (t: unknown) => void } = { setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (t) => clearTimeout(t as ReturnType<typeof setTimeout>) }) {
    voice.onPlayback((e) => {
      const c = this.current;
      if (!c || e.clip !== c.clip) return;
      if (e.state === 'level') this.setReading({ level: playbackLevel(e.db) });
      else if (e.state === 'end' || e.state === 'error') c.done();
    });
  }

  get state(): Reading { return this.reading; }
  watch(fn: (r: Reading) => void): () => void { this.watchers.add(fn); return () => { this.watchers.delete(fn); }; }
  private setReading(patch: Partial<Reading>): void {
    this.reading = { ...this.reading, ...patch };
    for (const w of this.watchers) w(this.reading);
  }

  on(events: SpeakerEvents): () => void {
    this.listeners.add(events);
    return () => { this.listeners.delete(events); };
  }

  private emit<K extends keyof SpeakerEvents>(kind: K, ...args: Parameters<NonNullable<SpeakerEvents[K]>>): void {
    for (const l of this.listeners) (l[kind] as ((...a: unknown[]) => void) | undefined)?.(...args);
  }

  /** Queue words to read (plain text, as `speechText` gives). */
  enqueue(owner: string, text: string, language: SpeechLanguage, o: { live?: boolean; voice?: string; botId?: string } = {}): void {
    const t = text.trim();
    if (!t) return;
    // more of a reading under way follows on from its last part; only a reading's first words are cut short
    const last = this.queue[this.queue.length - 1];
    for (const part of speechChunks(t, language, last && last.owner === owner ? { after: last.text.length } : {})) {
      this.queue.push({ owner, text: part, language, ...(o.live ? { live: true } : {}), ...(o.voice ? { voice: o.voice } : {}), ...(o.botId ? { botId: o.botId } : {}) });
    }
    this.prefetch();
    void this.pump();
  }

  /** Something of `owner`'s (anyone's, without one) is queued or playing. */
  busy(owner?: string): boolean { return this.queue.some((j) => !owner || j.owner === owner); }

  /** Stop reading (only `owner`'s words, when given). */
  stop(owner?: string): void {
    const hit = (j: Job) => !owner || j.owner === owner;
    if (!this.queue.some(hit)) return;
    const owners = new Set(this.queue.filter(hit).map((j) => j.owner));
    const head = this.queue[0]!;
    const dropped = this.queue.filter(hit);
    this.queue = this.queue.filter((j) => !hit(j));
    // what was made for them isn't played
    for (const j of dropped) {
      if (j !== head) {
        j.stream?.cancel();
        void j.audio?.then((a) => { if (a && !a.streamed) this.voice.drop(a.clip); });
      }
    }
    if (hit(head)) {
      this.gen++;
      this.pumping = false;
      head.stream?.cancel();
      this.voice.stop();
      this.current?.done();
      this.current = null;
      this.duck(false);
      this.setReading(IDLE);
    }
    for (const o of owners) this.emit('idle', o);
    if (this.queue.length) void this.pump();
  }

  duck(on: boolean): void {
    if (this.ducked === on) return;
    this.ducked = on;
    this.voice.duck(on);
  }

  /** the part after the one playing is made now, parts behind it joined to it (the desktop's rule) */
  private prefetch(): void {
    for (const k of [0, 1]) {
      if (k === 1 && this.queue[0]?.stream && this.reading.owner !== this.queue[0].owner) continue;
      const job = this.queue[k];
      if (!job || job.audio) continue;
      const max = k ? Math.min(SPEECH_PART_MAX, Math.max(SPEECH_FIRST_PART_MAX, this.queue[k - 1]!.text.length * SPEECH_PART_GROWTH)) : SPEECH_FIRST_PART_MAX;
      while (this.queue[k + 1] && this.queue[k + 1]!.owner === job.owner && !this.queue[k + 1]!.audio
        && job.text.length + 1 + this.queue[k + 1]!.text.length <= max) {
        job.text += ` ${this.queue.splice(k + 1, 1)[0]!.text}`;
      }
      job.audio = this.synth(job);
    }
  }

  private async synth(job: Job): Promise<ReadyAudio | null> {
    for (let attempt = 1; ; attempt++) {
      if (!this.queue.includes(job)) return null;
      let st: StreamedSpeech | null = null;
      try {
        st = job.live && this.voice.stream ? this.voice.stream(job) : null;
        if (st) {
          job.stream = st;
          return await st.ready;
        }
        job.stream = undefined;
        return { streamed: false, ...(await this.voice.make(job)) };
      } catch (e) {
        st?.cancel();
        if (job.stream === st) job.stream = undefined;
        const wanted = this.queue.includes(job);
        // the voice isn't there for this account or right now: asking again changes nothing
        const why = unspokenWhy(e);
        if (why) {
          if (wanted) this.unspoken(job, why, e instanceof Error ? e.message : String(e));
          return null;
        }
        if (wanted && attempt < SPEAK_TRIES) continue;
        if (wanted) this.emit('error', job.owner, e instanceof Error ? e.message : String(e));
        return null;
      }
    }
  }

  /** `job`'s reading can't be spoken: its parts not yet playing leave the queue, and whoever shows it is told once. */
  private unspoken(job: Job, why: SpeechWhy, message: string): void {
    const head = this.queue[0];
    const dropped = this.queue.filter((j) => j !== job && j !== head && j.owner === job.owner);
    this.queue = this.queue.filter((j) => !dropped.includes(j));
    for (const j of dropped) {
      j.stream?.cancel();
      void j.audio?.then((a) => { if (a && !a.streamed) this.voice.drop(a.clip); });
    }
    if (this.told.has(job.owner)) return;
    this.told.add(job.owner);
    if (this.told.size > 50) this.told.delete(this.told.values().next().value!);
    this.emit('unspoken', job.owner, why, message);
  }

  private async pump(): Promise<void> {
    if (this.pumping) return;
    this.pumping = true;
    const gen = this.gen;
    while (gen === this.gen && this.queue.length) {
      this.prefetch();
      const job = this.queue[0]!;
      const audio = await job.audio!;
      if (gen !== this.gen) {
        job.stream?.cancel();
        if (audio && !audio.streamed) this.voice.drop(audio.clip);
        return;
      }
      if (audio) {
        this.emit('start', job.owner, job.text);
        this.setReading({ owner: job.owner, text: job.text, level: 0 });
        this.prefetch();
        if (audio.streamed && job.stream) {
          await job.stream.play((db) => {
            if (gen === this.gen) this.setReading({ level: playbackLevel(db) });
          });
        } else if (!audio.streamed) {
          await this.play(audio);
        }
        if (gen !== this.gen) return;
      }
      this.queue.shift();
      if (!this.queue.length) this.setReading(IDLE);
      if (!this.queue.some((j) => j.owner === job.owner)) this.emit('idle', job.owner);
    }
    if (gen === this.gen) this.pumping = false;
  }

  private play(audio: { clip: number; durationMs: number }): Promise<void> {
    return new Promise<void>((resolve) => {
      let timer: unknown = null;
      const done = () => {
        if (this.current?.clip === audio.clip) this.current = null;
        if (timer !== null) this.timers.clearTimeout(timer);
        resolve();
      };
      this.current = { clip: audio.clip, done };
      // one that never finishes playing (the output went away) is let go
      timer = this.timers.setTimeout(done, audio.durationMs + STALL_MS);
      this.voice.play(audio.clip);
    });
  }
}
