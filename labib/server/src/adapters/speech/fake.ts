import { SpeechError, type SpeechOptions, type SpeechProvider, type SpeechRequest, type SpeechResult } from './types';

/**
 * Speech for development and the tests: a quiet tone as long as the words would take to say (15 characters a second),
 * so the counting, the allowance's end and the apps' playback can all be seen without a key. `failWith` makes the next
 * readings fail the way a provider would. `delays` makes it slow the way a real provider is (a session to open unless
 * one was warmed, a wait for the first audio, audio made at `pace` times real time), so streaming can be measured.
 */
export class FakeSpeechProvider implements SpeechProvider {
  readonly name = 'fake';
  readonly sampleRate = 24_000;
  /** every request made, in order */
  readonly asked: SpeechRequest[] = [];
  /** the languages warmed, in order */
  readonly warmed: (string | undefined)[] = [];
  failWith: SpeechError | null = null;
  /** seconds a reading lasts whatever its words (unset: by their length) */
  seconds: number | null = null;
  /** unset: everything at once */
  delays: { openMs: number; firstMs: number; pace: number } | null = null;
  /** milliseconds of audio in each piece handed to `onAudio` */
  pieceMs = 100;
  private spare = 0;

  warm(language?: string): void { this.warmed.push(language); this.spare = 1; }

  async speak(req: SpeechRequest, opts: SpeechOptions = {}): Promise<SpeechResult> {
    this.asked.push(req);
    if (this.failWith) throw this.failWith;
    const t0 = Date.now();
    const seconds = this.seconds ?? Math.max(0.5, req.text.length / 15);
    const samples = Math.round(seconds * this.sampleRate);
    const pcm = new Int16Array(samples);
    for (let i = 0; i < samples; i++) pcm[i] = Math.round(1200 * Math.sin((2 * Math.PI * 220 * i) / this.sampleRate));
    const bytes = new Uint8Array(pcm.buffer);
    const d = this.delays;
    const warm = this.spare > 0;
    this.spare = 0;
    const wait = (ms: number) => (ms > 0 && !opts.signal?.aborted ? new Promise<void>((r) => { const t = setTimeout(r, ms); opts.signal?.addEventListener('abort', () => { clearTimeout(t); r(); }, { once: true }); }) : Promise.resolve());
    if (d && !warm) await wait(d.openMs);
    const readyMs = Date.now() - t0;
    if (d) await wait(d.firstMs);
    const step = Math.max(2, Math.round((this.pieceMs / 1000) * this.sampleRate) * 2);
    let made = 0;
    let firstMs: number | null = null;
    while (made < bytes.byteLength && !opts.signal?.aborted) {
      const piece = bytes.subarray(made, Math.min(bytes.byteLength, made + step));
      made += piece.byteLength;
      firstMs ??= Date.now() - t0;
      opts.onAudio?.(piece, this.sampleRate);
      if (d && made < bytes.byteLength) await wait(this.pieceMs / d.pace);
    }
    return { pcm: bytes.subarray(0, made), sampleRate: this.sampleRate, ...(made < bytes.byteLength ? { cut: true } : {}), timing: { warm, readyMs, firstMs, totalMs: Date.now() - t0 } };
  }
}
