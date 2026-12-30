/**
 * Voice: speech for every client (this window, a phone app, Telegram). LABIB: this computer hears, on the CPU in a host
 * process of its own (`voiceHost`): with TinyASR, which tells Arabic and English apart by itself and comes by itself the
 * first time something has to be heard (70 MB; a cloud computer has nobody to press Download), or with Cohere Transcribe
 * for another language picked in Settings › Voice (688 MB, only when asked for). Models are downloaded once into
 * `<dataDir>/voice-models` and sha256-checked; what is heard here is sent nowhere. Labib's server
 * reads replies aloud (`voiceSpeech.ts`). Audio comes in as 16 kHz PCM, OGG/Opus (a Telegram voice note) or anything
 * the desktop decodes (`deps.decodeAudio`); replies go out as OGG/Opus (`audio/opus.ts`), or as WAV for a live
 * conversation. `warm` loads the model ahead and keeps it loaded while a conversation goes on (a lease the engine honours).
 *
 * The model's files are `VoiceModelsStore`'s (`voiceModels.ts`), the process `HostVoiceEngine`'s (`voiceEngine.ts`;
 * `deps.voiceEngine` in tests). Every change of a model's state or of what runs goes out as `voice.status`.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { FileAttachment, SpeechLanguage, SpeechVoice, VoiceModelId, VoiceSttModelId, VoiceStatus } from '@appubot/protocol';
import { DEFAULT_VOICE_STT_MODEL, VOICE_MAX_SECONDS, VOICE_MODELS, VOICE_OFFER, VOICE_PCM_RATE, VOICE_WARM_MS, hearingModel, hearsLanguage, sttLanguageFor, voiceModelInfo } from '@appubot/protocol';
import type { CoreCtx } from '../context';
// LABIB: cloud voice (voiceCloud.ts) and agents' homes outside the core's data (B.4)
import { agentDirOf } from '../context';
import { RpcError, errMsg } from '../util';
import { durationMs, pcmToWav, resample, wavDecode } from '../audio/pcm';
import { decodeOggOpus, encodeOggOpus } from '../audio/opus';
import { VoiceModelsStore } from './voiceModels';
import { HostVoiceEngine, VoiceEngineError } from './voiceEngine';
import { VoiceCloudService } from './voiceCloud'; // LABIB: cloud voice by API (contract 3)
import { VoiceSpeechService, type StreamedReading } from './voiceSpeech'; // LABIB: spoken replies from Labib's server
import { VoiceLiveService } from './voiceLive'; // LABIB: live calls (item 83)

export interface TranscribeInput {
  audio: Uint8Array;
  /** `pcm16`: 16 kHz mono 16-bit little-endian; `ogg`: OGG/Opus; `encoded`: anything `deps.decodeAudio` reads (`mimeType`) */
  format: 'pcm16' | 'ogg' | 'encoded';
  mimeType?: string;
  /** overrides `settings.voice.language` */
  language?: string;
}
export interface TranscribeResult { text: string; durationMs: number; /** LABIB: the cloud provider failed and this computer heard it */ notice?: string }

export interface SpeakInput {
  /** Markdown or plain text; read as words (chat-core `speechText`) */
  text: string;
  /** unsent: guessed from the text (chat-core `speechLanguage`) */
  language?: SpeechLanguage;
  /** a provider's voice (Settings › Voices); Labib's server reads in the agent's own */
  voice?: SpeechVoice;
  /** a live conversation's reading */
  live?: boolean;
  /** LABIB: the bot whose words these are, for its own voice (`Bot.voice`, voiceCloud.ts) */
  botId?: string;
}
export interface Reading { pcm16: Int16Array; sampleRate: number; durationMs: number; language: SpeechLanguage }
export interface SpeakResult { audio: Uint8Array; mimeType: 'audio/ogg' | 'audio/wav'; durationMs: number; language: SpeechLanguage; /** LABIB: the cloud provider failed and this computer read it */ notice?: string }

