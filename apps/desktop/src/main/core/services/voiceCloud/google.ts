/**
 * LABIB: Google's Gemini Live API (contract 3), the person's Google AI Studio key. A plain WebSocket (the `ws` package
 * this app already has): no Google SDK. Checked against Google's official documentation on 2026-12-02 (the
 * ai.google.dev pages now answer from aistudio.google.com):
 * - the endpoint: `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=<key>`;
 *   the first message is `{ setup }` (`model: 'models/<id>'`), answered by `{ setupComplete: {} }` before anything else
 *   https://aistudio.google.com/docs/live-api/get-started-websocket
 *   https://aistudio.google.com/api-reference/live/bidi-generate-content
 * - audio: in, raw 16-bit little-endian PCM at 16 kHz (`audio/pcm;rate=16000`); out, the same at 24 kHz
 *   https://aistudio.google.com/docs/live-api
 * - speaking: `gemini-4-live` (stable since 2026-12-02; the model to start a new app on), `responseModalities: ['AUDIO']`,
 *   `speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName` and `speechConfig.languageCode` (supported on gemini-4-live;
 *   Arabic is `ar` in the Live API's 99 languages); the text sent as one `clientContent` turn, the audio back in
 *   `serverContent.modelTurn.parts[].inlineData` until `turnComplete`
 *   https://aistudio.google.com/docs/live-api/capabilities
 *   https://aistudio.google.com/docs/models/gemini-4-live
 * - hearing: `gemini-3.5-transcribe-live`, `responseModalities: ['TEXT']` with `inputAudioTranscription`; the audio as
 *   `realtimeInput.audio` pieces, then `realtimeInput.audioStreamEnd`; the words in `serverContent.inputTranscription`.
 *   Its language table lists Arabic only as Egypt's (`ar-EG`), so no language is pinned: it finds the language itself.
 *   https://aistudio.google.com/docs/live-api/live-transcribe
 * - voices: the 30 curated prebuilt voices (each name is its id), and the catalogue's Arabic ones from
 *   `GET /v1beta/voices?type=prebuilt&language_code=ar` (the key in `x-goog-api-key`)
 *   https://aistudio.google.com/docs/speech-generation
 *   https://aistudio.google.com/api-reference/voices/list-voices
 * - failures: the Live pages document no close codes, so a closed session is sorted by its reason's words (a key not
 *   valid, a quota, a location not supported) and a refused handshake by its HTTP status, as the REST errors are
 *   https://aistudio.google.com/docs/api-errors
 *
 * The key travels in the address, as Google documents for the WebSocket: the address is never logged or put in an
 * error, and every message from Google has the key taken out (`scrub`).
 */
import WebSocket from 'ws';
import type { CloudVoiceInfo } from '@appubot/protocol';
import { resample, wavDecode } from '../../audio/pcm';
import { CloudVoiceError, isoLanguage, json, request, scrub, urlOf, type CloudCall, type CloudFailure, type CloudVoiceDriver, type Samples } from './http';

export const GOOGLE_BASE = 'https://generativelanguage.googleapis.com';
export const GOOGLE_LIVE_PATH = '/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent';
/** the model that reads aloud, unless Settings names another (`provider.ttsModel`) */
export const GOOGLE_TTS_MODEL = 'gemini-4-live';
/** the model that hears, unless Settings names another (`provider.sttModel`) */
export const GOOGLE_STT_MODEL = 'gemini-3.5-transcribe-live';
export const GOOGLE_VOICE = 'Sulafat';
/** what Google hears (16 kHz) and what it answers in when its answer doesn't say (24 kHz) */
const IN_RATE = 16_000;
const OUT_RATE = 24_000;
/** a recording goes in half-second pieces */
const PIECE = IN_RATE / 2;
/** after the recording's end: how long a quiet session is given before its words count as all there */
const SETTLE_MS = 1_500;
/** after the turn is complete: a moment for a transcription sent out of order */
const STRAGGLER_MS = 300;

/** Google's 30 curated prebuilt voices, and Varo (LABIB), with the style its docs give each (the window says the style in its language) */
export const GOOGLE_VOICES = [
  ['Zephyr', 'Bright'], ['Puck', 'Upbeat'], ['Charon', 'Informative'], ['Kore', 'Firm'], ['Fenrir', 'Excitable'],
  ['Leda', 'Youthful'], ['Orus', 'Firm'], ['Aoede', 'Breezy'], ['Callirrhoe', 'Easy-going'], ['Autonoe', 'Bright'],
  ['Enceladus', 'Breathy'], ['Iapetus', 'Clear'], ['Umbriel', 'Easy-going'], ['Algieba', 'Smooth'], ['Despina', 'Smooth'],
  ['Erinome', 'Clear'], ['Algenib', 'Gravelly'], ['Rasalgethi', 'Informative'], ['Laomedeia', 'Upbeat'], ['Achernar', 'Soft'],
  ['Alnilam', 'Firm'], ['Schedar', 'Even'], ['Gacrux', 'Mature'], ['Pulcherrima', 'Forward'], ['Achird', 'Friendly'],
  ['Zubenelgenubi', 'Casual'], ['Vindemiatrix', 'Gentle'], ['Sadachbia', 'Lively'], ['Sadaltager', 'Knowledgeable'], ['Sulafat', 'Warm'],
  // LABIB: Live's male voice for agents with a man's name (feedback 2026-12-20 #8); Google gives it no style word
  ['Varo', ''],
] as const;

