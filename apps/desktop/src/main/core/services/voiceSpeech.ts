/**
 * LABIB: spoken replies (logged items 76 and 77, the owner's decisions of 2026-12-09). Labib's server reads a reply
 * aloud (Google Gemini 4 Live) and counts the seconds against the account: this computer sends the words and gets the
 * samples back. It never holds a speech key: the call carries the account's own session (`cloudAccount`), or on a cloud
 * computer the token it already shows the server, which speaks for its owner.
 *
 * - **No voice, still a reply.** Signed out, the minutes used up, no way to the server, speech not set up there: the
 *   reading fails as `voice_unavailable` with `data.why`, one line in the computer's language. Whoever asked shows the
 *   reply as text (a call: on its board, CallCanvas.tsx). What was heard has gone to the agent either way.
 * - **The allowance** (`voice.allowance`): what the server last said, sent to every app as it moves (`voice.allowance`).
 * - **A local voice** has a slot (`VOICE_OFFER.tts`, empty today): `VoiceService.read` reads with one when the server can't.
 */
import { CloudApi } from '@appubot/client';
import { VOICE_SPEAK_MAX_CHARS, type CloudVoiceAllowance, type CloudVoiceTiming, type SpeechLanguage, type VoiceAllowance, type VoiceSpeechWhy } from '@appubot/protocol';
import { speechLanguage, speechText } from '@appubot/chat-core';
import { voiceSpeechWhy } from '@labib/ui/voiceSpeech';
import type { CoreCtx } from '../context';
import { RpcError, errMsg } from '../util';
import type { Reading, SpeakInput } from './voice';
import { liveVoiceFor } from './voiceGender';

/** how long the server's last answer about the allowance is told again without asking */
const ALLOWANCE_FRESH_MS = 60_000;
/** a server without streamed readings (one from before) is asked for one again after this long */
const NO_STREAM_MS = 10 * 60_000;
/** the server is asked to get its voice ready at most this often while a call is on */
const WARM_EVERY_MS = 15_000;

/** A reading streamed from the server: what it came to, and how long the waits were. */
export interface StreamedReading {
  words: string;
  language: SpeechLanguage;
  durationMs: number;
  /** it ended before its words did (stopped here, or the voice broke off) */
  cut?: boolean;
  /** this computer's wait for the first audio and the last; the server's own times when it sent them */
  timing: { server?: CloudVoiceTiming; firstMs: number | null; totalMs: number };
}

/** why a call to the server failed, as the apps name it (`off`: the server said speech isn't set up) */
export function speechWhy(e: unknown, last?: CloudVoiceAllowance): VoiceSpeechWhy {
  const code = e instanceof RpcError ? e.code : '';
  if (code === 'signed_out' || code === 'unauthorized') return 'signed_out';
  if (code === 'voice_allowance_ended') return 'allowance';
  if (code === 'cloud_unreachable') return 'unreachable';
  if (code === 'voice_unavailable') return last && !last.available ? 'off' : 'failed';
  return 'failed';
}

export class VoiceSpeechService {
  private last: CloudVoiceAllowance | undefined;
  private lastAt = 0;
  /** what is in the way of speaking now, as the last call found it */
  private why: VoiceSpeechWhy | undefined;
  /** a cloud computer's own line to the server */
  private own: CloudApi | null = null;

  constructor(private ctx: CoreCtx) {}

  /** this computer has an account to speak for */
  signedIn(): boolean {
    const cloud = this.ctx.deps.cloud;
    if (cloud) return !!cloud.backendUrl && !!cloud.backendToken;
    return this.ctx.s.cloudAccount.signedInNow();
  }

  /** one call to Labib's server as the account; fails as an `RpcError` with the server's own code */
  private ask<T>(fn: (api: CloudApi) => Promise<T>): Promise<T> { return this.asServer(fn); }

  /** the same call for a live call's line (services/voiceLive.ts) */
  async asServer<T>(fn: (api: CloudApi) => Promise<T>): Promise<T> {
    const cloud = this.ctx.deps.cloud;
    if (!cloud) return this.ctx.s.cloudAccount.asAccount(fn);
    if (!cloud.backendUrl || !cloud.backendToken) throw new RpcError('signed_out', 'This computer isn’t tied to a Labib account.');
    this.own ??= new CloudApi({ baseUrl: cloud.backendUrl, token: cloud.backendToken, fetch: this.ctx.deps.cloudFetch ?? this.ctx.deps.fetch ?? fetch });
    try { return await fn(this.own); } catch (e) {
      const code = (e as { code?: unknown }).code;
      throw new RpcError(code === 'network' ? 'cloud_unreachable' : typeof code === 'string' ? code : 'cloud_error', errMsg(e));
    }
  }

