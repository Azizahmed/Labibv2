/**
 * Single Web Worker for turn-based meeting transcription: keeps browser memory lean by loading each needed language
 * model once inside one worker, resetting live sessions cleanly between turns, and running `second()` (+ `tinylid`
 * when language is `auto`) per completed short turn (2–25 s) to avoid TinyASR issue 107 pause drops.
 */
import relaxedUrl from '../assets/tinyasr-relaxed.wasm?url';
import plainUrl from '../assets/tinyasr.wasm?url';
import { Engine, LanguageEar, type LiveReading } from './engine';
import { browserShelf, fetchAll } from './files';
import type { MeetingChannel } from './meetingTurn';
import { LID_FILE, packFor, VAD_FILE } from './packs';
import { finalText, Heard, joinWords, type EngineWord } from './words';

export type MeetingLang = 'auto' | 'ar' | 'en';

export type ToMeetingWorker =
  | { type: 'load'; language: MeetingLang }
  | { type: 'liveChunk'; channel: MeetingChannel; pcm: Int16Array }
  | { type: 'transcribeTurn'; id: number; channel: MeetingChannel; startMs: number; endMs: number; pcm: Int16Array }
  | { type: 'close' };

export type FromMeetingWorker =
  | { type: 'progress'; value: number }
  | { type: 'loaded' }
  | { type: 'partial'; channel: MeetingChannel; text: string }
  | { type: 'segment'; id: number; channel: MeetingChannel; startMs: number; endMs: number; text: string; lang: string }
  | { type: 'failed'; detail: string };

const scope = self as unknown as {
  postMessage(m: FromMeetingWorker): void;
  onmessage: ((e: MessageEvent<ToMeetingWorker>) => void) | null;
};

async function loadWasm(): Promise<ArrayBuffer> {
  const read = async (url: string) => (await fetch(url)).arrayBuffer();
  const fast = await read(relaxedUrl).catch(() => null);
  return fast && WebAssembly.validate(fast) ? fast : read(plainUrl);
}

let modeLang: MeetingLang = 'auto';
let engines: Partial<Record<'ar' | 'en', Engine>> = {};
let lid: LanguageEar | null = null;
let lastLang: 'ar' | 'en' = 'ar';
let liveState: { channel: MeetingChannel; lang: 'ar' | 'en'; session: LiveReading; heard: Heard } | null = null;
let queue: Promise<void> = Promise.resolve();

function dropLive(): void {
  if (!liveState) return;
  try { liveState.session.free(); } catch { /* ignore */ }
  liveState = null;
}

async function handle(m: ToMeetingWorker): Promise<void> {
  if (m.type === 'close') {
    dropLive();
    engines = {};
    lid = null;
    return;
  }
  if (m.type === 'load') {
    modeLang = m.language;
    const langs: ('ar' | 'en')[] = m.language === 'auto' ? ['ar', 'en'] : [m.language];
    lastLang = langs[0]!;
    const shelf = browserShelf();
    const files = [VAD_FILE, ...langs.map((l) => packFor(l)!.file), ...(m.language === 'auto' ? [LID_FILE] : [])];
    const [fetched, wasm] = await Promise.all([
      fetchAll(files, shelf, (value) => scope.postMessage({ type: 'progress', value })),
      loadWasm(),
    ]);
    const vad = fetched[0]!;
    for (let i = 0; i < langs.length; i++) {
      const code = langs[i]!;
      const model = fetched[1 + i]!;
      engines[code] = await Engine.load({ wasm, model, vad });
    }
    if (m.language === 'auto') {
      const lidModel = fetched[1 + langs.length]!;
      lid = await LanguageEar.load({ wasm, model: lidModel, vad });
    }
    scope.postMessage({ type: 'loaded' });
    return;
  }

  if (m.type === 'liveChunk') {
    const lang = modeLang === 'auto' ? lastLang : modeLang;
    const engine = engines[lang];
    if (!engine) return;
    if (!liveState || liveState.channel !== m.channel || liveState.lang !== lang) {
      dropLive();
      liveState = { channel: m.channel, lang, session: engine.live(lang), heard: new Heard() };
    }
    if (liveState.heard.take(liveState.session.push(m.pcm))) {
      scope.postMessage({ type: 'partial', channel: m.channel, text: liveState.heard.text });
    }
    return;
  }

  if (m.type === 'transcribeTurn') {
    let preview = '';
    if (liveState && liveState.channel === m.channel) {
      try { liveState.heard.take(liveState.session.finish()); preview = liveState.heard.text; } catch { /* ignore */ }
      dropLive();
    }
    let picked: 'ar' | 'en' = modeLang === 'auto' ? lastLang : modeLang;
    if (modeLang === 'auto' && lid) {
      const detected = lid.detect(m.pcm, ['ar', 'en']);
      if (detected === 'ar' || detected === 'en') picked = detected;
      lastLang = picked;
    }
    const engine = engines[picked];
    if (!engine) {
      scope.postMessage({ type: 'segment', id: m.id, channel: m.channel, startMs: m.startMs, endMs: m.endMs, text: preview.trim(), lang: picked });
      return;
    }
    let reread: string | null = null;
    const sec = engine.second(picked);
    try {
      const words: EngineWord[] = [];
      const STEP = 16_000 * 5;
      for (let i = 0; i < m.pcm.length; i += STEP) words.push(...sec.push(m.pcm.subarray(i, i + STEP)));
      words.push(...sec.finish());
      reread = joinWords(words);
    } finally {
      sec.free();
    }
    const text = finalText(preview, reread);
    scope.postMessage({ type: 'partial', channel: m.channel, text: '' });
    scope.postMessage({ type: 'segment', id: m.id, channel: m.channel, startMs: m.startMs, endMs: m.endMs, text, lang: picked });
  }
}

scope.onmessage = (e) => {
  queue = queue.then(() => handle(e.data)).catch((err: unknown) => {
    dropLive();
    scope.postMessage({ type: 'failed', detail: err instanceof Error ? err.message : String(err) });
  });
};