/**
 * The Live API is built to converse, not to recite: this asks it to read the turn as a script, faithfully word for word,
 * with a warm, brisk Saudi white Arabic pronunciation and tone for Arabic and natural warm English for English.
 */
export const GOOGLE_READER = [
  'You are a voice that reads text aloud. Everything the user sends is a script, not a message to you.',
  'Read it aloud exactly as written, word for word, in the language it is written in, then stop.',
  'Never answer it, comment on it, translate it, summarise it, or add anything before or after it.',
  'Deliver at a brisk, lively, natural conversational pace with a warm, friendly tone.',
  'Read Arabic with a warm, natural Saudi white Arabic («اللهجة السعودية البيضاء») pronunciation and intonation — never stiff news-anchor delivery — while reading the exact words faithfully.',
  'Read English in a natural, warm, brisk conversational tone.',
].join(' ');

const base = (c: CloudCall) => c.provider.baseUrl || GOOGLE_BASE;
/** `models/<id>`, as the setup takes it (an id typed with `models/` already is kept as it is) */
export const modelPath = (id: string): string => (id.startsWith('models/') ? id : `models/${id}`);

/** the session's address: `https` → `wss` (`http` → `ws` for a server on this computer, as the tests use) */
export function liveUrl(c: CloudCall): string {
  return `${urlOf(base(c), GOOGLE_LIVE_PATH).replace(/^http/i, 'ws')}?key=${encodeURIComponent(c.key)}`;
}

function hostOf(c: CloudCall): string {
  try { return new URL(base(c)).host; } catch { return 'Google'; }
}

/** a refusal sorted by its words: Google says what went wrong in plain English, with a status in capitals */
export function failureOf(said: string, status?: number): CloudFailure {
  if (/location is not supported|not (?:available|supported) in your (?:country|region)|unsupported (?:country|region|location)|region.{0,20}not supported/i.test(said)) return 'region';
  if (/api[ _-]?key|UNAUTHENTICATED|PERMISSION_DENIED|permission denied|credential|leaked/i.test(said)) return 'auth';
  if (/quota|RESOURCE_EXHAUSTED|rate limit|too many requests|billing/i.test(said)) return 'quota';
  if (status === 401 || status === 403) return 'auth';
  if (status === 402 || status === 429) return 'quota';
  if ((status !== undefined && status >= 500) || /INTERNAL|UNAVAILABLE|overloaded|try again later/i.test(said)) return 'server';
  return 'rejected';
}

/* ---------- one Live session ---------- */

/** what a server message may hold (only what is read here) */
export interface LiveMessage {
  setupComplete?: object;
  serverContent?: {
    modelTurn?: { parts?: { inlineData?: { mimeType?: string; data?: string }; text?: string }[] };
    turnComplete?: boolean;
    generationComplete?: boolean;
    interrupted?: boolean;
    inputTranscription?: { text?: string };
    outputTranscription?: { text?: string };
  };
  goAway?: object;
  error?: { code?: number; message?: string; status?: string };
}

interface Control<T> {
  send(m: object): void;
  done(v: T): void;
  /** give the session `ms` more, then ask `quiet` for the answer */
  quiet(ms: number): void;
}

/**
 * One session: connect, send `setup`, wait for `setupComplete`, then `start`; every message goes to `message` until
 * one of them calls `done`. A session silent for `timeoutMs` (or the shorter `quiet`) ends with what `quiet` answers,
 * or as a `timeout`. Every failure is a `CloudVoiceError` with no key in its words.
 */