/** What runs the model: the voice host process (the app), or a fake (tests, `deps.voiceEngine`). */
export interface VoiceEngine {
  /** 16 kHz mono PCM → text. LABIB: `languages`: every one it may be, `language` first (TinyASR tells which) */
  transcribe(o: { model: VoiceSttModelId; pcm16: Int16Array; modelDir: string; language: string; languages?: string[] }): Promise<string>;
  /** loads the model ahead of its first use (optional) */
  warm?(o: { model: VoiceSttModelId; modelDir: string; language: string; languages?: string[] }): Promise<void>;
  /** keeps the loaded model up for `ms` from now, even idle (optional) */
  hold?(ms: number): void;
  shutdown(): Promise<void>;
}

/** Where the sherpa-onnx N-API addon is (its libraries beside it), or why this computer has none. */
export type VoiceRuntime =
  | {
    addonPath: string;
    /** the Node that runs the hosts (unsent: this process's own; an AppuBot computer's gateway runs on one its children can't start) */
    nodePath?: string;
  }
  | { error: string };

/** `voice.status` goes out at most this often while only progress moves */
const STATUS_MS = 250;
/** recordings past this many bytes aren't decoded (180 s of WAV at 48 kHz stereo is ~35 MB) */
const MAX_INPUT_BYTES = 40 * 1024 * 1024;
/** LABIB: how long a recording waits for TinyASR's download before whoever asked is told to try again */
const DOWNLOAD_WAIT_MS = 60_000;
/** LABIB: the model a recording is heard with, and the languages it may be in, the likeliest first */
interface Hearing { model: VoiceSttModelId; languages: string[] }

const tag = (b: Uint8Array, at: number): string => (b.byteLength >= at + 4 ? String.fromCharCode(b[at]!, b[at + 1]!, b[at + 2]!, b[at + 3]!) : '');
const isWav = (b: Uint8Array): boolean => tag(b, 0) === 'RIFF' && tag(b, 8) === 'WAVE';

export class VoiceService {
  private store: VoiceModelsStore;
  private engineInstance: VoiceEngine | null = null;
  /** recordings being heard now */
  private busy = 0;
  private lastEmit = 0;
  /** WAV copies made for `voice.convert`, by the source file's id (one per run; the file itself stays stored) */
  private converted = new Map<string, FileAttachment>();
  private lastShape = '';
  private trailing: NodeJS.Timeout | undefined;
  /** LABIB: cloud voice by API (voiceCloud.ts): the providers in Settings › Voices, and the fallback to this computer */
  readonly cloud: VoiceCloudService;
  /** LABIB: spoken replies from Labib's server, within the account's minutes (voiceSpeech.ts) */
  readonly speech: VoiceSpeechService;
  /** LABIB: live calls, speech to speech through Labib's server (item 83) */
  readonly live: VoiceLiveService;

  constructor(private ctx: CoreCtx) {
    this.cloud = new VoiceCloudService(ctx); // LABIB: cloud voice by API
    this.speech = new VoiceSpeechService(ctx); // LABIB
    this.live = new VoiceLiveService(ctx); // LABIB
    this.store = new VoiceModelsStore({
      root: join(agentDirOf(ctx.paths), 'voice-models'),
      fetch: () => ctx.deps.fetch ?? fetch,
      log: ctx.log,
      onChange: () => this.changed(),
    });
  }

  // LABIB (item 83, 2026-12-10): a live call needs no model here, so nothing is fetched at the start: the hearing model is
  // for dictation and voice notes, and comes with the first one (`modelHere`) or when asked for in Settings › Voice
  start(): void {
    this.store.sweep();
    const { supported, reason } = this.runtime();
    if (!supported) this.ctx.log.info(`voice: unavailable (${reason})`);
  }

  /** LABIB: a person's own speech providers are offered (`VOICE_OFFER`: they aren't) */
  private providers(): boolean { return (this.ctx.deps.voiceOffer ?? VOICE_OFFER).providers; }

  async shutdown(): Promise<void> {
    this.live.shutdown(); // LABIB
    clearTimeout(this.trailing);
    this.store.cancelAll();
    const engine = this.engineInstance;
    this.engineInstance = null;
    await engine?.shutdown();
  }

