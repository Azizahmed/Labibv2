/**
 * LABIB: what the cloud voice providers share (contract 3): one HTTP call with a 15 s timeout that restarts on every
 * piece of the answer (a streamed reading keeps coming; a stalled one is let go), its failures sorted into the kinds
 * the fallback names, and the audio that comes back read as samples. A key never enters an error's words: the
 * provider's own message is cut short and has the key taken out.
 */
import type { CloudVoiceInfo, CloudVoiceProvider } from '@appubot/protocol';
import { wavDecode } from '../../audio/pcm';

/** how long a provider may stay silent (no answer, or no more of it) before it counts as failed */
export const CLOUD_TIMEOUT_MS = 15_000;

// LABIB: `region`: the provider doesn't serve this country or region (Google Live says so in words)
export type CloudFailure = 'network' | 'auth' | 'quota' | 'server' | 'timeout' | 'rejected' | 'setup' | 'reply' | 'region';

/** a provider's failure: `kind` for the fallback's words, `message` safe to log and to show (no key in it) */
export class CloudVoiceError extends Error {
  constructor(readonly kind: CloudFailure, message: string, readonly status?: number) { super(message); this.name = 'CloudVoiceError'; }
}

/** one call to a provider: the provider, its key (from the Vault), and how to reach it */
export interface CloudCall {
  provider: CloudVoiceProvider;
  key: string;
  fetch: typeof fetch;
  timeoutMs: number;
}

export interface SpeakRequest { text: string; language: string; voice?: string; live: boolean }
export interface HearRequest { wav: Uint8Array; language?: string }
export interface Samples { pcm16: Int16Array; sampleRate: number }

/** one provider's three calls (`voiceCloud/<kind>.ts`) */
export interface CloudVoiceDriver {
  speak(c: CloudCall, r: SpeakRequest): Promise<Samples>;
  transcribe(c: CloudCall, r: HearRequest): Promise<string>;
  voices(c: CloudCall): Promise<CloudVoiceInfo[]>;
}

/** `base` + `path`, one slash between them */
export function urlOf(base: string, path: string): string {
  return base.replace(/\/+$/, '') + (path.startsWith('/') ? path : `/${path}`);
}

/** the provider's message, short and without the key */
export function scrub(text: string, key: string): string {
  let t = text.replace(/\s+/g, ' ').trim();
  if (key) t = t.split(key).join('•••');
  // anything that still looks like a bearer token or an API key goes too
  t = t.replace(/\b(sk|xi|fa)[-_][A-Za-z0-9_-]{8,}/g, '•••');
  // and a Google API key (`AIza…`), and a key left in an address (`?key=…`)
  t = t.replace(/\bAIza[A-Za-z0-9_-]{8,}/g, '•••').replace(/([?&]key=)[^&\s"']+/gi, '$1•••');
  return t.length > 160 ? `${t.slice(0, 157)}…` : t;
}

/** a provider saying it doesn't serve this place (Google: "User location is not supported for the API use.") */
export const REGION = /location is not supported|not (?:available|supported) in your (?:country|region)|unsupported (?:country|region|location)/i;

/** what a provider's error body says, when it says it plainly (`detail.message`, `detail`, `message`, `error.message`) */
function reason(body: string): string {
  try {
    const j = JSON.parse(body) as Record<string, unknown>;
    const d = j.detail as unknown;
    if (d && typeof d === 'object' && !Array.isArray(d) && typeof (d as { message?: unknown }).message === 'string') return (d as { message: string }).message;
    if (typeof d === 'string') return d;
    if (Array.isArray(d) && d[0] && typeof (d[0] as { msg?: unknown }).msg === 'string') return (d[0] as { msg: string }).msg;
    if (typeof j.message === 'string') return j.message;
    const e = j.error as unknown;
    if (e && typeof e === 'object' && typeof (e as { message?: unknown }).message === 'string') return (e as { message: string }).message;
    if (typeof e === 'string') return e;
  } catch { /* not JSON */ }
  return body.startsWith('<') ? '' : body;
}

/**
 * One request, the whole answer as bytes. Fails as a `CloudVoiceError`: `timeout` when nothing (more) came for
 * `timeoutMs`, `network` when the provider can't be reached, and by status: 401/403 `auth`, 402/429 `quota`, 5xx
 * `server`, any other `rejected`.
 */
export async function request(c: CloudCall, url: string, init: { method: 'GET' | 'POST'; headers: Record<string, string>; body?: string | FormData }): Promise<Uint8Array> {
  const ac = new AbortController();
  let timedOut = false;
  let timer: NodeJS.Timeout | undefined;
  const arm = () => {
    clearTimeout(timer);
    timer = setTimeout(() => { timedOut = true; ac.abort(); }, c.timeoutMs);
    timer.unref?.();
  };
  const late = () => new CloudVoiceError('timeout', `No answer in ${Math.round(c.timeoutMs / 1000)} seconds.`);
  arm();
  try {
    let res: Response;
    try {
      res = await c.fetch(url, { method: init.method, headers: init.headers, ...(init.body !== undefined ? { body: init.body } : {}), signal: ac.signal });
    } catch {
      // the fetch error's words may hold the address only; never the key (it travels in a header), but kept plain anyway
      throw timedOut ? late() : new CloudVoiceError('network', `Couldn’t reach ${hostOf(url)}.`);
    }
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      // read as it arrives: each piece gives the provider another `timeoutMs` (a streamed reading)
      const reader = res.body?.getReader();
      if (reader) {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          arm();
          chunks.push(value);
          size += value.byteLength;
        }
      }
    } catch {
      throw timedOut ? late() : new CloudVoiceError('network', `The answer from ${hostOf(url)} broke off.`);
    }
    const bytes = new Uint8Array(size);
    let at = 0;
    for (const ch of chunks) { bytes.set(ch, at); at += ch.byteLength; }
    if (!res.ok) {
      const said = scrub(reason(new TextDecoder().decode(bytes.subarray(0, 4000))), c.key);
      const s = res.status;
      const kind: CloudFailure = REGION.test(said) ? 'region' : s === 401 || s === 403 ? 'auth' : s === 402 || s === 429 ? 'quota' : s >= 500 ? 'server' : 'rejected';
      throw new CloudVoiceError(kind, `${s}${said ? `: ${said}` : ''}`, s);
    }
    return bytes;
  } finally {
    clearTimeout(timer);
  }
}

