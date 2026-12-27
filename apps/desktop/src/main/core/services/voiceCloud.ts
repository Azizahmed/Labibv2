/**
 * LABIB: cloud voice by API (BACKLOG §3, contract 3). The providers the person adds in Settings › Voices (ElevenLabs,
 * Fish Audio, any OpenAI-compatible audio API, Google's Gemini Live API over a WebSocket: `voiceCloud/<kind>.ts`) hear them and read replies aloud behind the
 * same `voice.transcribe` and `voice.speak`, so everything that already speaks through the core gains them: calls,
 * dictation, a phone without a model of its own, Telegram, the cloud computer.
 *
 * - **Keys** are Vault items (`Voice: <provider name>`, an API key under `LABIB_VOICE_…`), sealed as every secret is.
 *   They never come back on the wire, in a log or in an error: the settings only say `hasKey`. A key goes only to the
 *   address it was typed for: changing a provider's kind or address without a new key takes the old one off.
 * - **A bot's own voice** (`Bot.voice`): the bot's when its `provider` is the one speaking, else the provider's own.
 *   One without a provider is a voice of this computer's model.
 * - **Fallback.** Any failure (no network, 401/403, 402/429, 5xx, nothing for 15 s, a reply that isn't audio, a
 *   provider set up without a key or a voice) is logged without the key, and this computer's model does the work
 *   instead. The result carries a `notice`, one line in the computer's language, that says so.
 * - **Streaming.** A call's reading (`live`) asks for the provider's streaming answer (ElevenLabs' `/stream`, Fish's
 *   chunked reply at low latency) as raw PCM, read as it arrives with no decoding, and answered the moment the last
 *   piece is in. The protocol answers a `voice.speak` whole; the window already asks a call's reply sentence by
 *   sentence, its first part short, so that is how soon a call hears it.
 */
import { createHash } from 'node:crypto';
import {
  CloudVoiceProviderSchema, CloudVoiceSettingsSchema, SettingsSchema, VOICE_MAX_SECONDS, VOICE_PCM_RATE, VOICE_SPEAK_MAX_CHARS,
  type CloudVoiceInfo, type CloudVoiceKind, type CloudVoiceProvider, type CloudVoiceSettings, type MethodParams, type MethodResult, type SpeechLanguage,
} from '@appubot/protocol';
import { speechLanguage, speechText } from '@appubot/chat-core';
import type { CoreCtx } from '../context';
import { RpcError, errMsg } from '../util';
import { durationMs, pcmToWav, resample } from '../audio/pcm';
import type { Reading, SpeakInput, TranscribeInput, TranscribeResult } from './voice';
import { CLOUD_TIMEOUT_MS, CloudVoiceError, type CloudCall, type CloudFailure, type CloudVoiceDriver } from './voiceCloud/http';
import { elevenlabs } from './voiceCloud/elevenlabs';
import { fish } from './voiceCloud/fish';
import { openai } from './voiceCloud/openai';
import { google } from './voiceCloud/google';
// the fallback's words are Labib's strings (labib.voiceCloud.why.* and .notice.*), not written here
import { voiceCloudNotice } from '@labib/ui/voiceCloudNotice';

export const CLOUD_VOICE_DRIVERS: Record<CloudVoiceKind, CloudVoiceDriver> = { elevenlabs, fish, openai, google };

/** the Vault's name for a provider's key */
export const vaultNameOf = (name: string): string => `Voice: ${name}`;
/** the variable the key sits under in the Vault (unique per provider id, whatever its letters) */
export function envNameOf(id: string): string {
  const word = id.toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 24);
  return `LABIB_VOICE_${word ? `${word}_` : ''}${createHash('sha256').update(id).digest('hex').slice(0, 6).toUpperCase()}`;
}

/**
 * `settings.update` never touches the providers: they change through `voice.cloud.*` alone (a key, its address). Nor
 * photos by API, which change through `photos.*` (labib/packages/photos).
 */
export function withoutCloud<T>(given: T): T {
  let patch = given;
  if (patch && typeof patch === 'object' && 'photos' in patch) { const { photos: _, ...rest } = patch; patch = rest as T; }
  const voice = (patch as { voice?: Record<string, unknown> } | undefined)?.voice;
  if (!voice || typeof voice !== 'object' || !('cloud' in voice)) return patch;
  const { cloud: _, ...rest } = voice;
  return { ...patch, voice: rest } as T;
}