  status(): VoiceStatus {
    const { supported, reason } = this.runtime();
    return {
      supported,
      ...(reason ? { reason } : {}),
      // LABIB: a cloud computer runs TinyASR alone: it doesn't offer what it can't use
      models: VOICE_MODELS.filter((m) => !supported || this.runtime(m.id).supported).map((m) => ({ id: m.id, kind: 'stt', name: m.name, bytes: m.bytes, ...this.store.state(m.id) })),
      busy: { stt: this.busy > 0, tts: false },
    };
  }

  /**
   * it can hear or speak now. LABIB: speaking needs no model (a reply Labib's server can't speak is shown as text), and
   * TinyASR comes by itself with the first recording, so only another language's model has to be asked for first
   */
  ready(kind: 'stt' | 'tts'): boolean {
    if (kind === 'tts' || (this.providers() && this.cloud.using(kind))) return true;
    if (!this.runtime().supported) return false;
    const { model } = this.hearing();
    return model === DEFAULT_VOICE_STT_MODEL || (this.runtime(model).supported && this.store.onDisk(model));
  }

  /** this computer can hear speech at all */
  hears(): boolean {
    return this.runtime().supported;
  }

  download(id: VoiceModelId): VoiceStatus {
    const { supported, reason } = this.runtime(id);
    if (!supported) throw new RpcError('unsupported', reason ?? 'Voice is not available on this computer.');
    this.fetchModel(id);
    return this.status();
  }

  cancel(id: VoiceModelId): VoiceStatus {
    this.store.cancel(id);
    return this.status();
  }

  async remove(id: VoiceModelId): Promise<VoiceStatus> {
    if (this.store.downloading(id)) throw new RpcError('busy', `${voiceModelInfo(id).name} is downloading: cancel the download first.`);
    // the host stops below, so nothing may be running in it
    if (this.busy) throw new RpcError('busy', 'Voice is in use. Try again in a moment.');
    await this.store.settled(id);
    // the host keeps the model's files open (Windows can't delete them then); it starts again on the next use
    const engine = this.engineInstance;
    this.engineInstance = null;
    await engine?.shutdown().catch((e: unknown) => this.ctx.log.warn('voice: engine shutdown failed', errMsg(e)));
    try { this.store.remove(id); } catch (e) { throw new RpcError('busy', errMsg(e)); }
    return this.status();
  }

  /** downloads the speech model if it is missing (`only: 'voice'`: nothing, Labib's server speaks) */
  prepare(only?: 'voice' | 'speech'): VoiceStatus {
    if (this.runtime().supported && only !== 'voice') {
      const id = this.hearing().model;
      const st = this.store.state(id).phase;
      if (st === 'missing' || st === 'error') this.fetchModel(id);
    }
    return this.status();
  }

  async transcribe(o: TranscribeInput): Promise<TranscribeResult> {
    // LABIB: this computer hears (the one hearing model people get). Where a person's own providers are offered: the
    // one Settings › Voices picks hears it; with none, or when it fails, this computer does
    if (!this.providers()) return this.transcribeHere(o);
    return this.cloud.transcribe(o, (x) => this.decode(x), (x) => this.transcribeHere(x));
  }

  /** LABIB: this computer's own hearing (`transcribe` before cloud voice) */
  private async transcribeHere(o: TranscribeInput): Promise<TranscribeResult> {
    if (!this.runtime().supported) throw new RpcError('voice_not_ready', 'The speech model is not downloaded yet. Download it in Settings › Voice.');
    const pcm16 = await this.decode(o);
    const ms = durationMs(pcm16.length, VOICE_PCM_RATE);
    if (pcm16.length > VOICE_MAX_SECONDS * VOICE_PCM_RATE) {
      throw new RpcError('invalid_params', `Recordings can be ${VOICE_MAX_SECONDS / 60} minutes long at most.`);
    }
    if (!pcm16.length) return { text: '', durationMs: 0 };
    const { model, languages } = await this.modelHere(this.hearing(o.language), o.language);
    const text = await this.running(() => this.engine().transcribe({ model, pcm16, modelDir: this.store.dir(model), language: languages[0]!, languages }));
    return { text: text.replace(/\s+/g, ' ').trim(), durationMs: ms };
  }

