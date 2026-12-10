/**
 * What the spoken-replies service needs from a speech provider, and nothing about Google in particular (`gemini.ts` is
 * one implementation, `fake.ts` the one development and the tests use). The provider's key is the server's own: it
 * never leaves this process, and no failure's words hold it.
 */
export interface SpeechRequest {
  /** plain words, no Markdown */
  text: string;
  /** ISO 639-1; unset: the language the words are in */
  language?: string;
}
export interface SpeechResult {
  /** 16-bit little-endian mono PCM: everything that was made, also of a reading cut short */
  pcm: Uint8Array;
  sampleRate: number;
  /** the reading was stopped before its end (`SpeechOptions.signal`) or broke off with audio already made */
  cut?: boolean;
  /** how long it took, for the log (no words, no key) */
  timing?: SpeechTiming;
}

/** A reading's times in milliseconds from the moment it was asked for. */
export interface SpeechTiming {
  /** a session opened ahead of time took it (`SpeechProvider.warm`), so it waited for no handshake */
  warm: boolean;
  /** until the session was ready to take the words */
  readyMs: number;
  /** until the first audio came (null: none did) */
  firstMs: number | null;
  /** until the last */
  totalMs: number;
}

export interface SpeechOptions {
  /** each piece of audio as it is made (16-bit little-endian mono PCM, whole samples), in order */
  onAudio?: (pcm: Uint8Array, sampleRate: number) => void;
  /** aborted: the reading stops and what was made so far is the result (`cut`) */
  signal?: AbortSignal;
}

/** why a reading failed: `auth` and `quota` are ours to fix (the key, the billing), the rest may pass */
export type SpeechFailure = 'network' | 'auth' | 'quota' | 'server' | 'timeout' | 'rejected' | 'reply' | 'region';
export class SpeechError extends Error {
  constructor(readonly kind: SpeechFailure, message: string) { super(message); this.name = 'SpeechError'; }
}

export interface SpeechProvider {
  readonly name: string;
  /** throws `SpeechError`; with audio already made, a failure is a `cut` result instead (it was heard and is counted) */
  speak(req: SpeechRequest, opts?: SpeechOptions): Promise<SpeechResult>;
  /** a reading in `language` is likely soon (a call is on): whatever can be made ready ahead is. Never throws. */
  warm?(language?: string): void;
}

/** how long a reading is, in milliseconds */
export const speechMs = (r: SpeechResult): number => Math.round(((r.pcm.byteLength / 2) / r.sampleRate) * 1000);
