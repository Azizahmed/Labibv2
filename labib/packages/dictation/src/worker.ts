/** The dictation worker (one live, one for the second reading): see `ear.ts`. */
import relaxedUrl from '../assets/tinyasr-relaxed.wasm?url';
import plainUrl from '../assets/tinyasr.wasm?url';
import { Ear, type FromEar, type ToEar } from './ear';
import { Engine } from './engine';
import { browserShelf, fetchAll, haveAll } from './files';
import { packFor, VAD_FILE } from './packs';

const scope = self as unknown as { postMessage(m: FromEar): void; onmessage: ((e: MessageEvent<ToEar>) => void) | null };

/** the build with the faster instructions where the browser has them (the results are the same) */
async function wasm(): Promise<ArrayBuffer> {
  const read = async (url: string) => (await fetch(url)).arrayBuffer();
  const fast = await read(relaxedUrl).catch(() => null);
  return fast && WebAssembly.validate(fast) ? fast : read(plainUrl);
}

const ear = new Ear({
  post: (m) => scope.postMessage(m),
  async open(language, kept, onProgress) {
    const pack = packFor(language);
    if (!pack) throw new Error(`no live model for ${language}`);
    const shelf = browserShelf();
    const files = [pack.file, VAD_FILE];
    if (kept && !(await haveAll(files, shelf))) throw new Error('not kept on this device');
    const [[model, vad], code] = await Promise.all([fetchAll(files, shelf, onProgress), wasm()]);
    return { engine: await Engine.load({ wasm: code, model: model!, vad: vad! }), code: pack.code };
  },
});
scope.onmessage = (e) => { void ear.handle(e.data); };
