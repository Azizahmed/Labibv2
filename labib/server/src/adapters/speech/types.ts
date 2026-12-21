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
  /** LABIB: one of Google's voices ('Varo'); unset: the server's own (`GEMINI_VOICE`) */
  voice?: string;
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
  warm?(language?: string, voice?: string): void;
}

/** how long a reading is, in milliseconds */
export const speechMs = (r: SpeechResult): number => Math.round(((r.pcm.byteLength / 2) / r.sampleRate) * 1000);

/* ------------------------------------------------------------------ a live call (item 83, 2026-12-10) */

/** a tool the voice may call while it talks (`NON_BLOCKING`: it goes on talking while the app runs it) */
export interface LiveTool { name: string; description: string; parameters?: Record<string, unknown>; behavior: 'NON_BLOCKING' | 'BLOCKING' }
export interface LiveSetup {
  language?: string;
  voice?: string;
  /** who the voice is and how it talks, already cut to length */
  systemInstruction?: string;
  tools?: LiveTool[];
}
export interface LiveToolCall { id: string; name: string; args: Record<string, unknown> }
export interface LiveToolResponse { id: string; name: string; response: Record<string, unknown>; scheduling: 'WHEN_IDLE' | 'INTERRUPT' | 'SILENT' }

/** what a live session tells whoever opened it; never called after `onClose` */
export interface LiveEvents {
  /** the voice: 16-bit little-endian mono PCM, whole samples */
  onAudio(pcm: Uint8Array, sampleRate: number): void;
  /** the person talked over the voice: it stopped */
  onInterrupted(): void;
  onInputTranscript(text: string): void;
  onOutputTranscript(text: string): void;
  onTurnComplete(): void;
  onToolCall(calls: LiveToolCall[]): void;
  onToolCallCancellation(ids: string[]): void;
  /** the session is over: `null` when it was closed from here, else why it broke */
  onClose(err: SpeechError | null): void;
}

/** One conversation with the voice, speech to speech. Nothing sent after `close` goes anywhere. */
export interface LiveSession {
  /** the mic: 16-bit little-endian mono PCM at 16 kHz */
  audio(pcm: Uint8Array): void;
  audioEnd(): void;
  text(text: string): void;
  toolResponse(r: LiveToolResponse): void;
  close(): void;
}

export interface LiveProvider {
  readonly name: string;
  /** resolves once the voice is set up; throws `SpeechError` when it can't be */
  open(setup: LiveSetup, events: LiveEvents): Promise<LiveSession>;
}

/** how long a piece of 16-bit mono audio is, in milliseconds (not rounded: a call adds many up) */
export const pcmMs = (bytes: number, sampleRate: number): number => ((bytes / 2) / sampleRate) * 1000;
