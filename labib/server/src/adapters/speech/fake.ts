import { SpeechError, type SpeechProvider, type SpeechRequest, type SpeechResult } from './types';

/**
 * Speech for development and the tests: a quiet tone as long as the words would take to say (15 characters a second),
 * so the counting, the allowance's end and the apps' playback can all be seen without a key. `failWith` makes the next
 * readings fail the way a provider would.
 */
export class FakeSpeechProvider implements SpeechProvider {
  readonly name = 'fake';
  readonly sampleRate = 24_000;
  /** every request made, in order */
  readonly asked: SpeechRequest[] = [];
  failWith: SpeechError | null = null;
  /** seconds a reading lasts whatever its words (unset: by their length) */
  seconds: number | null = null;

  async speak(req: SpeechRequest): Promise<SpeechResult> {
    this.asked.push(req);
    if (this.failWith) throw this.failWith;
    const seconds = this.seconds ?? Math.max(0.5, req.text.length / 15);
    const samples = Math.round(seconds * this.sampleRate);
    const pcm = new Int16Array(samples);
    for (let i = 0; i < samples; i++) pcm[i] = Math.round(1200 * Math.sin((2 * Math.PI * 220 * i) / this.sampleRate));
    return { pcm: new Uint8Array(pcm.buffer), sampleRate: this.sampleRate };
  }
}