  /** what `o` says, read aloud by Labib's server; fails as `voice_unavailable` (`data.why`) */
  async read(o: SpeakInput): Promise<{ reading: Reading; words: string }> {
    const words = cut(speechText(o.text), VOICE_SPEAK_MAX_CHARS);
    if (!words) throw new RpcError('invalid_params', 'There are no words to read in that text.');
    const language: SpeechLanguage = o.language ?? speechLanguage(words, 'en');
    try {
      if (!this.signedIn()) throw new RpcError('signed_out', 'Sign in to Labib first.');
      const r = await this.ask((api) => api.voiceSpeak({ text: words, language, ...this.voiceOf(o) }, o.live ? 25_000 : 50_000));
      const bytes = Buffer.from(r.audio, 'base64');
      const even = bytes.byteLength & ~1;
      if (!even) throw new RpcError('voice_unavailable', 'The answer held no audio.');
      // a copy: a Buffer's bytes may sit at an odd offset in a shared pool
      const pcm16 = new Int16Array(new Uint8Array(bytes.subarray(0, even)).buffer);
      this.note(r.allowance, r.allowance.remainingSeconds <= 0 ? 'allowance' : undefined);
      return { reading: { pcm16, sampleRate: r.sampleRate, durationMs: Math.round((pcm16.length / r.sampleRate) * 1000), language }, words };
    } catch (e) {
      throw this.refused(e);
    }
  }

  /**
   * The same reading heard while it is made: each piece goes to `onAudio` as the server sends it. `signal` aborted
   * (the person talked over the reply): the connection closes, the server stops its voice and counts what it had
   * made, and this answers `cut` with what had arrived. Fails as `read` does when nothing could be spoken. A server
   * from before has no streamed readings: the whole reading is asked for and handed on in one piece.
   */
  async readStream(o: SpeakInput, onAudio: (pcm16: Int16Array, sampleRate: number) => void, signal: AbortSignal): Promise<StreamedReading> {
    const words = cut(speechText(o.text), VOICE_SPEAK_MAX_CHARS);
    if (!words) throw new RpcError('invalid_params', 'There are no words to read in that text.');
    const language: SpeechLanguage = o.language ?? speechLanguage(words, 'en');
    const t0 = Date.now();
    let firstMs: number | null = null;
    let samples = 0;
    let rate = 24_000;
    const piece = (bytes: Uint8Array, sampleRate: number): void => {
      const even = bytes.byteLength & ~1;
      if (!even || signal.aborted) return;
      // a copy: the bytes may sit at an odd offset
      const pcm16 = new Int16Array(new Uint8Array(bytes.subarray(0, even)).buffer);
      firstMs ??= Date.now() - t0;
      samples += pcm16.length;
      rate = sampleRate;
      onAudio(pcm16, sampleRate);
    };
    const heard = () => Math.round((samples / rate) * 1000);
    try {
      if (!this.signedIn()) throw new RpcError('signed_out', 'Sign in to Labib first.');
      if (Date.now() - this.noStreamAt < NO_STREAM_MS) return await this.whole(o, words, language, onAudio, t0);
      try {
        const done = await this.ask((api) => api.voiceSpeakStream({ text: words, language, ...this.voiceOf(o) }, piece, { timeoutMs: o.live ? 25_000 : 50_000, signal }));
        this.note(done.allowance, done.allowance.remainingSeconds <= 0 ? 'allowance' : undefined);
        if (!samples && !signal.aborted) throw new RpcError('voice_unavailable', 'The answer held no audio.');
        return { words, language, durationMs: heard(), ...(done.cut || signal.aborted ? { cut: true } : {}), timing: { ...(done.timing ? { server: done.timing } : {}), firstMs, totalMs: Date.now() - t0 } };
      } catch (e) {
        // stopped here: what arrived is the reading (the server counts what it made, and says so at the next ask)
        if (signal.aborted) { this.lastAt = 0; return { words, language, durationMs: heard(), cut: true, timing: { firstMs, totalMs: Date.now() - t0 } }; }
        if (e instanceof RpcError && e.code === 'not_found' && !samples) {
          this.noStreamAt = Date.now();
          this.ctx.log.info('voice: the server has no streamed readings yet; asking for whole ones');
          return await this.whole(o, words, language, onAudio, t0);
        }
        // it broke off after audio was heard: the reading is short, not failed
        if (samples) { this.ctx.log.warn(`voice: the reading broke off after ${heard()} ms: ${errMsg(e)}`); this.lastAt = 0; return { words, language, durationMs: heard(), cut: true, timing: { firstMs, totalMs: Date.now() - t0 } }; }
        throw e;
      }
    } catch (e) {
      throw this.refused(e);
    }
  }

  /**
   * LABIB: the voice the server reads this agent's words in (feedback 2026-12-20 #8): Varo for a male agent, and
   * nothing (the server's own, Sulafat) for a female one or when the words are no agent's. A server from before
   * ignores it.
   */
  private voiceOf(o: Pick<SpeakInput, 'botId'>): { voice?: string } {
    const bot = o.botId ? this.ctx.s.bots.get(o.botId) : undefined;
    const voice = bot ? liveVoiceFor(bot) : undefined;
    return voice ? { voice } : {};
  }

