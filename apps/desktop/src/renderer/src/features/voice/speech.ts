// Reading aloud in this window. One speaker for the app: texts queue up by owner (a reply's message id, or a preview),
// each part goes to `voice.speak` (nothing is stored; asked as WAV, which needs no encoding or decoding, and in voice
// mode as a live reading, with fewer model passes) and plays through Web Audio while the next part is already being
// made (a pipeline of one), so the voice runs on without gaps. Small parts queued meanwhile join into one request, no
// more than a few times the part before it (reading it takes less time than playing that one, so no gap opens).
// A part that fails to be made is asked for once more, then skipped (an `error` event, never a stalled queue), and
// one that never finishes playing is let go. `duck` lowers the voice while voice mode checks whether you cut in.
// LABIB: a call's part is heard while it is made: it is asked for with a `stream` id, its audio comes as
// `voice.speak.audio` events and plays from the first piece on, each next one set to start where the last ends; a
// part stopped (you talked over it) tells the computer, so the server stops its voice and counts only what it made.
// `useReading` tells what is being read now and how loud it is, for the voice panel's waveform.
import { create } from 'zustand';
import { SPEECH_FIRST_PART_MAX, SPEECH_PART_GROWTH, SPEECH_PART_MAX, speechChunks, speechLanguage, speechText } from '@appubot/chat-core';
import { SPEECH_LANGUAGES, type SpeechLanguage, type SpeechVoice } from '@appubot/protocol';
import { GatewayError, errorMessage, gateway, localGateway, rpc } from '../../lib/gateway';
import { getState } from '../../lib/store';
import { LEVEL_INTERVAL_MS } from './levels';
import { analyserLevel, fromBase64 } from './audio';
import { DUCK_GAIN } from './bargeIn';
import { voiceLog } from './voiceLog';
import { voiceNotice } from '@labib/ui/voiceCloud'; // LABIB: cloud voice's fallback line
import { pushToast } from '../../lib/store'; // LABIB
import { speechWhyOf, type VoiceSpeechWhy } from '@labib/ui/voiceSpeech'; // LABIB: a reply the voice can't speak

/** times a part is asked for before it is skipped */
export const SPEAK_TRIES = 2;
/** a part still playing this long after its length has stalled (the output went away): it is let go */
export const STALL_MS = 3000;
/** how quickly ducking takes hold (s, the gain's time constant) */
const DUCK_TIME = 0.04;

export interface Reading {
  /** whose words are playing (a message id, or 'preview'); null when nothing is */
  owner: string | null;
  /** the part playing now */
  text: string;
  paused: boolean;
  /** the voice's loudness now, 0..1 */
  level: number;
  /** when the part now playing started (ms, wall clock) */
  startedAt: number;
}

const IDLE: Reading = { owner: null, text: '', paused: false, level: 0, startedAt: 0 };
export const useReading = create<Reading>(() => IDLE);

/** LABIB: a part's audio as it comes: buffers to play in order, more of them until `done`. */
interface Clip {
  buffers: AudioBuffer[];
  /** no more will come */
  done: boolean;
  /** its length so far (ms) */
  ms: number;
  /** more came, or it is done (the player's) */
  onMore: (() => void) | null;
  /** it isn't wanted any more: the computer is told to stop making it */
  cancel(): void;
}

