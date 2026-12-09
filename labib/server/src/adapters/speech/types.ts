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
  /** 16-bit little-endian mono PCM */
  pcm: Uint8Array;
  sampleRate: number;
}

/** why a reading failed: `auth` and `quota` are ours to fix (the key, the billing), the rest may pass */
export type SpeechFailure = 'network' | 'auth' | 'quota' | 'server' | 'timeout' | 'rejected' | 'reply' | 'region';
export class SpeechError extends Error {
  constructor(readonly kind: SpeechFailure, message: string) { super(message); this.name = 'SpeechError'; }
}

export interface SpeechProvider {
  readonly name: string;
  /** throws `SpeechError` */
  speak(req: SpeechRequest): Promise<SpeechResult>;
}

/** how long a reading is, in milliseconds */
export const speechMs = (r: SpeechResult): number => Math.round(((r.pcm.byteLength / 2) / r.sampleRate) * 1000);