/** a JSON answer, or a `reply` failure */
export function json<T>(bytes: Uint8Array): T {
  try { return JSON.parse(new TextDecoder().decode(bytes)) as T; } catch { throw new CloudVoiceError('reply', 'The answer wasn’t JSON.'); }
}

/**
 * Audio as samples: a WAV (any rate; a streamed one's sizes may be unset) as its header says, else raw 16-bit
 * little-endian mono PCM at `rate` (the format each provider was asked for).
 */
export function samplesOf(bytes: Uint8Array, rate: number): Samples {
  if (bytes.byteLength >= 12 && String.fromCharCode(...bytes.subarray(0, 4)) === 'RIFF') {
    try { const w = wavDecode(bytes); return { pcm16: w.pcm16, sampleRate: w.sampleRate }; } catch (e) { throw new CloudVoiceError('reply', `The audio couldn’t be read: ${(e as Error).message}`); }
  }
  // a JSON error with a 200 is no audio
  if (bytes[0] === 0x7b) throw new CloudVoiceError('reply', 'The answer held no audio.');
  const even = bytes.byteLength & ~1;
  if (!even) throw new CloudVoiceError('reply', 'The answer held no audio.');
  const copy = bytes.slice(0, even);
  return { pcm16: new Int16Array(copy.buffer, 0, even / 2), sampleRate: rate };
}

/** the ISO 639-1 code a provider takes ('ar-SA' → 'ar'); undefined for 'auto' or nothing */
export function isoLanguage(lang: string | undefined): string | undefined {
  if (!lang || lang === 'auto') return undefined;
  const code = lang.split(/[-_]/)[0]!.toLowerCase();
  return /^[a-z]{2,3}$/.test(code) ? code : undefined;
}

/** a recording as a multipart file part */
export function wavBlob(wav: Uint8Array): Blob {
  return new Blob([wav.slice().buffer as ArrayBuffer], { type: 'audio/wav' });
}

/** a URL that is one (an http(s) address), else undefined: a voice's preview must parse as a URL on the wire */
export function urlOrNothing(v: unknown): string | undefined {
  if (typeof v !== 'string' || !/^https?:\/\//i.test(v)) return undefined;
  try { return new URL(v).toString(); } catch { return undefined; }
}

function hostOf(url: string): string {
  try { return new URL(url).host; } catch { return 'the provider'; }
}