  /**
   * Loads the speech model (if it is on disk) and keeps it loaded `VOICE_WARM_MS` from now, so a live conversation
   * never waits for it. Says whether it is loaded.
   */
  async warm(only?: 'voice' | 'speech', botId?: string): Promise<{ stt: boolean; tts: boolean }> {
    // LABIB: Labib's server speaks: it gets its voice ready too while a call is on, in the language spoken here
    if (only !== 'speech') {
      const said = this.ctx.s.settings.get().voice.language;
      this.speech.warm(/^[a-z]{2,3}$/.test(said) ? said : /^ar\b/i.test(this.ctx.deps.systemLanguage?.() ?? '') ? 'ar' : 'en', botId);
    }
    // a client that hears you itself asks for the voice alone (no speech model loaded for nothing)
    const { model, languages } = this.hearing();
    if (only === 'voice' || !this.runtime(model).supported || !this.store.onDisk(model)) return { stt: false, tts: false };
    const engine = this.engine();
    engine.hold?.(VOICE_WARM_MS);
    try {
      await engine.warm?.({ model, modelDir: this.store.dir(model), language: languages[0]!, languages });
      return { stt: true, tts: false };
    } catch (e) {
      this.ctx.log.warn('voice: warming the speech model failed', errMsg(e));
      return { stt: false, tts: false };
    }
  }

  /** LABIB: the streamed readings under way, by the id their caller made up (`voice.speak.stop` ends one) */
  private streams = new Map<string, AbortController>();

  /** LABIB: Labib's server reads, so a call's reading can be heard while it is made (`speakStreamed`) */
  streamsReadings(): boolean { return !this.providers() || !this.cloud.using('tts'); }

  /**
   * LABIB: a call's reading heard while it is made (`voice.speak`'s `stream`): each piece of audio goes to `send`
   * as Labib's server makes it, so the voice starts on the first piece instead of after the last. `send` answering
   * false (the link is too far behind) stops the reading. One log line per reading: sizes and times, never words.
   */
  async speakStreamed(o: SpeakInput, id: string, send: (seq: number, pcm16: Int16Array, sampleRate: number) => boolean): Promise<{ durationMs: number; language: SpeechLanguage; cut?: boolean; timing: StreamedReading['timing'] }> {
    if (this.streams.has(id)) throw new RpcError('invalid_params', 'That reading is already under way.');
    const stop = new AbortController();
    this.streams.set(id, stop);
    let seq = 0;
    try {
      const r = await this.speech.readStream(o, (pcm16, sampleRate) => { if (!send(seq++, pcm16, sampleRate)) stop.abort(); }, stop.signal);
      const t = r.timing;
      this.ctx.log.info(`voice: read ${r.words.length} chars as ${r.durationMs} ms in ${seq} pieces${r.cut ? ' (cut short)' : ''}: first audio here ${t.firstMs ?? '-'} ms, all ${t.totalMs} ms${t.server ? `; server: session ${t.server.warm ? 'ready ahead' : 'opened now'}, ready ${t.server.readyMs} ms, first audio ${t.server.firstMs ?? '-'} ms, all ${t.server.totalMs} ms` : ''}`);
      return { durationMs: r.durationMs, language: r.language, ...(r.cut ? { cut: true } : {}), timing: t };
    } finally {
      this.streams.delete(id);
    }
  }

  /** LABIB: `voice.speak.stop`: that reading ends now (the person talked over it) */
  stopStream(id: string): void { this.streams.get(id)?.abort(); }

  /** `o` read aloud: OGG/Opus (any client plays it, kept on messages), or a WAV that needs no encoding (`wav`) */
  async speak(o: SpeakInput & { format?: 'ogg' | 'wav' }): Promise<SpeakResult> {
    const { reading, notice } = await this.read(o);
    return { ...(o.format === 'wav' ? asWav(reading) : asOgg(reading)), ...(notice ? { notice } : {}) }; // LABIB: `notice`
  }

