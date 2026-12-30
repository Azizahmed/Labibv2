/**
 * A whole recording to words, in Node: a voice note, an audio file, what the Chrome extension or a phone sends. The
 * computer's voice host runs it (apps/desktop `voiceHostCore.ts`), on a person's own computer and on a cloud one alike.
 * Nothing here knows where the files are: `file` reads one of the model's, unpacked.
 */
import { Engine, LanguageEar, RATE } from './engine';
import { packFor } from './packs';
import { joinWords, type EngineWord } from './words';

export interface RecordingFiles {
  /** TinyASR's WebAssembly build this machine can run */
  wasm(): Promise<BufferSource>;
  file(name: string): Promise<Uint8Array>;
}

const VAD = 'silero_vad.onnx';
const LID = 'tinylid.bin';
/** the start of a recording is enough to tell its language */
const TELL_SECONDS = 30;
/** given to the model in pieces, so a long recording is never copied whole */
const PIECE = 10 * RATE;

export class RecordingEar {
  /** one language's model at a time: the memory of two is for nobody */
  private loaded: { language: string; engine: Engine } | null = null;
  private tells: LanguageEar | null = null;

  constructor(private from: RecordingFiles) {}

  /** Loads what hearing these languages needs. */
  async warm(languages: readonly string[]): Promise<void> {
    if (languages.length > 1) await this.teller();
    await this.engine(languages[0]!);
  }

  /** What is said, in the likeliest of `languages` (the first of them when that can’t be told). */
  async hear(pcm: Int16Array, languages: readonly string[]): Promise<string> {
    const told = (languages.length > 1 ? (await this.teller()).detect(pcm.subarray(0, TELL_SECONDS * RATE), languages) : undefined) ?? languages[0]!;
    const { engine, code } = await this.engine(told);
    const reading = engine.second(code);
    try {
      const words: EngineWord[] = [];
      for (let i = 0; i < pcm.length; i += PIECE) words.push(...reading.push(pcm.subarray(i, i + PIECE)));
      words.push(...reading.finish());
      return joinWords(words);
    } finally { reading.free(); }
  }

  private async teller(): Promise<LanguageEar> {
    if (!this.tells) {
      const [wasm, model, vad] = await Promise.all([this.from.wasm(), this.from.file(LID), this.from.file(VAD)]);
      this.tells = await LanguageEar.load({ wasm, model, vad });
    }
    return this.tells;
  }

  private async engine(language: string): Promise<{ engine: Engine; code: string }> {
    const pack = packFor(language);
    if (!pack) throw new Error(`no model for ${language}`);
    if (this.loaded?.language !== language) {
      this.loaded = null;
      const [wasm, model, vad] = await Promise.all([this.from.wasm(), this.from.file(pack.file.name), this.from.file(VAD)]);
      this.loaded = { language, engine: await Engine.load({ wasm, model, vad }) };
    }
    return { engine: this.loaded.engine, code: pack.code };
  }
}
