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
import { VOICE_SPEAK_MAX_CHARS, type CloudVoiceAllowance, type SpeechLanguage, type VoiceAllowance, type VoiceSpeechWhy } from '@appubot/protocol';
import { speechLanguage, speechText } from '@appubot/chat-core';
import { voiceSpeechWhy } from '@labib/ui/voiceSpeech';
import type { CoreCtx } from '../context';
import { RpcError, errMsg } from '../util';
import type { Reading, SpeakInput } from './voice';

/** how long the server's last answer about the allowance is told again without asking */
const ALLOWANCE_FRESH_MS = 60_000;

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
  private async ask<T>(fn: (api: CloudApi) => Promise<T>): Promise<T> {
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
      const r = await this.ask((api) => api.voiceSpeak({ text: words, language }, o.live ? 25_000 : 50_000));
      const bytes = Buffer.from(r.audio, 'base64');
      const even = bytes.byteLength & ~1;
      if (!even) throw new RpcError('voice_unavailable', 'The answer held no audio.');
      // a copy: a Buffer's bytes may sit at an odd offset in a shared pool
      const pcm16 = new Int16Array(new Uint8Array(bytes.subarray(0, even)).buffer);
      this.note(r.allowance, r.allowance.remainingSeconds <= 0 ? 'allowance' : undefined);
      return { reading: { pcm16, sampleRate: r.sampleRate, durationMs: Math.round((pcm16.length / r.sampleRate) * 1000), language }, words };
    } catch (e) {
      const why = speechWhy(e, this.last);
      this.ctx.log.warn(`voice: the reply wasn’t spoken (${why}): ${errMsg(e)}`);
      // the minutes ran out: nothing is left, whatever was last told
      if (why === 'allowance' && this.last) this.last = { ...this.last, remainingSeconds: 0 };
      this.note(this.last, why);
      throw new RpcError('voice_unavailable', voiceSpeechWhy(this.language(), why), { why });
    }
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