/** LABIB: who waits for which streamed reading's audio (`voice.speak.audio`), by its id */
const streams = new Map<string, (p: { seq: number; audio: string; sampleRate: number }) => void>();
const hooked = new WeakSet<object>();
/** The computers that may read (the one on screen, this one) send their audio events here; hooked once each. */
function hookAudio(): void {
  for (const get of [gateway, localGateway]) {
    try {
      const g = get();
      if (hooked.has(g)) continue;
      hooked.add(g);
      g.onAny((event, payload) => {
        if (event !== 'voice.speak.audio') return;
        const p = payload as { stream: string; seq: number; audio: string; sampleRate: number };
        streams.get(p.stream)?.(p);
      });
    } catch { /* not connected yet */ }
  }
}
const streamId = (): string => `sp_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;

/** 16-bit PCM as a buffer to play (the context plays any rate). */
function pcmBuffer(ac: AudioContext, b64: string, sampleRate: number): AudioBuffer | null {
  const pcm = new Int16Array(fromBase64(b64));
  if (!pcm.length) return null;
  const buf = ac.createBuffer(1, pcm.length, sampleRate);
  const out = buf.getChannelData(0);
  for (let i = 0; i < pcm.length; i++) out[i] = pcm[i]! / 32768;
  return buf;
}

interface Job {
  owner: string;
  text: string;
  language: SpeechLanguage;
  voice?: SpeechVoice;
  /** a live conversation's reading: sooner, a little less polish */
  live?: boolean;
  /** LABIB: the bot whose reply this is: the computer reads it in that bot's own voice (cloud voice) */
  botId?: string;
  audio?: Promise<Clip | null>;
  /** LABIB: its audio being made (set as soon as it is asked for) */
  clip?: Clip;
}

export interface SpeakerEvents {
  /** a part of `owner`'s starts playing */
  start?: (owner: string, text: string) => void;
  /** LABIB: the first audio of a part of `owner`'s arrived here (it plays once its turn comes) */
  arrived?: (owner: string) => void;
  /** nothing of `owner`'s is left to play (it ran out, or was stopped) */
  idle?: (owner: string) => void;
  error?: (owner: string, message: string) => void;
  /**
   * LABIB: `owner`'s words can't be spoken (`voice_unavailable`: signed out, the minutes ran out, the voice can't be
   * reached). Asked once, never again for that reading; what of it wasn't played yet is dropped. A listener that
   * shows it itself answers true (a call writes the reply on its board); otherwise the reason is one quiet toast.
   */
  unspoken?: (owner: string, why: VoiceSpeechWhy, message: string) => boolean | void;
}

let ctx: AudioContext | null = null;
/** Its own audio context, so pausing a reading never stops the microphone's meter; small buffers, so it starts at once. */
function playback(): AudioContext {
  if (!ctx || ctx.state === 'closed') ctx = new AudioContext({ latencyHint: 'interactive' });
  return ctx;
}

/** the dev mock's readings: silences as long as the voice would take */
const silences = new WeakSet<AudioBuffer>();

const isLanguage = (x: string): x is SpeechLanguage => (SPEECH_LANGUAGES as readonly string[]).includes(x);

/** The language to read a text in: the one Settings › Voice names, else guessed from the text. */
/**
 * Who reads aloud: the computer on screen, unless voice mode says this Mac does (another computer's chat whose own
 * voice isn't there yet: macVoice.ts).
 */
let speakCall: typeof rpc = rpc;
// LABIB: cloud voice's fallback line, and the voice chosen for the call
/** the voice picked for the computer that reads (`readingVoice`); unset: the one on screen's */
let pickedVoice: () => SpeechVoice | undefined = () => getState().settings?.voice.voice;
export function readThrough(call: typeof rpc | null, voice?: () => SpeechVoice | undefined): void {
  speakCall = call ?? rpc;
  pickedVoice = voice ?? (() => getState().settings?.voice.voice);
}

export function readingLanguage(text: string): SpeechLanguage {
  const set = getState().settings?.voice.language ?? 'auto';
  return speechLanguage(text, isLanguage(set) ? set : 'en');
}

export class Speaker {
  private queue: Job[] = [];
  private gen = 0;
  private pumping = false;
  /** what plays now and what is set to play after it (LABIB: a part is several pieces) */
  private sources = new Set<AudioBufferSourceNode>();
  private playing: Clip | null = null;
  private finish: (() => void) | null = null;
  private analyser: AnalyserNode | null = null;
  private gain: GainNode | null = null;
  private ducked = false;
  private meter: ReturnType<typeof setInterval> | null = null;
  private listeners = new Set<SpeakerEvents>();
  /** LABIB: the readings already told they can't be spoken (the newest few) */
  private unspokenOwners = new Set<string>();

  on(events: SpeakerEvents): () => void {
    this.listeners.add(events);
    return () => { this.listeners.delete(events); };
  }

  /** Queue words to read (already plain text, as `speechText` gives); `live`: voice mode's conversation; `voice`: another than the settings' (a sample). */
  enqueue(owner: string, text: string, language: SpeechLanguage, o: { live?: boolean; voice?: SpeechVoice; /* LABIB */ botId?: string } = {}): void {
    const t = text.trim();
    if (!t) return;
    // LABIB: a bot's reply names no voice, so the computer picks the bot's own (else the settings' voice, as here)
    const voice = o.voice ?? (o.botId ? undefined : pickedVoice());
    // more of a reading under way follows on from its last part; only a reading's first words are cut short
    const last = this.queue[this.queue.length - 1];
    // LABIB: cloud voice's fallback line, and the voice chosen for the call
    for (const part of speechChunks(t, language, last && last.owner === owner ? { after: last.text.length } : {})) this.queue.push({ owner, text: part, language, ...(voice ? { voice } : {}), ...(o.live ? { live: true } : {}), ...(o.botId ? { botId: o.botId } : {}) /* LABIB */ });
    this.prefetch();
    void this.pump();
  }

  /** Read a whole Markdown reply. */
  read(owner: string, markdown: string): void {
    const words = speechText(markdown);
    this.enqueue(owner, words, readingLanguage(words));
  }

  /** Something of `owner`'s (anyone's, without one) is queued or playing. */
  busy(owner?: string): boolean {
    return this.queue.some((j) => !owner || j.owner === owner);
  }

  /** Stop reading (only `owner`'s words, when given: another owner's reading goes on). */
  stop(owner?: string): void {
    const hit = (j: Job) => !owner || j.owner === owner;
    if (!this.queue.some(hit)) return;
    const owners = new Set(this.queue.filter(hit).map((j) => j.owner));
    const head = this.queue[0]!;
    // LABIB: parts still being made aren't wanted: the computer stops them (the one playing is stopped by `halt`)
    for (const j of this.queue) if (hit(j) && j !== head) j.clip?.cancel();
    this.queue = this.queue.filter((j) => !hit(j));
    if (hit(head)) {
      this.gen++;
      this.pumping = false;
      this.halt();
      this.duck(false);
      if (useReading.getState().paused) void playback().resume();
      useReading.setState(IDLE);
    }
    for (const o of owners) this.emit('idle', o);
    if (this.queue.length) void this.pump();
  }

  pause(): void {
    if (!this.sources.size) return;
    void playback().suspend();
    useReading.setState({ paused: true });
  }

  resume(): void {
    void playback().resume();
    useReading.setState({ paused: false });
  }

  /** Lowers the voice to `DUCK_GAIN` (it goes on playing), or brings it back; parts that start meanwhile follow. */
  duck(on: boolean): void {
    if (this.ducked === on) return;
    this.ducked = on;
    const g = this.gain;
    if (!g) return;
    const now = playback().currentTime;
    g.gain.cancelScheduledValues(now);
    g.gain.setTargetAtTime(on ? DUCK_GAIN : 1, now, DUCK_TIME);
  }

  private emit<K extends keyof SpeakerEvents>(kind: K, ...args: Parameters<NonNullable<SpeakerEvents[K]>>): void {
    for (const l of this.listeners) (l[kind] as ((...a: unknown[]) => void) | undefined)?.(...args);
  }

  /**
   * The part after the one playing is made now; parts queued behind it join it (same owner), up to a part's size and
   * `SPEECH_PART_GROWTH` times the part before it, so it is read before that one has finished playing.
   */
  private prefetch(): void {
    for (const k of [0, 1]) {
      const job = this.queue[k];
      if (!job || job.audio) continue;
      // the head with nothing playing is what is heard first: short
      const max = k ? Math.min(SPEECH_PART_MAX, Math.max(SPEECH_FIRST_PART_MAX, this.queue[k - 1]!.text.length * SPEECH_PART_GROWTH)) : SPEECH_FIRST_PART_MAX;
      while (this.queue[k + 1] && this.queue[k + 1]!.owner === job.owner && !this.queue[k + 1]!.audio
        && job.text.length + 1 + this.queue[k + 1]!.text.length <= max) {
        job.text += ` ${this.queue.splice(k + 1, 1)[0]!.text}`;
      }
      job.audio = this.synth(job);
    }
  }

  /** A part's audio: asked for up to `SPEAK_TRIES` times; null (and an `error` event) when it can't be had. */
  private async synth(job: Job): Promise<Clip | null> {
    for (let attempt = 1; ; attempt++) {
      try {
        return await this.speakOnce(job);
      } catch (e) {
        const message = errorMessage(e);
        // stopped meanwhile: nobody waits for it
        const wanted = this.queue.includes(job);
        // LABIB: the voice isn't there for this account or right now: asking again changes nothing
        if (e instanceof GatewayError && e.code === 'voice_unavailable') {
          voiceLog('speak unavailable', { owner: job.owner, chars: job.text.length, why: speechWhyOf(e.data) });
          if (wanted) this.unspoken(job, speechWhyOf(e.data), message);
          return null;
        }
        if (wanted && attempt < SPEAK_TRIES) {
          voiceLog('speak failed, trying again', { owner: job.owner, chars: job.text.length, message });
          continue;
        }
        voiceLog('speak failed, part skipped', { owner: job.owner, chars: job.text.length, message });
        if (wanted) this.emit('error', job.owner, message);
        return null;
      }
    }
  }

  /**
   * LABIB: `job`'s reading can't be spoken: the parts of it not yet playing leave the queue (the one playing ends by
   * itself, and `job` as the pump reaches it), then whoever shows it is told, once per reading.
   */
  private unspoken(job: Job, why: VoiceSpeechWhy, message: string): void {
    const head = this.queue[0];
    for (const j of this.queue) if (j !== job && j !== head && j.owner === job.owner) j.clip?.cancel();
    this.queue = this.queue.filter((j) => j === job || j === head || j.owner !== job.owner);
    if (this.unspokenOwners.has(job.owner)) return;
    this.unspokenOwners.add(job.owner);
    if (this.unspokenOwners.size > 50) this.unspokenOwners.delete(this.unspokenOwners.values().next().value!);
    let shown = false;
    for (const l of this.listeners) if (l.unspoken?.(job.owner, why, message) === true) shown = true;
    if (!shown) pushToast({ title: message, level: 'info' });
  }

  /**
   * A part asked for: answers once there is something to play. A call's part (`live`) is asked for as a stream, so
   * that is its first piece (LABIB); any other, or a computer that can't stream, its whole audio.
   */
  private speakOnce(job: Job): Promise<Clip> {
    const ac = playback();
    const call = speakCall;
    const id = job.live ? streamId() : null;
    const t0 = performance.now();
    let firstMs: number | null = null;
    let stopped = false;
    let off = (): void => undefined;
    const clip: Clip = {
      buffers: [], done: false, ms: 0, onMore: null,
      cancel: () => {
        if (clip.done || stopped) return;
        stopped = true;
        off();
        clip.done = true;
        try { if (id) void call('voice.speak.stop', { stream: id }).catch(() => undefined); } catch { /* not connected */ }
      },
    };
    job.clip = clip;
    return new Promise<Clip>((resolve, reject) => {
      const add = (buf: AudioBuffer | null): void => {
        if (!buf || stopped) return;
        clip.buffers.push(buf);
        clip.ms += buf.duration * 1000;
        if (firstMs === null) {
          firstMs = Math.round(performance.now() - t0);
          this.emit('arrived', job.owner);
          resolve(clip);
        }
        clip.onMore?.();
      };
      if (id) {
        hookAudio();
        streams.set(id, (p) => add(pcmBuffer(ac, p.audio, p.sampleRate)));
        off = () => { streams.delete(id); };
      }
      call('voice.speak', { text: job.text, language: job.language, format: 'wav', ...(job.live ? { live: true } : {}), ...(id ? { stream: id } : {}), ...(job.voice ? { voice: job.voice } : {}), ...(job.botId ? { botId: job.botId } : {}) /* LABIB */ }, { timeoutMs: job.live ? 30_000 : 60_000 })
        .then(async (res) => {
          voiceNotice(res.notice, (t) => pushToast(t)); // LABIB: the cloud provider failed and this computer read it: one quiet line (the toast looked up only then)
          if (!res.streamed) {
            // the dev mock has no voice: a silence as long as the reading would be
            if (!res.audio) {
              const silence = ac.createBuffer(1, Math.max(1, Math.round((res.durationMs / 1000) * ac.sampleRate)), ac.sampleRate);
              silences.add(silence);
              add(silence);
            } else add(await ac.decodeAudioData(fromBase64(res.audio)));
          }
          // LABIB: one line per part of a call, for the turn's timing: sizes and times, never the words
          if (job.live) {
            const sv = res.timing?.server;
            voiceLog('speech', {
              chars: job.text.length, streamed: !!res.streamed, pieces: clip.buffers.length, firstMs: firstMs ?? undefined, allMs: Math.round(performance.now() - t0), audioMs: Math.round(res.durationMs),
              computerFirstMs: res.timing?.firstMs ?? undefined, ...(sv ? { serverSession: sv.warm ? 'ready' : 'opened', serverReadyMs: sv.readyMs, serverFirstMs: sv.firstMs ?? undefined, serverAllMs: sv.totalMs } : {}), ...(res.cut ? { cut: true } : {}),
            });
          }
          if (firstMs === null && !stopped) throw new Error('The answer held no audio.');
          clip.done = true;
          clip.onMore?.();
        })
        .catch((e: unknown) => {
          // it broke off after its first words were heard: the part is short, not failed
          if (firstMs !== null) { voiceLog('speak broke off', { owner: job.owner, message: errorMessage(e), ms: Math.round(clip.ms) }); clip.done = true; clip.onMore?.(); }
          else { clip.done = true; reject(e instanceof Error ? e : new Error(String(e))); }
        })
        .finally(() => off());
    });
  }

  private async pump(): Promise<void> {
    if (this.pumping) return;
    this.pumping = true;
    const gen = this.gen;
    while (gen === this.gen && this.queue.length) {
      this.prefetch();
      const job = this.queue[0]!;
      const clip = await job.audio!;
      if (gen !== this.gen) return;
      if (clip) {
        this.emit('start', job.owner, job.text);
        await this.play(job, clip, gen);
        if (gen !== this.gen) return;
      }
      this.queue.shift();
      if (!this.queue.length) useReading.setState(IDLE);
      // that owner's reading ran out (more of a streaming reply may still come)
      if (!this.queue.some((j) => j.owner === job.owner)) this.emit('idle', job.owner);
    }
    // a stop meanwhile may have let a new loop start: that one owns the flag now
    if (gen === this.gen) this.pumping = false;
  }

  private play(job: Job, clip: Clip, gen: number): Promise<void> {
    const ac = playback();
    if (!this.analyser || !this.gain) {
      // source → gain (ducking) → analyser (the level, as heard) → speakers
      this.gain = ac.createGain();
      this.gain.gain.value = this.ducked ? DUCK_GAIN : 1;
      this.analyser = ac.createAnalyser();
      this.analyser.fftSize = 512;
      this.gain.connect(this.analyser);
      this.analyser.connect(ac.destination);
    }
    const analyser = this.analyser;
    const gain = this.gain;
    const sources = this.sources;
    this.playing = clip;
    const { paused } = useReading.getState();
    useReading.setState({ owner: job.owner, text: job.text, paused, level: 0, startedAt: Date.now() });
    const samples = new Float32Array(analyser.fftSize);
    // the mock's silence still moves the bars a little, so the panel can be looked at
    const silent = silences.has(clip.buffers[0]!);
    // how long it has played, not counting a pause: past its length (and `STALL_MS`) it has stalled
    let playedMs = 0;
    if (this.meter) clearInterval(this.meter);
    this.meter = setInterval(() => {
      const held = useReading.getState().paused;
      const level = silent ? 0.25 + 0.2 * Math.sin(Date.now() / 140) * Math.sin(Date.now() / 370) : analyserLevel(analyser, samples);
      useReading.setState({ level: held ? 0 : level });
      if (held) return;
      if (ac.state === 'suspended') void ac.resume().catch(() => undefined);
      playedMs += LEVEL_INTERVAL_MS;
      // (a part still being made can't be told from one that plays on: its own wait for audio ends it)
      if (clip.done && playedMs > clip.ms + STALL_MS && gen === this.gen && this.playing === clip) {
        voiceLog('reading stalled, part let go', { owner: job.owner, ms: Math.round(clip.ms), output: ac.state });
        this.emit('error', job.owner, 'The voice stopped playing.');
        this.halt();
      }
    }, LEVEL_INTERVAL_MS);
    return new Promise<void>((resolve) => {
      this.finish = resolve;
      // where the next piece starts (the context's clock), and how many were set to play
      let at = 0;
      let taken = 0;
      const ended = (): void => {
        if (!clip.done || taken < clip.buffers.length || sources.size) return;
        if (gen === this.gen && this.playing === clip) this.halt();
        resolve();
      };
      // LABIB: each piece starts where the one before ends (now, when that has passed: the voice caught up with its making)
      const feed = (): void => {
        if (this.playing !== clip) return;
        while (taken < clip.buffers.length) {
          const src = ac.createBufferSource();
          src.buffer = clip.buffers[taken++]!;
          src.connect(gain);
          sources.add(src);
          src.onended = () => { sources.delete(src); src.disconnect(); ended(); };
          const when = Math.max(at, ac.currentTime);
          at = when + src.buffer.duration;
          src.start(when);
        }
        ended();
      };
      clip.onMore = feed;
      if (!paused) void ac.resume().catch(() => undefined);
      feed();
    });
  }

  /** Silences what plays and lets its promise go. */
  private halt(): void {
    const clip = this.playing;
    this.playing = null;
    if (clip) { clip.onMore = null; clip.cancel(); }
    for (const src of this.sources) {
      src.onended = null;
      try { src.stop(); } catch { /* not started */ }
      src.disconnect();
    }
    this.sources.clear();
    if (this.meter) { clearInterval(this.meter); this.meter = null; }
    useReading.setState({ level: 0 });
    this.finish?.();
    this.finish = null;
  }
}

export const speaker = new Speaker();