  /** speaks and keeps the audio as a `voice` part (`kind: 'reply'`) of that message, so every client can play it again */
  async speakForMessage(threadId: string, messageId: string, o: SpeakInput): Promise<SpeakResult & { file: FileAttachment }> {
    if (!this.ctx.s.threads.findMessage(threadId, messageId)) throw new RpcError('not_found', `Message not found: ${messageId}`);
    // LABIB: `botId`: the thread's bot, for its own voice; `notice`: the cloud provider failed
    const { reading, words, notice } = await this.read({ ...o, botId: o.botId ?? this.ctx.s.threads.get(threadId)?.botId });
    const result = { ...asOgg(reading), ...(notice ? { notice } : {}) };
    // no thread: a reply's reading is never copied into the bot's inbox
    const file = this.ctx.s.files.upload(result.audio, `reply-${new Date().toISOString().replace(/[:.]/g, '-')}.ogg`, 'audio/ogg', undefined, { voice: true }); // LABIB: never in Files (feedback 2026-12-20 #3)
    this.ctx.s.threads.appendPart(threadId, messageId, { type: 'voice', file, durationMs: result.durationMs, kind: 'reply', transcript: words });
    return { ...result, file };
  }

  /* ---------- internals ---------- */

  /**
   * whether this computer runs a speech model, and why not. LABIB: TinyASR (the default) runs wherever the voice host
   * does; only Cohere Transcribe needs sherpa-onnx's addon for this OS and chip
   */
  private runtime(id: VoiceModelId = DEFAULT_VOICE_STT_MODEL): { supported: boolean; reason?: string } {
    const none = (reason: string) => ({ supported: false, reason });
    if (!this.ctx.deps.voiceEngine && !(this.ctx.paths.voiceHostPath && existsSync(this.ctx.paths.voiceHostPath))) {
      return none('The speech runtime is missing from this build.');
    }
    if (id === DEFAULT_VOICE_STT_MODEL) return { supported: true };
    const rt = this.ctx.deps.voiceRuntime;
    if (!rt) return none('Voice is not available in this build.');
    if ('error' in rt) return none(rt.error);
    if (!existsSync(rt.addonPath)) return none('The speech runtime is missing from this build.');
    return { supported: true };
  }

  /**
   * LABIB: what hears a recording, by the language asked for or picked in Settings › Voice ('en-US' is 'en'). With none
   * picked TinyASR tells which of its own it is, the computer's own language first.
   */
  private hearing(asked?: string, only?: VoiceSttModelId): Hearing {
    const picked = asked ?? this.ctx.s.settings.get().voice.language;
    const model = only ?? hearingModel(picked);
    const first = sttLanguageFor(model, picked, this.ctx.deps.systemLanguage?.());
    const sure = model !== DEFAULT_VOICE_STT_MODEL || hearsLanguage(model, picked);
    return { model, languages: sure ? [first] : [first, ...voiceModelInfo(model).languages.filter((l) => l !== first)] };
  }

  /**
   * LABIB: `h` once its model is on this computer. TinyASR is fetched for the recording that needs it; where Cohere
   * Transcribe is already here (from before 2026-12-30) that one hears meanwhile, so nobody waits.
   */
  private async modelHere(h: Hearing, asked?: string): Promise<Hearing> {
    if (this.store.onDisk(h.model)) return h;
    if (!this.runtime(h.model).supported) throw new RpcError('voice_not_ready', 'This computer hears Arabic and English only.');
    if (h.model !== DEFAULT_VOICE_STT_MODEL) throw new RpcError('voice_not_ready', 'The speech model is not downloaded yet. Download it in Settings › Voice.');
    const coming = this.store.download(h.model);
    const before = VOICE_MODELS.find((m) => m.id !== h.model && this.runtime(m.id).supported && this.store.onDisk(m.id));
    if (before) {
      coming.catch(() => { /* the store keeps the error for status; logged there */ });
      return this.hearing(asked, before.id);
    }
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<void>((ok) => { timer = setTimeout(ok, DOWNLOAD_WAIT_MS); });
    try { await Promise.race([coming, late]); } catch (e) { throw new RpcError('voice_not_ready', errMsg(e)); } finally { clearTimeout(timer); }
    if (!this.store.onDisk(h.model)) throw new RpcError('voice_not_ready', 'Labib is still downloading what it needs to hear you. Try again in a minute.');
    return h;
  }

