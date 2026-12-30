/**
 * The phone's own speech (`LabibVoice`, android/src/main/java/sa/labib/voice and ios/): on Android it hears Arabic and
 * English with TinyASR (`tiny…`, which an iPhone doesn't have yet), and the other languages, or on an iPhone all of them,
 * with Cohere Transcribe 2 Nano (sherpa-onnx 2.0.0 on Android, Core ML on iOS); Silero VAD v5 tells speech, and the model's files download with
 * resume and sha256. It reads nothing itself: replies come through the paired computer (`voice.speak`) and play here.
 * No espeak-ng (GPL-3.0) and no piper-phonemize. Elsewhere (Expo Go, the web) `LabibVoice` is null and the app hears
 * through the paired computer too (`voice.transcribe`).
 */
import { requireOptionalNativeModule } from 'expo';

export interface VoiceInfo {
  available: boolean;
  backend?: 'sherpa-onnx' | 'coreml';
  sherpaOnnx: string | null;
  onnxruntime: string | null;
  abi: string | null;
  cores: number;
  threads: number;
  memoryBytes: number;
  model: string;
  emulator: boolean;
  /** TinyASR runs here (`tinyWarm`, `tinyHear`…); unset on an iPhone and in builds before it */
  tinyasr?: boolean;
  debug: boolean;
  /** `<files>/voice-models`: each model in its folder, as on the desktop */
  modelsRoot: string;
}

export interface Clip { clip: number; sampleRate: number; durationMs: number; ms?: number }
export interface Heard { text: string; ms: number; audioMs: number }
export type CaptureEvent = { pcm: string; probs: number[] | null; db: number };
export type PlaybackEvent = { clip: number; state: 'start' | 'level' | 'end' | 'error'; db: number };
export type LivePlaybackEvent = { state: 'start' | 'level' | 'idle'; db: number };
export type DownloadEvent = { id: string; have: number };

interface Subscription { remove(): void }

export interface LabibVoiceNative {
  info(): VoiceInfo;
  space(): Promise<{ free: number; total: number }>;
  network(): Promise<{ connected: boolean; metered: boolean; cellular: boolean; wifi: boolean }>;
  stat(paths: string[]): Promise<{ size: number; part: number }[]>;
  readText(path: string): Promise<string | null>;
  writeText(path: string, text: string): Promise<null>;
  remove(path: string): Promise<boolean>;
  usage(path: string): Promise<number>;
  sha256(path: string): Promise<string>;
  download(o: { id: string; url: string; dest: string; bytes: number; sha256: string }): Promise<true>;
  cancelDownload(id: string): void;

  warmStt(o: { dir: string; language?: string }): Promise<{ ms: number }>;
  transcribe(o: { dir: string; language?: string; pcm: string }): Promise<Heard>;
  transcribeWav(o: { dir: string; language?: string; path: string }): Promise<Heard>;
  releaseStt(): Promise<null>;
  /** Apple's own (iPhone only; on Android TinyASR's folder has what tells the language, `tinyTell`) */
  detectLanguage?(o: { dir?: string; pcm: string; fallback?: string }): Promise<{ language: string; ms: number }>;
  releaseLid?(): Promise<null>;

  /* TinyASR (Tiny.kt), where `info().tinyasr`: `dir`, its folder; `words` and events, the engine's own JSON (@labib/dictation/words) */
  tinyWarm?(o: { dir: string; language: string }): Promise<{ ms: number }>;
  tinyHear?(o: { dir: string; languages: string[]; pcm?: string; /** debug builds: a WAV file on the phone */ path?: string }): Promise<{ language: string; words: string[]; ms: number; audioMs: number }>;
  tinyTell?(o: { dir: string; languages: string[]; pcm: string }): Promise<string | null>;
  tinyOpen?(o: { id: number; dir: string; language: string }): Promise<null>;
  tinyPush?(id: number, pcm: string): Promise<string | null>;
  tinyFinish?(id: number): Promise<string | null>;
  tinyReread?(id: number): Promise<string[]>;
  tinyClose?(id: number): void;
  tinyRelease?(): Promise<null>;

  clipFromWav(base64: string): Promise<Clip>;

  play(clip: number): void;
  dropClip(clip: number): void;
  stopPlayback(): void;
  duck(on: boolean): void;
  enqueueLivePcm?(pcm: string, sampleRate: number): void;
  flushLivePlayback?(): void;

  micPermission(ask: boolean): Promise<{ granted: boolean; canAskAgain?: boolean; status?: string }>;
  startCapture(o: { mode: 'call' | 'dictation'; wav?: string; vad?: boolean; /** Silero VAD's file on the phone (downloaded, not in the app) */ vadPath?: string }): Promise<true>;
  stopCapture(): void;
  endSession(): void;

  addListener(event: 'onCapture', fn: (e: CaptureEvent) => void): Subscription;
  addListener(event: 'onPlayback', fn: (e: PlaybackEvent) => void): Subscription;
  addListener(event: 'onLivePlayback', fn: (e: LivePlaybackEvent) => void): Subscription;
  addListener(event: 'onDownload', fn: (e: DownloadEvent) => void): Subscription;
  addListener(event: 'onCaptureError', fn: (e: { message: string }) => void): Subscription;
}

export const LabibVoice = requireOptionalNativeModule<LabibVoiceNative>('LabibVoice');
