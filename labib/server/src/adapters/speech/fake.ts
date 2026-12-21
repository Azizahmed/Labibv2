import { SpeechError, type LiveEvents, type LiveProvider, type LiveSession, type LiveSetup, type LiveToolResponse, type SpeechOptions, type SpeechProvider, type SpeechRequest, type SpeechResult } from './types';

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
  /** LABIB: voices refused the way Google refuses a name it doesn't have */
  refusesVoices: string[] = [];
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
    if (req.voice && this.refusesVoices.includes(req.voice)) throw new SpeechError('rejected', `Unknown voice: ${req.voice}`);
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

/* ------------------------------------------------------------------ a live call */

/** what one fake session was sent, for the tests */
export interface FakeLiveLog { setup: LiveSetup; audioBytes: number; audioEnds: number; texts: string[]; toolResponses: LiveToolResponse[]; closed: boolean }

/**
 * A live call for development and the tests, with the whole protocol and no key. It "hears" by loudness: samples above
 * `LOUD` are the person speaking, a quiet piece (or `audioEnd`) after them ends their turn. It then answers with a tone
 * as long as `replySeconds`, piece by piece at `pace` times real time (0: all at once), with the words it "says" as the
 * output transcript. Speech while it answers cuts the answer short (`interrupted`). When the call declared a tool and
 * the turn asks for work (`callTool`, or a written turn that starts with "do:", or `toolAfterMs` of speech), it calls
 * the tool, says a short line meanwhile, and speaks the tool's answer when it comes.
 */
export class FakeLiveProvider implements LiveProvider {
  readonly name = 'fake';
  readonly sampleRate = 24_000;
  readonly sessions: FakeLiveLog[] = [];
  failWith: SpeechError | null = null;
  /** LABIB: voices refused the way Google refuses a name it doesn't have */
  refusesVoices: string[] = [];
  /** seconds of voice per answer */
  replySeconds = 2;
  pieceMs = 100;
  /** how fast the voice is made against real time; 0: at once */
  pace = 0;
  /** the next turn calls the call's first tool with these arguments (once) */
  callTool: Record<string, unknown> | null = null;
  /** a spoken turn this long asks for work (unset: never by length) */
  toolAfterMs: number | null = null;
  /** what it says it heard, and what it says */
  heard = 'fake: what you said';
  says = 'fake: the answer';

  async open(setup: LiveSetup, events: LiveEvents): Promise<LiveSession> {
    if (this.failWith) throw this.failWith;
    if (setup.voice && this.refusesVoices.includes(setup.voice)) throw new SpeechError('rejected', `Unknown voice: ${setup.voice}`);
    const log: FakeLiveLog = { setup, audioBytes: 0, audioEnds: 0, texts: [], toolResponses: [], closed: false };
    this.sessions.push(log);
    const LOUD = 500;
    let speaking = false;
    let spokenBytes = 0;
    /** the answer being made: aborting it stops its pieces */
    let answer: AbortController | null = null;
    let calls = 0;
    const tool = setup.tools?.[0];
    const tone = (seconds: number): Uint8Array => {
      const n = Math.round(seconds * this.sampleRate);
      const pcm = new Int16Array(n);
      for (let i = 0; i < n; i++) pcm[i] = Math.round(1200 * Math.sin((2 * Math.PI * 220 * i) / this.sampleRate));
      return new Uint8Array(pcm.buffer);
    };
    const say = async (words: string, seconds: number): Promise<void> => {
      answer?.abort();
      const mine = (answer = new AbortController());
      const bytes = tone(seconds);
      const step = Math.max(2, Math.round((this.pieceMs / 1000) * this.sampleRate) * 2);
      events.onOutputTranscript(words);
      for (let at = 0; at < bytes.byteLength; at += step) {
        if (mine.signal.aborted || log.closed) return;
        events.onAudio(bytes.subarray(at, Math.min(bytes.byteLength, at + step)), this.sampleRate);
        if (this.pace > 0) await new Promise((r) => setTimeout(r, this.pieceMs / this.pace));
        else await Promise.resolve();
      }
      if (mine.signal.aborted || log.closed) return;
      if (answer === mine) answer = null;
      events.onTurnComplete();
    };
    const turn = (wantsWork: boolean): void => {
      const args = this.callTool ?? (wantsWork ? { task: this.heard } : null);
      this.callTool = null;
      if (tool && args) {
        events.onToolCall([{ id: `fake-call-${++calls}`, name: tool.name, args }]);
        void say('fake: one moment', Math.min(1, this.replySeconds));
        return;
      }
      void say(this.says, this.replySeconds);
    };
    return {
      audio: (pcm) => {
        if (log.closed) return;
        log.audioBytes += pcm.byteLength;
        const s = new Int16Array(pcm.buffer.slice(pcm.byteOffset, pcm.byteOffset + (pcm.byteLength & ~1)));
        let loud = false;
        for (let i = 0; i < s.length; i += 8) if (Math.abs(s[i]!) > LOUD) { loud = true; break; }
        if (loud) {
          if (!speaking) {
            speaking = true;
            spokenBytes = 0;
            // talking over the voice stops it
            if (answer) { answer.abort(); answer = null; events.onInterrupted(); }
            events.onInputTranscript(this.heard);
          }
          spokenBytes += pcm.byteLength;
        } else if (speaking) {
          speaking = false;
          turn(this.toolAfterMs !== null && spokenBytes / 32 >= this.toolAfterMs);
        }
      },
      audioEnd: () => { if (log.closed) return; log.audioEnds++; if (speaking) { speaking = false; turn(false); } },
      text: (text) => { if (log.closed) return; log.texts.push(text); events.onInputTranscript(text); turn(/^do:/i.test(text)); },
      toolResponse: (r) => {
        if (log.closed) return;
        log.toolResponses.push(r);
        if (r.scheduling === 'SILENT') return;
        const result = typeof r.response.result === 'string' ? r.response.result : JSON.stringify(r.response);
        void say(`fake: ${result}`, this.replySeconds);
      },
      close: () => { if (log.closed) return; log.closed = true; answer?.abort(); events.onClose(null); },
    };
  }
}