  private engine(): VoiceEngine {
    if (this.engineInstance) return this.engineInstance;
    const rt = this.ctx.deps.voiceRuntime && 'addonPath' in this.ctx.deps.voiceRuntime ? this.ctx.deps.voiceRuntime : undefined;
    if (this.ctx.deps.voiceEngine) this.engineInstance = this.ctx.deps.voiceEngine;
    else if (this.ctx.paths.voiceHostPath) {
      this.engineInstance = new HostVoiceEngine({ hostPath: this.ctx.paths.voiceHostPath, ...(rt ? { addonPath: rt.addonPath } : {}), ...(rt?.nodePath ? { execPath: rt.nodePath } : {}), log: this.ctx.log });
    } else throw new RpcError('unsupported', 'Voice is not available on this computer.');
    return this.engineInstance;
  }

  private fetchModel(id: VoiceModelId): void {
    void this.store.download(id).catch(() => { /* the store keeps the error for status; logged there */ });
  }

  /** runs `fn` as busy, saying so in `voice.status`, and turns the engine's failures into RPC errors */
  private async running<T>(fn: () => Promise<T>): Promise<T> {
    this.busy++;
    this.changed();
    try {
      return await fn();
    } catch (e) {
      throw toRpcError(e);
    } finally {
      this.busy--;
      this.changed();
    }
  }

  /**
   * LABIB: what `o` says, read by Labib's server within the account's minutes. When it can't, the failure stands
   * (`voice_unavailable`) and whoever asked shows the reply as text. Where a person's own providers are offered, the
   * one Settings › Voices picks reads it, and Labib's server when that fails (with a `notice`).
   */
  private read(o: SpeakInput): Promise<{ reading: Reading; words: string; notice?: string }> {
    return this.providers() ? this.cloud.read(o, (x) => this.speech.read(x)) : this.speech.read(o);
  }

  /**
   * A stored voice file as WAV (`voice.convert`): the original when it already is one, else decoded here (OGG/Opus by
   * our own decoder, the rest through `deps.decodeAudio`), written once as a file of its own and answered again next time.
   */
  async convert(fileId: string): Promise<FileAttachment> {
    const kept = this.converted.get(fileId);
    if (kept && this.ctx.s.files.getRecord(kept.id)) return kept;
    const rec = this.ctx.s.files.getRecord(fileId);
    if (!rec || !existsSync(rec.storedPath)) throw new RpcError('not_found', 'That recording is no longer on this computer.');
    const bytes = new Uint8Array(readFileSync(rec.storedPath));
    if (bytes.byteLength > MAX_INPUT_BYTES) throw new RpcError('invalid_params', 'That recording is too large.');
    if (isWav(bytes) || /wav/i.test(rec.mimeType)) return this.ctx.s.files.toAttachment(rec);
    const unreadable = (e: unknown) => new RpcError('invalid_params', `Could not read the recording: ${errMsg(e)}`);
    let out: { pcm16: Int16Array; sampleRate: number };
    if (tag(bytes, 0) === 'OggS' || /ogg|opus/i.test(rec.mimeType)) {
      try { out = decodeOggOpus(bytes); } catch (e) { throw unreadable(e); }
    } else {
      const decodeAudio = this.ctx.deps.decodeAudio;
      if (!decodeAudio) throw new RpcError('unsupported', 'Only WAV and OGG/Opus recordings can be converted here.');
      try { out = await decodeAudio(bytes, rec.mimeType || 'application/octet-stream'); } catch (e) { throw unreadable(e); }
    }
    const pcm = new Uint8Array(out.pcm16.buffer, out.pcm16.byteOffset, out.pcm16.byteLength);
    const wav = this.ctx.s.files.upload(pcmToWav(pcm, out.sampleRate), rec.name.replace(/\.[^.]+$/, '') + '.wav', 'audio/wav', undefined, { voice: true }); // LABIB: never in Files (feedback 2026-12-20 #3)
    this.converted.set(fileId, wav);
    return wav;
  }