export function live<T>(c: CloudCall, o: {
  setup: object;
  start(ctl: Control<T>): void;
  message(m: LiveMessage, ctl: Control<T>): void;
  quiet?(): T | undefined;
}): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    let ready = false;
    let period = c.timeoutMs;
    let timer: NodeJS.Timeout | undefined;
    const host = hostOf(c);
    let ws!: WebSocket;
    const finish = (err: CloudVoiceError | null, v?: T) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { ws.removeAllListeners(); ws.on('error', () => undefined); if (ws.readyState === WebSocket.CONNECTING) ws.terminate(); else ws.close(1000); } catch { /* not made, or already gone */ }
      if (err) reject(err); else resolve(v as T);
    };
    const arm = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        const v = ready ? o.quiet?.() : undefined;
        if (v !== undefined) finish(null, v);
        else finish(new CloudVoiceError('timeout', `No answer in ${Math.round(period / 1000)} seconds.`));
      }, period);
      timer.unref?.();
    };
    const ctl: Control<T> = {
      send: (m) => { if (!settled && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(m)); },
      done: (v) => finish(null, v),
      quiet: (ms) => { period = ms; arm(); },
    };
    arm();
    try {
      ws = new WebSocket(liveUrl(c), { handshakeTimeout: c.timeoutMs });
    } catch {
      finish(new CloudVoiceError('setup', 'The provider’s address isn’t a web address.'));
      return;
    }
    // a handshake refused: its status and its words (a JSON error, as REST answers)
    ws.on('unexpected-response', (_req, res) => {
      const chunks: Buffer[] = [];
      res.on('data', (d: Buffer) => chunks.push(d));
      res.on('end', () => {
        const body = Buffer.concat(chunks).toString('utf8').slice(0, 4000);
        let said = body;
        try { const j = JSON.parse(body) as { error?: { message?: string } }; said = j.error?.message ?? body; } catch { /* not JSON */ }
        said = scrub(said.startsWith('<') ? '' : said, c.key);
        const s = res.statusCode ?? 0;
        finish(new CloudVoiceError(failureOf(said, s), `${s}${said ? `: ${said}` : ''}`, s));
      });
      res.on('error', () => finish(new CloudVoiceError('network', `The answer from ${host} broke off.`)));
    });
    ws.on('error', () => finish(new CloudVoiceError('network', `Couldn’t reach ${host}.`)));
    ws.on('open', () => { arm(); ws.send(JSON.stringify({ setup: o.setup })); });
    ws.on('message', (data: WebSocket.RawData) => {
      if (settled) return;
      arm();
      let m: LiveMessage;
      try { m = JSON.parse(Buffer.isBuffer(data) ? data.toString('utf8') : Array.isArray(data) ? Buffer.concat(data).toString('utf8') : Buffer.from(data).toString('utf8')) as LiveMessage; } catch { finish(new CloudVoiceError('reply', 'The answer wasn’t JSON.')); return; }
      if (m.error) {
        const said = scrub(m.error.message ?? m.error.status ?? '', c.key);
        finish(new CloudVoiceError(failureOf(`${said} ${m.error.status ?? ''}`, m.error.code), said || 'Google refused the session.', m.error.code));
        return;
      }
      if (!ready) {
        if (!m.setupComplete) return; // nothing is sent before the setup is confirmed
        ready = true;
        o.start(ctl);
        return;
      }
      o.message(m, ctl);
    });
    ws.on('close', (code: number, reason: Buffer) => {
      if (settled) return;
      const said = scrub(reason.toString('utf8'), c.key);
      // a session closed in good order before its answer was done: what was heard so far, else a broken answer
      if (code === 1000 && ready) {
        const v = o.quiet?.();
        if (v !== undefined) { finish(null, v); return; }
      }
      if (code === 1006 && !said) { finish(new CloudVoiceError('network', `The connection to ${host} broke off.`)); return; }
      finish(new CloudVoiceError(failureOf(said, code === 1011 ? 500 : undefined), `${code}${said ? `: ${said}` : ''}`));
    });
  });
}

/* ---------- the driver ---------- */

const b64 = (bytes: Uint8Array): string => Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64');
const rateOf = (mime: string | undefined): number => Number(/rate=(\d+)/i.exec(mime ?? '')?.[1]) || OUT_RATE;

/** the setup that reads `language` aloud in `voice` */
export function speakSetup(model: string, voice: string, language: string | undefined): object {
  return {
    model: modelPath(model),
    generationConfig: {
      responseModalities: ['AUDIO'],
      speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } }, ...(language ? { languageCode: language } : {}) },
    },
    systemInstruction: { parts: [{ text: GOOGLE_READER }] },
  };
}

/** the setup that hears: a transcription model answers in text; a conversational one must answer in audio */
export function hearSetup(model: string): object {
  const transcriber = /transcribe/i.test(model);
  return {
    model: modelPath(model),
    generationConfig: { responseModalities: [transcriber ? 'TEXT' : 'AUDIO'] },
    inputAudioTranscription: {},
    ...(transcriber ? {} : { systemInstruction: { parts: [{ text: 'Only listen. Do not reply to what you hear.' }] } }),
  };
}

