/**
 * The phone's own speech (`LabibVoice`, android/src/main/java/sa/labib/voice): sherpa-onnx 2.0.0 hears and reads,
 * Silero VAD v5 tells speech, and the models' files download with resume and sha256. No espeak-ng (GPL-3.0) and no
 * piper-phonemize: Nabra Saudi, which needs their phonemes, reads through the paired computer. Android only: elsewhere
 * (iOS, Expo Go, the web) `LabibVoice` is null and the app hears and reads through the paired computer instead
 * (`voice.transcribe` / `voice.speak`).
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

  warmStt(o: { engine: string; dir: string; language?: string }): Promise<{ ms: number }>;
  transcribe(o: { engine: string; dir: string; language?: string; pcm: string; leadMs?: number }): Promise<Heard>;
  transcribeWav(o: { engine: string; dir: string; language?: string; path: string; leadMs?: number }): Promise<Heard>;
  releaseStt(): Promise<null>;
  detectLanguage?(o: { dir?: string; pcm: string; fallback?: string }): Promise<{ language: string; ms: number }>;
  releaseLid?(): Promise<null>;

  warmTts(o: { engine: string; dir: string; variant?: string }): Promise<{ ms: number; sampleRate: number }>;
  synthesize(o: { engine: string; dir: string; variant?: string; speakerId: number; text?: string; language?: string; numSteps?: number; phonemes?: string[] }): Promise<Clip>;
  knownWords(o: { dir: string; variant?: string; words: string[] }): Promise<boolean[]>;
  clipFromWav(base64: string): Promise<Clip>;
  saveClip(clip: number, path: string): Promise<string>;
  releaseTts(): Promise<null>;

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
