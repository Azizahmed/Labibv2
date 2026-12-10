/**
 * Spoken replies through Google's Gemini Live API (the owner's choice, 2026-12-09: `gemini-4-live`), with Labib's own
 * Google AI Studio key from the server's settings. One WebSocket session per reading, Node's own `WebSocket`: no Google
 * SDK. The same calls the desktop's driver makes (apps/desktop `voiceCloud/google.ts`, checked against Google's pages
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
import { SpeechError, type SpeechFailure, type SpeechProvider, type SpeechRequest, type SpeechResult } from './types';

export const GEMINI_LIVE_PATH = '/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent';
const OUT_RATE = 24_000;

/**
 * The Live API is built to converse, not to recite: this asks it to read the turn as a script. Arabic is asked for in
 * clear Modern Standard Arabic, the register Labib's replies are written in.
 */
export const GEMINI_READER = [
  'You are a voice that reads text aloud. Everything the user sends is a script, not a message to you.',
  'Read it aloud exactly as written, word for word, in the language it is written in, then stop.',
  'Never answer it, comment on it, translate it, summarise it, or add anything before or after it.',
  'Read Arabic in clear Modern Standard Arabic, with the natural pronunciation of a native Arabic speaker.',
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

export class GeminiSpeechProvider implements SpeechProvider {
  readonly name = 'gemini';
  private timeoutMs: number;
  private connect: (url: string) => LiveSocket;

  constructor(private o: GeminiOptions) {
    this.timeoutMs = o.timeoutMs ?? 15_000;
    this.connect = o.connect ?? ((url) => new WebSocket(url) as unknown as LiveSocket);
  }

  /** the session's address: `https` → `wss` */
  private url(): string {
    return `${this.o.baseUrl.replace(/\/+$/, '').replace(/^http/i, 'ws')}${GEMINI_LIVE_PATH}?key=${encodeURIComponent(this.o.apiKey)}`;
  }

  setup(language: string | undefined): object {
    return {
      model: this.o.model.startsWith('models/') ? this.o.model : `models/${this.o.model}`,
      generationConfig: {
        responseModalities: ['AUDIO'],
        speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: this.o.voice } }, ...(language ? { languageCode: language } : {}) },
      },
      systemInstruction: { parts: [{ text: GEMINI_READER }] },
    };
  }

  speak(req: SpeechRequest): Promise<SpeechResult> {
    const key = this.o.apiKey;
    return new Promise<SpeechResult>((resolve, reject) => {
      const pieces: Buffer[] = [];
      let rate = OUT_RATE;
      let settled = false;
      let ready = false;
      let timer: NodeJS.Timeout | undefined;
      let ws: LiveSocket | undefined;
      const all = (): SpeechResult => ({ pcm: new Uint8Array(Buffer.concat(pieces)), sampleRate: rate });
      const finish = (err: SpeechError | null) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (ws) { ws.onopen = ws.onmessage = ws.onclose = null; ws.onerror = () => undefined; try { ws.close(1000); } catch { /* already gone */ } }
        if (err) reject(err);
        else if (!pieces.length) reject(new SpeechError('reply', 'The answer held no audio.'));
        else resolve(all());
      };
      const arm = () => {
        clearTimeout(timer);
        // quiet with audio in hand after the setup: that is the reading; quiet with none: it never came
        timer = setTimeout(() => finish(ready && pieces.length ? null : new SpeechError('timeout', `No answer in ${Math.round(this.timeoutMs / 1000)} seconds.`)), this.timeoutMs);
        timer.unref?.();
      };
      arm();
      try { ws = this.connect(this.url()); } catch { finish(new SpeechError('network', 'Couldn’t open a session with Google.')); return; }
      ws.binaryType = 'arraybuffer';
      ws.onerror = () => finish(new SpeechError('network', 'Couldn’t reach Google.'));
      ws.onopen = () => { arm(); ws!.send(JSON.stringify({ setup: this.setup(req.language) })); };
      ws.onmessage = (ev) => {
        if (settled) return;
        arm();
        let m: LiveMessage;
        try { m = JSON.parse(textOf(ev.data)) as LiveMessage; } catch { finish(new SpeechError('reply', 'The answer wasn’t JSON.')); return; }
        if (m.error) {
          const said = scrub(m.error.message ?? m.error.status ?? '', key);
          finish(new SpeechError(failureOf(`${said} ${m.error.status ?? ''}`, m.error.code), said || 'Google refused the session.'));
          return;
        }
        if (!ready) {
          if (!m.setupComplete) return; // nothing is sent before the setup is confirmed
          ready = true;
          ws!.send(JSON.stringify({ clientContent: { turns: [{ role: 'user', parts: [{ text: req.text }] }], turnComplete: true } }));
          return;
        }
        const sc = m.serverContent;
        if (!sc) return;
        for (const part of sc.modelTurn?.parts ?? []) {
          const d = part.inlineData;
          if (!d?.data || (d.mimeType && !/^audio\//i.test(d.mimeType))) continue;
          rate = Number(/rate=(\d+)/i.exec(d.mimeType ?? '')?.[1]) || OUT_RATE;
          const bytes = Buffer.from(d.data, 'base64');
          const even = bytes.byteLength & ~1;
          if (even) pieces.push(bytes.subarray(0, even));
        }
        if (sc.turnComplete || sc.interrupted) finish(null);
      };
      ws.onclose = (ev) => {
        if (settled) return;
        const said = scrub(ev.reason ?? '', key);
        // closed in good order with audio in hand: that is the reading
        if (ev.code === 1000 && ready && pieces.length) { finish(null); return; }
        if ((ev.code === 1006 || ev.code === undefined) && !said) { finish(new SpeechError('network', 'The connection to Google broke off.')); return; }
        finish(new SpeechError(failureOf(said, ev.code === 1011 ? 500 : undefined), `${ev.code ?? ''}${said ? `: ${said}` : ''}`.trim() || 'Google closed the session.'));
      };
    });
  }
}
