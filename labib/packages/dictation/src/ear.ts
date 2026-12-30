/**
 * What a dictation worker does (`worker.ts` wires it to its messages). One worker reads live, a second one reads the
 * same recording again with a wider search while the person goes on talking, so nothing is left to wait for at the end.
 * Messages are answered in the order they came.
 */
import type { Engine, LiveReading, SecondReading } from './engine';
import { Heard, joinWords, type EngineWord } from './words';

export type EarRole = 'live' | 'second';
export type ToEar =
  /** `kept`: only from this device (the live one has downloaded it) */
  | { type: 'load'; role: EarRole; language: string; kept: boolean }
  | { type: 'start'; id: number }
  | { type: 'pcm'; id: number; pcm: Int16Array }
  | { type: 'finish'; id: number }
  | { type: 'drop'; id: number };
export type FromEar =
  | { type: 'progress'; value: number }
  | { type: 'loaded' }
  | { type: 'text'; id: number; text: string }
  | { type: 'done'; id: number; text: string }
  | { type: 'failed'; detail: string };

export interface EarDeps {
  open(language: string, kept: boolean, onProgress: (p: number) => void): Promise<{ engine: Engine; code: string }>;
  post(m: FromEar): void;
}

type Reading = { id: number; push(pcm: Int16Array): void; finish(): string; free(): void };

export class Ear {
  private queue: Promise<void> = Promise.resolve();
  private engine: Engine | null = null;
  private code = '';
  private role: EarRole = 'live';
  private reading: Reading | null = null;

  constructor(private d: EarDeps) {}

  handle(m: ToEar): Promise<void> {
    this.queue = this.queue.then(() => this.run(m)).catch((e: unknown) => {
      this.end();
      this.d.post({ type: 'failed', detail: e instanceof Error ? e.message : String(e) });
    });
    return this.queue;
  }

  private async run(m: ToEar): Promise<void> {
    if (m.type === 'load') {
      this.role = m.role;
      const { engine, code } = await this.d.open(m.language, m.kept, (value) => this.d.post({ type: 'progress', value }));
      this.engine = engine;
      this.code = code;
      this.d.post({ type: 'loaded' });
      return;
    }
    if (!this.engine) return; // it couldn't load, and said so
    if (m.type === 'start') {
      this.end();
      this.reading = this.role === 'live' ? this.live(m.id, this.engine.live(this.code)) : this.second(m.id, this.engine.second(this.code));
      return;
    }
    const r = this.reading;
    if (!r || r.id !== m.id) return;
    if (m.type === 'pcm') r.push(m.pcm);
    else if (m.type === 'finish') { const text = r.finish(); this.end(); this.d.post({ type: 'done', id: m.id, text }); }
    else this.end();
  }

  private end(): void { const r = this.reading; this.reading = null; r?.free(); }

  private live(id: number, s: LiveReading): Reading {
    const heard = new Heard();
    return {
      id,
      push: (pcm) => { if (heard.take(s.push(pcm))) this.d.post({ type: 'text', id, text: heard.text }); },
      finish: () => { heard.take(s.finish()); return heard.text; },
      free: () => s.free(),
    };
  }

  private second(id: number, s: SecondReading): Reading {
    const words: EngineWord[] = [];
    return { id, push: (pcm) => { words.push(...s.push(pcm)); }, finish: () => { words.push(...s.finish()); return joinWords(words); }, free: () => s.free() };
  }
}
