/**
 * Live dictation on the phone with its own model (TinyASR, modules/labib-voice `Tiny.kt`): the words show while they are
 * said, and the text kept at the end is a second reading of the whole recording, as in the desktop's window
 * (@labib/dictation). Here the phone also tells Arabic and English apart by itself: it starts in the likelier one, and
 * when the first seconds are in the other it begins again in that one with what was already said. Pure: the engine is
 * passed in (the native module, a fake in the tests).
 */
import { Heard, finalText, joinWords, type EngineEvent, type EngineWord } from '@labib/dictation/words';

const RATE = 16_000;
/** how much is heard before the language is told, and how much more before it is asked again (seconds) */
export const TELL_FIRST = 3;
export const TELL_AGAIN = 5;
/** the language is settled once it was told this often (silence tells nothing) */
const TOLD_ENOUGH = 2;
/** what it is told from: the latest seconds */
const TELL_FROM = 10;
/** how long the second reading may take after the last word, before the live words are kept instead */
export const SECOND_WAIT_MS = 4_000;

/** The native engine, one dictation by its number; `words` and events are its own JSON. */
export interface LiveEngine {
  open(id: number, language: string): Promise<unknown>;
  push(id: number, pcm: Int16Array): Promise<string | null>;
  finish(id: number): Promise<string | null>;
  reread(id: number): Promise<string[]>;
  close(id: number): void;
  /** which of `languages` is spoken; null when nobody speaks */
  tell(pcm: Int16Array, languages: readonly string[]): Promise<string | null>;
}

/** the engine's pieces of words as text */
export const wordsOf = (pieces: readonly string[]): string => joinWords(pieces.flatMap((p) => JSON.parse(p) as EngineWord[]));

let nextId = 1;

export class LiveDictation {
  private id = 0;
  private language: string;
  private heard = new Heard();
  /** what was said so far, while the language may still turn out to be another; null once it is known */
  private said: Int16Array[] | null;
  private samples = 0;
  private askAt = TELL_FIRST * RATE;
  private told = 0;
  private work: Promise<void> = Promise.resolve();
  private failure: unknown = null;
  private over = false;

  /** `languages`: the ones it may be, the likeliest first; `onText`: the words so far */
  constructor(private engine: LiveEngine, private languages: readonly string[], private onText: (text: string) => void, private wait = SECOND_WAIT_MS) {
    this.language = languages[0]!;
    this.said = languages.length > 1 ? [] : null;
    this.next(() => this.begin());
  }

  push(pcm: Int16Array): void {
    if (this.over || !pcm.length) return;
    this.next(async () => {
      this.samples += pcm.length;
      this.said?.push(pcm);
      await this.take(pcm);
      if (!this.said || this.samples < this.askAt) return;
      this.askAt = this.samples + TELL_AGAIN * RATE;
      await this.settle();
    });
  }

  /** The text of the whole dictation. */
  async finish(): Promise<string> {
    this.over = true;
    this.next(async () => {
      // a short one, whose language isn't settled yet
      if (this.said) await this.settle();
      this.read(await this.engine.finish(this.id));
    });
    await this.work;
    try {
      if (this.failure) { if (this.heard.text) return this.heard.text; throw this.failure; }
      let timer: ReturnType<typeof setTimeout> | undefined;
      const late = new Promise<null>((ok) => { timer = setTimeout(() => ok(null), this.wait); });
      const second = await Promise.race([this.engine.reread(this.id).then(wordsOf, () => null), late]);
      clearTimeout(timer);
      return finalText(this.heard.text, second);
    } finally { this.engine.close(this.id); }
  }

  cancel(): void {
    if (this.over) return;
    this.over = true;
    this.failure ??= new Error('cancelled'); // what still waits its turn is left out
    void this.work.then(() => this.engine.close(this.id));
  }

  /** one thing after another; after a failure nothing more is tried, and `finish` says so */
  private next(step: () => Promise<void>): void {
    this.work = this.work.then(() => (this.failure ? undefined : step())).catch((e: unknown) => { this.failure = e ?? new Error('dictation failed'); });
  }

  private async begin(): Promise<void> {
    this.id = nextId++;
    this.heard = new Heard();
    await this.engine.open(this.id, this.language);
  }

  private async take(pcm: Int16Array): Promise<void> { this.read(await this.engine.push(this.id, pcm)); }

  private read(events: string | null): void {
    if (events && this.heard.take(JSON.parse(events) as EngineEvent[])) this.onText(this.heard.text);
  }

  /** the language as it sounds now: another one than it reads in, and it begins again in that one */
  private async settle(): Promise<void> {
    const said = joined(this.said ?? []);
    if (!said.length) return;
    const language = await this.engine.tell(said.subarray(Math.max(0, said.length - TELL_FROM * RATE)), this.languages).catch(() => null);
    if (!language || !this.languages.includes(language)) return;
    if (++this.told >= TOLD_ENOUGH) this.said = null;
    if (language === this.language) return;
    this.engine.close(this.id);
    this.language = language;
    await this.begin();
    await this.take(said);
  }
}

function joined(parts: readonly Int16Array[]): Int16Array {
  const out = new Int16Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}
