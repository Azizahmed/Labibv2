/**
 * Overlapped Arabic/English spoken-language detection for Cohere Transcribe 2 Nano (both Android ONNX and iOS Core ML).
 * Runs LID concurrently while the user is still speaking (as soon as ~1.8s of speech frames arrive) so turn end has
 * virtually zero extra wait before calling `transcribe(language: 'ar' | 'en')`.
 */
import type { VoiceModelSpec } from '@appubot/protocol';

export const LID_DIR = 'whisper-tiny-lid';

export const LID_FILES = [
  {
    name: 'tiny-encoder.int8.onnx',
    bytes: 12_937_772,
    sha256: 'd24fb083ae3b1041fc24e97971d60e280c9342201fbb67b0ab428a8b4a51a434',
    url: 'https://huggingface.co/csukuangfj/sherpa-onnx-whisper-tiny/resolve/main/tiny-encoder.int8.onnx',
  },
  {
    name: 'tiny-decoder.int8.onnx',
    bytes: 89_855_401,
    sha256: 'd2fece8dd42771f1df975c6c0445770d0c292bf7547c2cae04a6c0cc57540925',
    url: 'https://huggingface.co/csukuangfj/sherpa-onnx-whisper-tiny/resolve/main/tiny-decoder.int8.onnx',
  },
] as const;

export const IOS_COHERE_NANO_SPEC: VoiceModelSpec = {
  id: 'cohere-transcribe-2-nano',
  dir: 'cohere-transcribe-2-nano-coreml',
  base: 'https://huggingface.co/whispernotes/cohere-transcribe-2-nano-coreml/resolve/212777cb7025541cf20a715c95cfd022e6ad11d1/',
  files: [
    {
      name: 'cohere-transcribe-2-nano-coreml.zip',
      bytes: 518_807_947,
      sha256: '978146f4df1c52f6ea76775f37abbeb07a6067a3c899604d73b495ec64ad60cd',
    },
  ],
};

/** Maps a raw detector tag (`ar`, `en`, `fr`, `""`, null...) strictly to `'ar' | 'en'`, biased to `uiLang` when unsure. */
export function pickArabicOrEnglish(detected: string | null | undefined, uiLang: string): 'ar' | 'en' {
  const norm = (detected ?? '').trim().toLowerCase().split(/[-_]/)[0] ?? '';
  if (norm === 'ar') return 'ar';
  if (norm === 'en') return 'en';
  return uiLang.trim().toLowerCase().startsWith('ar') ? 'ar' : 'en';
}

export interface LangDetectorOptions {
  /** Samples needed before firing background detection (~1.0s @ 16 kHz). */
  targetSamples?: number;
  /** Minimum utterance length to run sequential fallback if background never fired (~0.6s @ 16 kHz). */
  minSamples?: number;
  /** Maximum time to wait for LID at turn end before falling back so latency stays crisp (ms). */
  timeoutMs?: number;
  fallback: () => 'ar' | 'en';
  detect: (pcm: Int16Array) => Promise<string | null>;
}

/**
 * Buffers early speech chunks per utterance and fires `detect` once `targetSamples` have arrived, overlapping inference
 * with the rest of the user's sentence.
 */
export class OverlappedLangDetector {
  private readonly targetSamples: number;
  private readonly minSamples: number;
  private readonly timeoutMs: number;
  private readonly fallback: () => 'ar' | 'en';
  private readonly detect: (pcm: Int16Array) => Promise<string | null>;

  private chunks: Int16Array[] = [];
  private buffered = 0;
  private pending: Promise<string | null> | null = null;

  constructor(opts: LangDetectorOptions) {
    this.targetSamples = opts.targetSamples ?? 16_000;
    this.minSamples = opts.minSamples ?? 9_600;
    this.timeoutMs = opts.timeoutMs ?? 250;
    this.fallback = opts.fallback;
    this.detect = opts.detect;
  }

  push(pcm: Int16Array, speechProb: number | null): void {
    if (this.pending || pcm.length === 0) return;
    if (speechProb !== null && speechProb < 0.4) return;
    this.chunks.push(pcm.slice());
    this.buffered += pcm.length;
    if (this.buffered >= this.targetSamples) {
      const joined = concatLimited(this.chunks, this.targetSamples);
      this.chunks = [];
      this.buffered = 0;
      this.pending = this.detect(joined).catch(() => null);
    }
  }

  async resolve(utterance: Int16Array): Promise<'ar' | 'en'> {
    if (this.pending) {
      const raw = await withTimeout(this.pending, this.timeoutMs);
      return pickArabicOrEnglish(raw, this.fallback());
    }
    if (utterance.length >= this.minSamples) {
      const slice = utterance.length > this.targetSamples ? utterance.subarray(0, this.targetSamples) : utterance;
      const raw = await withTimeout(this.detect(slice).catch(() => null), this.timeoutMs);
      return pickArabicOrEnglish(raw, this.fallback());
    }
    return this.fallback();
  }

  reset(): void {
    this.chunks = [];
    this.buffered = 0;
    this.pending = null;
  }
}

function withTimeout(p: Promise<string | null>, ms: number): Promise<string | null> {
  if (ms <= 0) return p;
  return new Promise((resolve) => {
    let settled = false;
    const t = setTimeout(() => {
      if (!settled) { settled = true; resolve(null); }
    }, ms);
    p.then(
      (v) => { if (!settled) { settled = true; clearTimeout(t); resolve(v); } },
      () => { if (!settled) { settled = true; clearTimeout(t); resolve(null); } },
    );
  });
}

function concatLimited(chunks: readonly Int16Array[], limit: number): Int16Array {
  const out = new Int16Array(limit);
  let offset = 0;
  for (const c of chunks) {
    const take = Math.min(c.length, limit - offset);
    out.set(c.subarray(0, take), offset);
    offset += take;
    if (offset >= limit) break;
  }
  return out;
}