  /** a recording as 16 kHz mono samples */
  private async decode(o: TranscribeInput): Promise<Int16Array> {
    const bytes = o.audio;
    if (bytes.byteLength > MAX_INPUT_BYTES) throw new RpcError('invalid_params', 'That recording is too large.');
    const unreadable = (e: unknown) => new RpcError('invalid_params', `Could not read the recording: ${errMsg(e)}`);
    if (o.format !== 'ogg' && (isWav(bytes) || /wav/i.test(o.mimeType ?? ''))) {
      let wav: ReturnType<typeof wavDecode>;
      try { wav = wavDecode(bytes); } catch (e) { throw unreadable(e); }
      return resample(wav.pcm16, wav.sampleRate, VOICE_PCM_RATE);
    }
    if (o.format === 'pcm16') {
      if (bytes.byteLength % 2) throw new RpcError('invalid_params', 'PCM audio must have an even number of bytes (16-bit samples).');
      if (bytes.byteLength / 2 > VOICE_MAX_SECONDS * VOICE_PCM_RATE) {
        throw new RpcError('invalid_params', `Recordings can be ${VOICE_MAX_SECONDS / 60} minutes long at most.`);
      }
      // a view needs an even offset: a pooled Buffer's often isn't
      return bytes.byteOffset % 2 ? new Int16Array(bytes.slice().buffer) : new Int16Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 2);
    }
    if (o.format === 'ogg') {
      let ogg: ReturnType<typeof decodeOggOpus>;
      try { ogg = decodeOggOpus(bytes); } catch (e) { throw unreadable(e); }
      return resample(ogg.pcm16, ogg.sampleRate, VOICE_PCM_RATE);
    }
    const decodeAudio = this.ctx.deps.decodeAudio;
    if (!decodeAudio) throw new RpcError('unsupported', 'Only PCM, WAV and OGG/Opus recordings can be read here.');
    let out: { pcm16: Int16Array; sampleRate: number };
    try { out = await decodeAudio(bytes, o.mimeType ?? 'application/octet-stream'); } catch (e) { throw unreadable(e); }
    return resample(out.pcm16, out.sampleRate, VOICE_PCM_RATE);
  }

  /** sends `voice.status`: at once when a phase or busy flag moved, else (progress) at most every `STATUS_MS` */
  private changed(): void {
    const st = this.status();
    const shape = JSON.stringify([st.supported, st.models.map((m) => m.phase), st.busy]);
    const now = Date.now();
    if (shape !== this.lastShape || now - this.lastEmit >= STATUS_MS) {
      clearTimeout(this.trailing);
      this.trailing = undefined;
      this.emit(st, shape, now);
      return;
    }
    if (this.trailing) return;
    this.trailing = setTimeout(() => {
      this.trailing = undefined;
      const s = this.status();
      this.emit(s, JSON.stringify([s.supported, s.models.map((m) => m.phase), s.busy]), Date.now());
    }, STATUS_MS - (now - this.lastEmit));
    this.trailing.unref?.();
  }

  private emit(st: VoiceStatus, shape: string, at: number): void {
    this.lastShape = shape;
    this.lastEmit = at;
    this.ctx.bus.emit('voice.status', st);
  }
}

const asOgg = (r: Reading): SpeakResult => ({ audio: encodeOggOpus(r.pcm16, r.sampleRate), mimeType: 'audio/ogg', durationMs: r.durationMs, language: r.language });
const asWav = (r: Reading): SpeakResult => ({
  audio: pcmToWav(new Uint8Array(r.pcm16.buffer, r.pcm16.byteOffset, r.pcm16.byteLength), r.sampleRate), mimeType: 'audio/wav', durationMs: r.durationMs, language: r.language,
});

/** an engine's failure as what the client reads */
function toRpcError(e: unknown): RpcError {
  if (e instanceof RpcError) return e;
  if (e instanceof VoiceEngineError) {
    if (e.code === 'runtime-unavailable') return new RpcError('unavailable', 'The speech runtime could not start on this computer.', { detail: e.message });
    if (e.code === 'model-load-failed') return new RpcError('internal', 'The speech model could not be loaded. Remove it in Settings › Voice and download it again.', { detail: e.message });
    if (e.code === 'timeout') return new RpcError('internal', 'It took too long to hear the recording.');
  }
  return new RpcError('internal', `Could not hear the recording: ${errMsg(e)}`);
}
