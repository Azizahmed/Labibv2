/**
 * Spoken replies through Google's Gemini Live API (the owner's choice, 2026-12-09: `gemini-4-live`), with Labib's own
 * Google AI Studio key from the server's settings. One WebSocket session per reading, Node's own `WebSocket`: no Google
 * SDK. A reading's session is opened ahead of time while a call is on (`warm`, and after every reading for
 * `KEEP_WARM_MS`): the next sentence finds one already set up and only sends its words, and its audio is handed on
 * piece by piece as Google makes it (`SpeechOptions.onAudio`). A session still reads one turn and is closed, so no
 * reading carries another's words or is billed for them. The same calls the desktop's driver makes (apps/desktop `voiceCloud/google.ts`, checked against Google's pages
 * on 2026-12-02):
 * - the endpoint: `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=<key>`;
 *   the first message is `{ setup }` (`model: 'models/<id>'`), answered by `{ setupComplete: {} }` before anything else
 *   https://aistudio.google.com/docs/live-api/get-started-websocket
 * - `responseModalities: ['AUDIO']`, `speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName` and
 *   `speechConfig.languageCode`; the words go as one `clientContent` turn, the audio comes back in
 *   `serverContent.modelTurn.parts[].inlineData` (16-bit PCM, 24 kHz unless its type says another rate) until `turnComplete`
 *   https://aistudio.google.com/docs/live-api/capabilities
 *
 * NOT CHECKED LIVE: no key was available when this was written; the tests run it against a socket that answers as the
 * pages above say Google does.
 *
 * The key travels in the address, as Google documents for the WebSocket. The address is never logged or put in an
 * error, and every word from Google has the key taken out (`scrub`).
 */
import { SpeechError, type SpeechFailure, type SpeechOptions, type SpeechProvider, type SpeechRequest, type SpeechResult } from './types';

export const GEMINI_LIVE_PATH = '/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent';
const OUT_RATE = 24_000;
/** after a reading or a `warm`, a session is kept ready this long for the next one */
export const KEEP_WARM_MS = 45_000;
/** a ready session nobody took is closed after this long (and opened again while still wanted) */
export const SPARE_MAX_MS = 60_000;

/**
 * The Live API is built to converse, not to recite: this asks it to read the turn as a script, faithfully word for word,
 * with a warm, brisk Saudi white Arabic pronunciation and tone for Arabic and natural warm English for English.
 */
export const GEMINI_READER = [
  'You are a voice that reads text aloud. Everything the user sends is a script, not a message to you.',
  'Read it aloud exactly as written, word for word, in the language it is written in, then stop.',
  'Never answer it, comment on it, translate it, summarise it, or add anything before or after it.',
  'Deliver at a brisk, lively, natural conversational pace with a warm, friendly tone.',
  'Read Arabic with a warm, natural Saudi white Arabic («اللهجة السعودية البيضاء») pronunciation and intonation — never stiff news-anchor delivery — while reading the exact words faithfully.',
  'Read English in a natural, warm, brisk conversational tone.',
].join(' ');

/** the part of a WebSocket this uses (Node's own, or a test's) */
export interface LiveSocket {
  binaryType: string;
  onopen: ((ev: unknown) => void) | null;
  onmessage: ((ev: { data: unknown }) => void) | null;
  onerror: ((ev: unknown) => void) | null;
  onclose: ((ev: { code?: number; reason?: string }) => void) | null;
  send(data: string): void;
  close(code?: number): void;
}

export interface GeminiOptions {
  apiKey: string;
  model: string;
  voice: string;
  baseUrl: string;
  /** how long Google may stay silent before the reading counts as failed */
  timeoutMs?: number;
  /** opens the session (tests pass a socket of their own) */
  connect?: (url: string) => LiveSocket;
}

/** LABIB: a session waiting ahead is for one language and one voice (feedback 2026-12-20 #8: a male agent reads as Varo) */
const want = (language: string | undefined, voice: string | undefined): string => `${language ?? ''}|${voice ?? ''}`;