/** a reading and the words it says (what `VoiceService` keeps on a message) */
export interface Said { reading: Reading; words: string; notice?: string }

type Ear = Pick<TranscribeInput, 'audio' | 'format' | 'mimeType' | 'language'>;

export class VoiceCloudService {
  /** how long a provider may stay silent before it counts as failed (tests shorten it) */
  timeoutMs = CLOUD_TIMEOUT_MS;

  constructor(private ctx: CoreCtx) {}

  /* ---------- the owner's settings (`voice.cloud.*`) ---------- */

  /** the providers and the picks, `hasKey` read from the Vault (an item deleted there reads as no key) */
  settings(): CloudVoiceSettings {
    const cfg = this.cfg();
    return { ...cfg, providers: cfg.providers.map((p) => ({ ...p, hasKey: this.hasKey(p.id) })) };
  }

  save(p: MethodParams<'voice.cloud.save'>): CloudVoiceProvider {
    const cfg = this.cfg();
    const id = p.provider.id.trim();
    const name = p.provider.name.trim();
    if (!id || !name) throw new RpcError('invalid_params', 'Give the provider a name.');
    const baseUrl = p.provider.baseUrl?.trim() || undefined;
    if (baseUrl && !/^https?:\/\//i.test(baseUrl)) throw new RpcError('invalid_params', 'The address starts with https:// (or http:// on your own network).');
    if (p.provider.kind === 'openai' && !baseUrl) throw new RpcError('invalid_params', 'An OpenAI-compatible provider needs its address, like https://api.openai.com/v1.');
    const prev = cfg.providers.find((x) => x.id === id);
    if (!prev && cfg.providers.length >= 10) throw new RpcError('invalid_params', 'Ten providers at most: remove one first.');
    const vault = this.ctx.s.vault;
    const item = this.keyItem(id);
    const key = p.key?.trim();
    if (key) {
      vault.save({ ...(item ? { id: item.id } : {}), kind: 'apiKey', name: vaultNameOf(name), envName: envNameOf(id), secrets: { key } });
    } else if (item) {
      // a key goes only where it was typed for: another kind or address without a new key takes it off
      if (prev && (prev.kind !== p.provider.kind || (prev.baseUrl ?? '') !== (baseUrl ?? ''))) vault.delete(item.id);
      else if (item.name !== vaultNameOf(name)) vault.save({ id: item.id, kind: 'apiKey', name: vaultNameOf(name), envName: envNameOf(id) });
    }
    const opt = (v: string | undefined) => v?.trim() || undefined;
    const next = CloudVoiceProviderSchema.parse({
      id, kind: p.provider.kind, name, baseUrl, sttModel: opt(p.provider.sttModel), ttsModel: opt(p.provider.ttsModel), voice: opt(p.provider.voice), hasKey: this.hasKey(id),
    });
    for (const k of Object.keys(next) as (keyof CloudVoiceProvider)[]) if (next[k] === undefined) delete next[k];
    this.write({ ...cfg, providers: prev ? cfg.providers.map((x) => (x.id === id ? next : x)) : [...cfg.providers, next] });
    return next;
  }

  delete(id: string): { ok: true } {
    const cfg = this.cfg();
    const item = this.keyItem(id);
    if (!cfg.providers.some((x) => x.id === id) && !item) throw new RpcError('not_found', 'That provider isn’t here any more.');
    if (item) this.ctx.s.vault.delete(item.id);
    const next: CloudVoiceSettings = { ...cfg, providers: cfg.providers.filter((x) => x.id !== id) };
    if (next.stt === id) delete next.stt;
    if (next.tts === id) delete next.tts;
    this.write(next);
    return { ok: true };
  }

  /** which provider hears and which speaks (`null`: this computer), and whether the privacy line was shown */
  use(p: MethodParams<'voice.cloud.use'>): CloudVoiceSettings {
    const cfg = this.cfg();
    const next: CloudVoiceSettings = { ...cfg };
    for (const k of ['stt', 'tts'] as const) {
      const v = p[k];
      if (v === undefined) continue;
      if (v === null || v === '') { delete next[k]; continue; }
      if (!cfg.providers.some((x) => x.id === v)) throw new RpcError('invalid_params', 'That provider isn’t here any more.');
      next[k] = v;
    }
    if (p.noticeSeen !== undefined) next.noticeSeen = p.noticeSeen;
    this.write(next);
    return this.settings();
  }

  /** a short check of the key: a phrase read aloud, then heard again (silence when the reading failed) */
  async test(id: string): Promise<MethodResult<'voice.cloud.test'>> {
    const provider = this.require(id);
    const key = this.keyOf(id);
    if (!key) return { ok: false, error: 'No key is saved for this provider.' };
    const call = this.call(provider, key);
    const driver = CLOUD_VOICE_DRIVERS[provider.kind];
    const ar = this.arabic();
    let tts = false;
    let stt = false;
    let error: string | undefined;
    let why: CloudFailure | undefined;
    let heard: Int16Array = new Int16Array(VOICE_PCM_RATE);
    try {
      const s = await driver.speak(call, { text: ar ? 'مرحبا، هذا اختبار.' : 'Hello, this is a test.', language: ar ? 'ar' : 'en', voice: provider.voice, live: false });
      tts = s.pcm16.length > 0;
      if (tts) heard = resample(s.pcm16, s.sampleRate, VOICE_PCM_RATE);
    } catch (e) { error = this.failed(provider, 'read a test phrase', e); why = kindOf(e); }
    try {
      await driver.transcribe(call, { wav: wavOf(heard), language: ar ? 'ar' : 'en' });
      stt = true;
    } catch (e) { const said = this.failed(provider, 'hear a test phrase', e); error ??= said; why ??= kindOf(e); }
    return { ok: tts || stt, stt, tts, ...(error ? { error } : {}), ...(why ? { why } : {}) };
  }

  async voices(id: string): Promise<MethodResult<'voice.cloud.voices'>> {
    const provider = this.require(id);
    const key = this.keyOf(id);
    if (!key) throw new RpcError('invalid_params', 'Save the provider’s key first.');
    try {
      const voices: CloudVoiceInfo[] = await CLOUD_VOICE_DRIVERS[provider.kind].voices(this.call(provider, key));
      return { voices };
    } catch (e) {
      throw new RpcError('unavailable', `${provider.name}: ${this.failed(provider, 'list its voices', e)}`);
    }
  }

  /**
   * A voice heard before it is picked: a short phrase read by provider `id` in `voice` (its own voice when none is
   * given), in `language` (the computer's when none is given), as a WAV. Nothing falls back here: a failure is said.
   */
  async preview(p: MethodParams<'voice.cloud.preview'>): Promise<MethodResult<'voice.cloud.preview'>> {
    const provider = this.require(p.id);
    const key = this.keyOf(p.id);
    if (!key && provider.kind !== 'openai') throw new RpcError('invalid_params', 'Save the provider’s key first.');
    const language: SpeechLanguage = p.language ?? (this.arabic() ? 'ar' : 'en');
    const text = language === 'ar' ? 'مرحبا، هكذا يبدو هذا الصوت حين يقرأ ردود بوتاتك.' : 'Hello, this is how this voice sounds reading your bots’ replies.';
    const voice = p.voice?.trim() || provider.voice;
    try {
      const s = await CLOUD_VOICE_DRIVERS[provider.kind].speak(this.call(provider, key ?? ''), { text, language, ...(voice ? { voice } : {}), live: false });
      if (!s.pcm16.length) throw new CloudVoiceError('reply', 'The answer held no audio.');
      const wav = pcmToWav(new Uint8Array(s.pcm16.buffer, s.pcm16.byteOffset, s.pcm16.byteLength), s.sampleRate);
      return { audio: Buffer.from(wav.buffer, wav.byteOffset, wav.byteLength).toString('base64'), mimeType: 'audio/wav', durationMs: durationMs(s.pcm16.length, s.sampleRate) };
    } catch (e) {
      this.failed(provider, 'read a preview', e);
      throw new RpcError('unavailable', this.notice(provider, e, 'tts', true));
    }
  }

  /** every saved key (the Inspector looks for them by value: labib/packages/wiring `knownSecrets`) */
  keys(): string[] {
    return this.cfg().providers.map((p) => this.keyOf(p.id)).filter((k): k is string => !!k);
  }

  /* ---------- the engine (`VoiceService`) ---------- */

  /** a provider hears (`stt`) or speaks (`tts`) now: this computer's model isn't needed for it */
  using(kind: 'stt' | 'tts'): boolean {
    const p = this.active(kind);
    return !!p && this.hasKey(p.id);
  }

  /**
   * What `o` says, read by the provider Settings › Voices picks for speaking, in the bot's own voice where it has one;
   * with no provider picked, or when it fails (with a `notice`), by `local` (this computer's model, in the bot's own
   * local voice where it has one).
   */
  async read(o: SpeakInput, local: (o: SpeakInput) => Promise<Said>): Promise<Said> {
    const bot = o.botId ? this.ctx.s.bots.get(o.botId) : undefined;
    const here = { ...o, ...(!o.voice && bot?.voice && !bot.voice.provider ? { voice: bot.voice.voice } : {}) };
    const provider = this.active('tts');
    if (!provider) return local(here);
    const words = cut(speechText(o.text), VOICE_SPEAK_MAX_CHARS);
    if (!words) throw new RpcError('invalid_params', 'There are no words to read in that text.');
    const language: SpeechLanguage = o.language ?? speechLanguage(words, 'en');
    const voice = bot?.voice?.provider === provider.id ? bot.voice.voice : provider.voice;
    let notice: string;
    let failure: unknown;
    try {
      const key = this.keyOf(provider.id);
      if (!key) throw new CloudVoiceError('setup', 'No key is saved for this provider.');
      const s = await CLOUD_VOICE_DRIVERS[provider.kind].speak(this.call(provider, key), { text: words, language, ...(voice ? { voice } : {}), live: !!o.live });
      if (!s.pcm16.length) throw new CloudVoiceError('reply', 'The answer held no audio.');
      return { reading: { pcm16: s.pcm16, sampleRate: s.sampleRate, durationMs: durationMs(s.pcm16.length, s.sampleRate), language }, words };
    } catch (e) {
      this.failed(provider, 'read aloud', e);
      failure = e;
      notice = this.notice(provider, e, 'tts');
    }
    try {
      return { ...(await local(here)), notice };
    } catch (e) {
      throw bothFailed(e, this.notice(provider, failure, 'tts', true));
    }
  }

  /**
   * What a recording says, heard by the provider Settings › Voices picks for hearing; with none picked, or when it
   * fails (with a `notice`), by `local`. `decode` makes the recording 16 kHz mono samples, as this computer hears it.
   */
  async transcribe(o: Ear, decode: (o: Ear) => Promise<Int16Array>, local: (o: Ear) => Promise<TranscribeResult>): Promise<TranscribeResult & { notice?: string }> {
    const provider = this.active('stt');
    if (!provider) return local(o);
    const pcm16 = await decode(o);
    if (pcm16.length > VOICE_MAX_SECONDS * VOICE_PCM_RATE) throw new RpcError('invalid_params', `Recordings can be ${VOICE_MAX_SECONDS / 60} minutes long at most.`);
    if (!pcm16.length) return { text: '', durationMs: 0 };
    const ms = durationMs(pcm16.length, VOICE_PCM_RATE);
    let notice: string;
    let failure: unknown;
    try {
      const key = this.keyOf(provider.id);
      if (!key) throw new CloudVoiceError('setup', 'No key is saved for this provider.');
      const text = await CLOUD_VOICE_DRIVERS[provider.kind].transcribe(this.call(provider, key), { wav: wavOf(pcm16), language: o.language ?? this.ctx.s.settings.get().voice.language });
      return { text: text.replace(/\s+/g, ' ').trim(), durationMs: ms };
    } catch (e) {
      this.failed(provider, 'hear a recording', e);
      failure = e;
      notice = this.notice(provider, e, 'stt');
    }
    // the samples already decoded: this computer hears them as they are
    const audio = new Uint8Array(pcm16.buffer, pcm16.byteOffset, pcm16.byteLength);
    try {
      return { ...(await local({ audio, format: 'pcm16', ...(o.language ? { language: o.language } : {}) })), notice };
    } catch (e) {
      throw bothFailed(e, this.notice(provider, failure, 'stt', true));
    }
  }

  /* ---------- internals ---------- */

  private cfg(): CloudVoiceSettings { return this.ctx.s.settings.get().voice.cloud ?? CloudVoiceSettingsSchema.parse(undefined); }

  /**
   * The cloud settings replaced whole: `settings.update` merges deeply and can't take a key off (a pick back to this
   * computer), so the store is written first and `settings.update({})` then says so (its event, its listeners).
   */
  private write(next: CloudVoiceSettings): void {
    const cur = this.ctx.s.settings.get();
    const cloud = { ...next, providers: next.providers.map((p) => ({ ...p, hasKey: this.hasKey(p.id) })) };
    this.ctx.store.settings.set(SettingsSchema.parse({ ...cur, voice: { ...cur.voice, cloud } }));
    this.ctx.s.settings.update({});
  }

  private require(id: string): CloudVoiceProvider {
    const p = this.cfg().providers.find((x) => x.id === id);
    if (!p) throw new RpcError('not_found', 'That provider isn’t here any more.');
    return p;
  }

  /** the provider picked for `kind`, while it is still there */
  private active(kind: 'stt' | 'tts'): CloudVoiceProvider | null {
    const cfg = this.cfg();
    const id = cfg[kind];
    return (id && cfg.providers.find((x) => x.id === id)) || null;
  }

  private keyItem(id: string) {
    const env = envNameOf(id);
    try { return this.ctx.s.vault.list().items.find((i) => i.kind === 'apiKey' && i.envName === env); } catch { return undefined; }
  }

  private hasKey(id: string): boolean { return !!this.keyItem(id)?.secrets.includes('key'); }

  private keyOf(id: string): string | null {
    const item = this.keyItem(id);
    if (!item?.secrets.includes('key')) return null;
    try { return this.ctx.s.vault.reveal(item.id, 'key').value; } catch { return null; }
  }

  private call(provider: CloudVoiceProvider, key: string): CloudCall {
    return { provider, key, fetch: this.ctx.deps.fetch ?? fetch, timeoutMs: this.timeoutMs };
  }

  private arabic(): boolean { return /^ar\b/i.test(this.ctx.deps.systemLanguage?.() ?? ''); }

  /** logs a provider's failure (never its key) and says it in a line */
  private failed(provider: CloudVoiceProvider, what: string, e: unknown): string {
    const key = this.keyOf(provider.id);
    let said = e instanceof CloudVoiceError ? e.message : errMsg(e);
    if (key) said = said.split(key).join('•••');
    this.ctx.log.warn(`voice-cloud: ${provider.name} (${provider.kind}) couldn’t ${what}: ${e instanceof CloudVoiceError ? `${e.kind}, ` : ''}${said}`);
    return said;
  }

  /** the fallback's line, in the computer's language; `alsoFailed`: only what failed (this computer's error follows) */
  private notice(provider: CloudVoiceProvider, e: unknown, kind: 'stt' | 'tts', alsoFailed = false): string {
    return voiceCloudNotice(this.arabic() ? 'ar' : 'en', { provider: provider.name, kind, why: e instanceof CloudVoiceError ? e.kind : 'reply', alsoFailed });
  }
}

/** what kind of failure `e` was (anything not sorted is an answer that couldn't be read) */
function kindOf(e: unknown): CloudFailure { return e instanceof CloudVoiceError ? e.kind : 'reply'; }

/** the provider failed and so did this computer: both said (`first`, the provider's line), the local error's code kept */
function bothFailed(e: unknown, first: string): RpcError {
  return new RpcError(e instanceof RpcError ? e.code : 'internal', `${first} ${errMsg(e)}`);
}

/** 16 kHz mono samples as a WAV file */
function wavOf(pcm16: Int16Array): Uint8Array {
  return pcmToWav(new Uint8Array(pcm16.buffer, pcm16.byteOffset, pcm16.byteLength), VOICE_PCM_RATE);
}

/** at most `max` characters, cut after a sentence or a word where it can (as `VoiceService` cuts) */
function cut(text: string, max: number): string {
  if (text.length <= max) return text.trim();
  const head = text.slice(0, max);
  const sentence = Math.max(head.lastIndexOf('. '), head.lastIndexOf('! '), head.lastIndexOf('? '));
  if (sentence > max / 2) return head.slice(0, sentence + 1).trim();
  const space = head.lastIndexOf(' ');
  return (space > max / 2 ? head.slice(0, space) : head).trim();
}