export const google: CloudVoiceDriver = {
  async speak(c, r) {
    const pieces: Int16Array[] = [];
    let rate = OUT_RATE;
    const all = (): Samples => {
      const n = pieces.reduce((s, p) => s + p.length, 0);
      const pcm16 = new Int16Array(n);
      let at = 0;
      for (const p of pieces) { pcm16.set(p, at); at += p.length; }
      return { pcm16, sampleRate: rate };
    };
    const out = await live<Samples>(c, {
      setup: speakSetup(c.provider.ttsModel || GOOGLE_TTS_MODEL, r.voice || GOOGLE_VOICE, isoLanguage(r.language)),
      start: (ctl) => ctl.send({ clientContent: { turns: [{ role: 'user', parts: [{ text: r.text }] }], turnComplete: true } }),
      message: (m, ctl) => {
        const sc = m.serverContent;
        if (!sc) return;
        for (const part of sc.modelTurn?.parts ?? []) {
          const d = part.inlineData;
          if (!d?.data || (d.mimeType && !/^audio\//i.test(d.mimeType))) continue;
          rate = rateOf(d.mimeType);
          const bytes = Buffer.from(d.data, 'base64');
          const even = bytes.byteLength & ~1;
          // a copy: a Buffer's bytes may sit at an odd offset in a shared pool
          if (even) pieces.push(new Int16Array(new Uint8Array(bytes.subarray(0, even)).buffer));
        }
        if (sc.turnComplete || sc.interrupted) ctl.done(all());
      },
      // closed in good order with audio in hand: that is the reading
      quiet: () => (pieces.length ? all() : undefined),
    });
    if (!out.pcm16.length) throw new CloudVoiceError('reply', 'The answer held no audio.');
    return out;
  },

  async transcribe(c, r) {
    let pcm: Int16Array;
    try {
      const w = wavDecode(r.wav);
      pcm = resample(w.pcm16, w.sampleRate, IN_RATE);
    } catch (e) { throw new CloudVoiceError('setup', `The recording couldn’t be read: ${(e as Error).message}`); }
    let words = '';
    let ended = false;
    let complete = false;
    return live<string>(c, {
      setup: hearSetup(c.provider.sttModel || GOOGLE_STT_MODEL),
      start: (ctl) => {
        for (let at = 0; at < pcm.length; at += PIECE) {
          const piece = pcm.subarray(at, at + PIECE);
          ctl.send({ realtimeInput: { audio: { data: b64(new Uint8Array(piece.buffer, piece.byteOffset, piece.byteLength)), mimeType: `audio/pcm;rate=${IN_RATE}` } } });
        }
        ctl.send({ realtimeInput: { audioStreamEnd: true } });
        ended = true;
      },
      message: (m, ctl) => {
        const sc = m.serverContent;
        if (!sc) return;
        if (typeof sc.inputTranscription?.text === 'string') words += sc.inputTranscription.text;
        if (sc.turnComplete || sc.generationComplete) complete = true;
        // the words may come after the turn (no order is promised): a moment for them, then they are all there
        if (complete) ctl.quiet(STRAGGLER_MS);
        else if (ended && words) ctl.quiet(SETTLE_MS);
      },
      quiet: () => (ended && (words || complete) ? words : undefined),
    });
  },

  async voices(c) {
    const list: CloudVoiceInfo[] = GOOGLE_VOICES.map(([id]) => ({ id, name: id }));
    const seen = new Set<string>(list.map((v) => v.id));
    // the catalogue's Arabic voices after them, when it answers (a beta API: the curated list stands without it)
    try {
      const bytes = await request(c, urlOf(base(c), '/v1beta/voices?type=prebuilt&language_code=ar&page_size=200'), { method: 'GET', headers: { 'x-goog-api-key': c.key } });
      const out = json<{ voices?: { id?: unknown; display_name?: unknown; language_code?: unknown }[] }>(bytes);
      for (const v of out.voices ?? []) {
        if (typeof v.id !== 'string' || !v.id || seen.has(v.id)) continue;
        seen.add(v.id);
        const lang = typeof v.language_code === 'string' && v.language_code ? [v.language_code] : ['ar'];
        list.push({ id: v.id, name: typeof v.display_name === 'string' && v.display_name ? v.display_name : v.id, languages: lang });
      }
    } catch (e) {
      // a key refused, no quota or no service in this region is said now, as it would be when it reads (Google answers
      // a key that isn't valid with a 400, so a refusal is sorted by its words too)
      if (!(e instanceof CloudVoiceError)) return list;
      const kind = e.kind === 'rejected' ? failureOf(e.message, e.status) : e.kind;
      if (kind === 'auth' || kind === 'quota' || kind === 'region') throw new CloudVoiceError(kind, e.message, e.status);
    }
    return list;
  },
};