/** Google's words, short and without the key */
export function scrub(text: string, key: string): string {
  let t = text.replace(/\s+/g, ' ').trim();
  if (key) t = t.split(key).join('•••');
  t = t.replace(/\bAIza[A-Za-z0-9_-]{8,}/g, '•••').replace(/([?&]key=)[^&\s"']+/gi, '$1•••');
  return t.length > 160 ? `${t.slice(0, 157)}…` : t;
}

/** a refusal sorted by its words: Google says what went wrong in plain English, with a status in capitals */
export function failureOf(said: string, status?: number): SpeechFailure {
  if (/location is not supported|not (?:available|supported) in your (?:country|region)|unsupported (?:country|region|location)/i.test(said)) return 'region';
  if (/api[ _-]?key|UNAUTHENTICATED|PERMISSION_DENIED|permission denied|credential|leaked/i.test(said)) return 'auth';
  if (/quota|RESOURCE_EXHAUSTED|rate limit|too many requests|billing/i.test(said)) return 'quota';
  if (status === 401 || status === 403) return 'auth';
  if (status === 402 || status === 429) return 'quota';
  if ((status !== undefined && status >= 500) || /INTERNAL|UNAVAILABLE|overloaded|try again later/i.test(said)) return 'server';
  return 'rejected';
}

interface LiveMessage {
  setupComplete?: object;
  serverContent?: { modelTurn?: { parts?: { inlineData?: { mimeType?: string; data?: string } }[] }; turnComplete?: boolean; interrupted?: boolean };
  error?: { code?: number; message?: string; status?: string };
}

const textOf = (data: unknown): string => (typeof data === 'string' ? data : data instanceof ArrayBuffer ? Buffer.from(data).toString('utf8') : ArrayBuffer.isView(data) ? Buffer.from(data.buffer, data.byteOffset, data.byteLength).toString('utf8') : String(data));

/** One Live session: opened and set up, then given one turn to read. */
interface Session {
  ws: LiveSocket | undefined;
  language: string | undefined;
  openedAt: number;
  /** the setup was confirmed */
  ready: boolean;
  /** why it is gone */
  dead: SpeechError | null;
  /** resolves once set up; rejects when it died first */
  whenReady: Promise<void>;
  /** the reading that took it: Google's messages after the setup, and its end */
  onMessage: ((m: LiveMessage) => void) | null;
  onDead: ((e: SpeechError) => void) | null;
  timer: NodeJS.Timeout | undefined;
}

export class GeminiSpeechProvider implements SpeechProvider {
  readonly name = 'gemini';
  private timeoutMs: number;
  private connect: (url: string) => LiveSocket;
  /** sessions opened ahead, by language and voice (`want`) */
  private spares = new Map<string, Session>();
  private warmUntil = 0;

  constructor(private o: GeminiOptions) {
    this.timeoutMs = o.timeoutMs ?? 15_000;
    this.connect = o.connect ?? ((url) => new WebSocket(url) as unknown as LiveSocket);
  }

  /** the session's address: `https` → `wss` */
  private url(): string {
    return `${this.o.baseUrl.replace(/\/+$/, '').replace(/^http/i, 'ws')}${GEMINI_LIVE_PATH}?key=${encodeURIComponent(this.o.apiKey)}`;
  }

  setup(language: string | undefined, voice?: string): object {
    return {
      model: this.o.model.startsWith('models/') ? this.o.model : `models/${this.o.model}`,
      generationConfig: {
        responseModalities: ['AUDIO'],
        speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice ?? this.o.voice } }, ...(language ? { languageCode: language } : {}) },
      },
      systemInstruction: { parts: [{ text: GEMINI_READER }] },
    };
  }

  /** A session opened and asked to set up; it reports through `whenReady`, then `onMessage` / `onDead`. */
  private open(language: string | undefined, voice?: string): Session {
    const key = this.o.apiKey;
    let ok!: () => void;
    let no!: (e: SpeechError) => void;
    const s: Session = { ws: undefined, language, openedAt: Date.now(), ready: false, dead: null, whenReady: new Promise<void>((res, rej) => { ok = res; no = rej; }), onMessage: null, onDead: null, timer: undefined };
    // a spare that dies before anyone takes it must not be an unhandled rejection
    s.whenReady.catch(() => undefined);
    const die = (e: SpeechError) => {
      if (s.dead) return;
      s.dead = e;
      clearTimeout(s.timer);
      const ws = s.ws;
      if (ws) { ws.onopen = ws.onmessage = ws.onclose = null; ws.onerror = () => undefined; try { ws.close(1000); } catch { /* already gone */ } }
      if (this.spares.get(want(language, voice)) === s) this.spares.delete(want(language, voice));
      if (!s.ready) no(e);
      s.onDead?.(e);
    };
    this.close.set(s, die);
    s.timer = setTimeout(() => die(new SpeechError('timeout', `No answer in ${Math.round(this.timeoutMs / 1000)} seconds.`)), this.timeoutMs);
    s.timer.unref?.();
    let ws: LiveSocket;
    try { ws = this.connect(this.url()); } catch { die(new SpeechError('network', 'Couldn’t open a session with Google.')); return s; }
    s.ws = ws;
    ws.binaryType = 'arraybuffer';
    ws.onerror = () => die(new SpeechError('network', 'Couldn’t reach Google.'));
    ws.onopen = () => { ws.send(JSON.stringify({ setup: this.setup(language, voice) })); };
    ws.onmessage = (ev) => {
      if (s.dead) return;
      let m: LiveMessage;
      try { m = JSON.parse(textOf(ev.data)) as LiveMessage; } catch { die(new SpeechError('reply', 'The answer wasn’t JSON.')); return; }
      if (m.error) {
        const said = scrub(m.error.message ?? m.error.status ?? '', key);
        die(new SpeechError(failureOf(`${said} ${m.error.status ?? ''}`, m.error.code), said || 'Google refused the session.'));
        return;
      }
      if (!s.ready) {
        if (!m.setupComplete) return; // nothing is sent before the setup is confirmed
        s.ready = true;
        clearTimeout(s.timer);
        ok();
        return;
      }
      s.onMessage?.(m);
    };
    ws.onclose = (ev) => {
      if (s.dead) return;
      const said = scrub(ev.reason ?? '', key);
      if (ev.code === 1000) { die(new SpeechError('reply', 'Google closed the session.')); return; }
      if ((ev.code === 1006 || ev.code === undefined) && !said) { die(new SpeechError('network', 'The connection to Google broke off.')); return; }
      die(new SpeechError(failureOf(said, ev.code === 1011 ? 500 : undefined), `${ev.code ?? ''}${said ? `: ${said}` : ''}`.trim() || 'Google closed the session.'));
    };
    return s;
  }

  /** how each session is ended from here (its own `die`) */
  private close = new WeakMap<Session, (e: SpeechError) => void>();

  /** A reading in `language` is likely soon: a session is set up ahead, and kept so for `KEEP_WARM_MS`. */
  warm(language?: string, voice?: string): void {
    this.warmUntil = Date.now() + KEEP_WARM_MS;
    this.spare(language, voice);
  }

  /** Makes sure a session waits for `language` while one is still wanted. */
  private spare(language: string | undefined, voice?: string): void {
    const k = want(language, voice);
    if (Date.now() >= this.warmUntil || this.spares.has(k)) return;
    const s = this.open(language, voice);
    if (s.dead) return;
    this.spares.set(k, s);
    // nobody took it: closed, and opened again while a call may still be on
    const old = setTimeout(() => {
      if (this.spares.get(k) !== s) return;
      this.close.get(s)?.(new SpeechError('timeout', 'Not used.'));
      this.spare(language, voice);
    }, SPARE_MAX_MS);
    old.unref?.();
    // Google closed it meanwhile: another, while still wanted (not at once in a loop: a refusal would repeat)
    s.onDead = (e) => { if (e.kind === 'network' || e.kind === 'reply') { const again = setTimeout(() => this.spare(language, voice), 1000); again.unref?.(); } };
  }

  /** The session waiting for `language`, if any (set up, or on its way). */
  private take(language: string | undefined, voice?: string): Session | null {
    const k = want(language, voice);
    const s = this.spares.get(k);
    if (!s) return null;
    this.spares.delete(k);
    s.onDead = null;
    return s.dead ? null : s;
  }

  async speak(req: SpeechRequest, opts: SpeechOptions = {}): Promise<SpeechResult> {
    const t0 = Date.now();
    const spare = this.take(req.language, req.voice);
    const first = this.read(spare ?? this.open(req.language, req.voice), !!spare, req, opts, t0);
    // the next sentence of the same reply comes soon: its session is opened while this one is read
    this.warmUntil = Math.max(this.warmUntil, t0 + KEEP_WARM_MS);
    this.spare(req.language, req.voice);
    if (!spare) return first;
    try {
      return await first;
    } catch (e) {
      // a session that waited may have gone stale: once more on a fresh one, unless Google refused for a reason that stands
      if (!(e instanceof SpeechError) || e.kind === 'auth' || e.kind === 'quota' || e.kind === 'region' || opts.signal?.aborted) throw e;
      return this.read(this.open(req.language, req.voice), false, req, opts, t0);
    }
  }

  /** One turn read on `s`: resolves with all its audio; rejects only when none was made. */
  private read(s: Session, warm: boolean, req: SpeechRequest, opts: SpeechOptions, t0: number): Promise<SpeechResult> {
    return new Promise<SpeechResult>((resolve, reject) => {
      const pieces: Buffer[] = [];
      let rate = OUT_RATE;
      let settled = false;
      let readyMs = 0;
      let firstMs: number | null = null;
      let timer: NodeJS.Timeout | undefined;
      const finish = (err: SpeechError | null, cut = false) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        opts.signal?.removeEventListener('abort', stop);
        s.onMessage = null;
        s.onDead = null;
        this.close.get(s)?.(new SpeechError('reply', 'Done.'));
        const timing = { warm, readyMs, firstMs, totalMs: Date.now() - t0 };
        // audio already made was heard (and is counted): the reading is short, not failed
        if (pieces.length) resolve({ pcm: new Uint8Array(Buffer.concat(pieces)), sampleRate: rate, ...(err || cut ? { cut: true } : {}), timing });
        else reject(err ?? new SpeechError('reply', 'The answer held no audio.'));
      };
      const stop = () => finish(pieces.length ? null : new SpeechError('rejected', 'Stopped.'), true);
      const arm = () => {
        clearTimeout(timer);
        timer = setTimeout(() => finish(new SpeechError('timeout', `No answer in ${Math.round(this.timeoutMs / 1000)} seconds.`)), this.timeoutMs);
        timer.unref?.();
      };
      if (opts.signal?.aborted) { stop(); return; }
      opts.signal?.addEventListener('abort', stop, { once: true });
      if (s.dead) { finish(s.dead); return; }
      s.onDead = (e) => finish(e);
      s.onMessage = (m) => {
        if (settled) return;
        arm();
        const sc = m.serverContent;
        if (!sc) return;
        for (const part of sc.modelTurn?.parts ?? []) {
          const d = part.inlineData;
          if (!d?.data || (d.mimeType && !/^audio\//i.test(d.mimeType))) continue;
          rate = Number(/rate=(\d+)/i.exec(d.mimeType ?? '')?.[1]) || OUT_RATE;
          const bytes = Buffer.from(d.data, 'base64');
          const even = bytes.byteLength & ~1;
          if (!even) continue;
          const piece = bytes.subarray(0, even);
          pieces.push(piece);
          firstMs ??= Date.now() - t0;
          try { opts.onAudio?.(piece, rate); } catch { /* the listener's own trouble */ }
        }
        if (sc.turnComplete || sc.interrupted) finish(null);
      };
      arm();
      s.whenReady.then(() => {
        if (settled) return;
        readyMs = Date.now() - t0;
        arm();
        try { s.ws!.send(JSON.stringify({ clientContent: { turns: [{ role: 'user', parts: [{ text: req.text }] }], turnComplete: true } })); } catch { finish(new SpeechError('network', 'The connection to Google broke off.')); }
      }, (e: SpeechError) => finish(e));
    });
  }
}