  /** a whole reading from a server without streamed ones, handed on in one piece */
  private async whole(o: SpeakInput, words: string, language: SpeechLanguage, onAudio: (pcm16: Int16Array, sampleRate: number) => void, t0: number): Promise<StreamedReading> {
    const r = await this.ask((api) => api.voiceSpeak({ text: words, language, ...this.voiceOf(o) }, o.live ? 25_000 : 50_000));
    const bytes = Buffer.from(r.audio, 'base64');
    const even = bytes.byteLength & ~1;
    if (!even) throw new RpcError('voice_unavailable', 'The answer held no audio.');
    const pcm16 = new Int16Array(new Uint8Array(bytes.subarray(0, even)).buffer);
    this.note(r.allowance, r.allowance.remainingSeconds <= 0 ? 'allowance' : undefined);
    const ms = Date.now() - t0;
    onAudio(pcm16, r.sampleRate);
    return { words, language, durationMs: Math.round((pcm16.length / r.sampleRate) * 1000), timing: { firstMs: ms, totalMs: ms } };
  }

  /** when the server last said it has no streamed readings */
  private noStreamAt = 0;
  private warmedAt = 0;
  private warmedKey = '';

  /**
   * A call is on: the server gets its voice ready for the next reading in `language`, so the first sentence doesn't
   * wait for a session to open. Asked at most every `WARM_EVERY_MS` per language and voice; never fails and counts nothing.
   */
  warm(language?: string, botId?: string): void {
    const voice = this.voiceOf({ botId }).voice;
    const key = `${language ?? ''}|${voice ?? ''}`;
    if (!this.signedIn() || (this.warmedKey === key && Date.now() - this.warmedAt < WARM_EVERY_MS)) return;
    this.warmedAt = Date.now();
    this.warmedKey = key;
    void this.ask((api) => api.voiceWarm(language, voice)).catch(() => undefined);
  }

  /** a failed reading as the apps hear of it: `voice_unavailable` with why, noted for `voice.allowance` */
  refused(e: unknown): RpcError {
    const why = speechWhy(e, this.last);
    this.ctx.log.warn(`voice: the reply wasn’t spoken (${why}): ${errMsg(e)}`);
    // the minutes ran out: nothing is left, whatever was last told
    if (why === 'allowance' && this.last) this.last = { ...this.last, remainingSeconds: 0 };
    this.note(this.last, why);
    return new RpcError('voice_unavailable', voiceSpeechWhy(this.language(), why), { why });
  }

  /** `voice.allowance`: never fails; `why` says what is in the way */
  async allowance(refresh = false): Promise<VoiceAllowance> {
    if (!this.signedIn()) { this.last = undefined; this.why = 'signed_out'; return this.view(); }
    if (!refresh && this.last && Date.now() - this.lastAt < ALLOWANCE_FRESH_MS) return this.view();
    try {
      const a = await this.ask((api) => api.voiceAllowance());
      this.note(a, !a.available ? 'off' : a.remainingSeconds <= 0 ? 'allowance' : undefined);
    } catch (e) {
      this.note(this.last, speechWhy(e, this.last));
    }
    return this.view();
  }

  /** `voice.allowance.buy`: the hosted checkout for one more hour, opened in the browser */
  async buy(): Promise<{ checkoutUrl: string }> {
    if (this.ctx.deps.cloud) throw new RpcError('unsupported', 'Buy an hour from Labib on your phone or computer.');
    const r = await this.ctx.s.cloudAccount.asAccount((api) => api.voiceCheckout());
    await Promise.resolve(this.ctx.deps.openExternal(r.checkoutUrl)).catch(() => undefined);
    // the hour lands when the payment does: the next ask reads it
    this.lastAt = 0;
    return { checkoutUrl: r.checkoutUrl };
  }

  /* a live call (services/voiceLive.ts) tells what the server said in it */
  /** the allowance as the server just gave it */
  heard(allowance: CloudVoiceAllowance): void { this.note(allowance, !allowance.available ? 'off' : allowance.remainingSeconds <= 0 ? 'allowance' : undefined); }
  lastAllowance(): CloudVoiceAllowance | undefined { return this.last; }
  /** the minutes ran out in a call */
  ranOut(): void { if (this.last) this.note({ ...this.last, remainingSeconds: 0 }, 'allowance'); else this.note(undefined, 'allowance'); }
  /** a call ended because the voice can't be had: what is in the way now */
  blocked(why: VoiceSpeechWhy): void { this.note(this.last, why); }
  /** one line saying why, in the computer's language */
  whyLine(why: VoiceSpeechWhy): string { return voiceSpeechWhy(this.language(), why); }

  private view(): VoiceAllowance {
    return { signedIn: this.signedIn(), ...(this.last ? { allowance: this.last } : {}), ...(this.why ? { why: this.why } : {}) };
  }

  private note(allowance: CloudVoiceAllowance | undefined, why: VoiceSpeechWhy | undefined): void {
    const before = JSON.stringify(this.view());
    this.last = allowance;
    if (allowance) this.lastAt = Date.now();
    this.why = why;
    const now = this.view();
    if (JSON.stringify(now) !== before) this.ctx.bus.emit('voice.allowance', now);
  }

  private language(): 'ar' | 'en' { return /^ar\b/i.test(this.ctx.deps.systemLanguage?.() ?? '') ? 'ar' : 'en'; }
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
