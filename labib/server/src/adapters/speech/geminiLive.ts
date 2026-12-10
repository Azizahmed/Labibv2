/**
 * A live call through Google's Gemini Live API (item 83, the owner's decision of 2026-12-10: Option A, native speech
 * to speech with `gemini-4-live`). One WebSocket session per call, kept open while the call lasts: the mic's samples go
 * up as they come, the voice's come down, and Google itself decides when the person finished or talked over it.
 *
 * - the endpoint and the first `{ setup }` message are `gemini.ts`'s (the same key, in the address; never logged);
 * - `generationConfig.responseModalities: ['AUDIO']` with the voice and the language; NO `thinkingConfig`: Gemini 4
 *   Live refuses `thinkingLevel: 'MINIMAL'` with a 400, and its default is the fast one;
 * - `inputAudioTranscription: {}` and `outputAudioTranscription: {}`: what both said comes back as text;
 * - tools as `functionDeclarations` with `behavior: 'NON_BLOCKING'`: the voice goes on talking while the app works,
 *   and takes the answer as `toolResponse.functionResponses[]` whose `response.scheduling` says when to speak of it;
 * - up: `realtimeInput.audio` (`audio/pcm;rate=16000`), `realtimeInput.audioStreamEnd`, a written turn as
 *   `clientContent`; down: `serverContent` (`modelTurn` audio, `interrupted`, `turnComplete`, `inputTranscription`,
 *   `outputTranscription`), `toolCall`, `toolCallCancellation`.
 *
 * NOT CHECKED LIVE: no key was available when this was written; the tests run it against a socket that answers as
 * Google's pages say it does.
 */
import { GEMINI_LIVE_PATH, failureOf, scrub, type GeminiOptions, type LiveSocket } from './gemini';
import { SpeechError, type LiveEvents, type LiveProvider, type LiveSession, type LiveSetup } from './types';

const OUT_RATE = 24_000;
const IN_MIME = 'audio/pcm;rate=16000';

interface LiveMessage {
  setupComplete?: object;
  serverContent?: {
    modelTurn?: { parts?: { inlineData?: { mimeType?: string; data?: string } }[] };
    turnComplete?: boolean; interrupted?: boolean;
    inputTranscription?: { text?: string }; outputTranscription?: { text?: string };
  };
  toolCall?: { functionCalls?: { id?: string; name?: string; args?: Record<string, unknown> }[] };
  toolCallCancellation?: { ids?: string[] };
  error?: { code?: number; message?: string; status?: string };
}

const textOf = (data: unknown): string => (typeof data === 'string' ? data : data instanceof ArrayBuffer ? Buffer.from(data).toString('utf8') : ArrayBuffer.isView(data) ? Buffer.from(data.buffer, data.byteOffset, data.byteLength).toString('utf8') : String(data));

export class GeminiLiveProvider implements LiveProvider {
  readonly name = 'gemini';
  private timeoutMs: number;
  private connect: (url: string) => LiveSocket;

  constructor(private o: GeminiOptions) {
    this.timeoutMs = o.timeoutMs ?? 15_000;
    this.connect = o.connect ?? ((url) => new WebSocket(url) as unknown as LiveSocket);
  }

  private url(): string {
    return `${this.o.baseUrl.replace(/\/+$/, '').replace(/^http/i, 'ws')}${GEMINI_LIVE_PATH}?key=${encodeURIComponent(this.o.apiKey)}`;
  }

  /** the session's first message */
  setup(s: LiveSetup): object {
    const tools = (s.tools ?? []).map((t) => ({ name: t.name, description: t.description, ...(t.parameters ? { parameters: t.parameters } : {}), behavior: t.behavior }));
    return {
      model: this.o.model.startsWith('models/') ? this.o.model : `models/${this.o.model}`,
      generationConfig: {
        responseModalities: ['AUDIO'],
        speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: s.voice ?? this.o.voice } }, ...(s.language ? { languageCode: s.language } : {}) },
      },
      ...(s.systemInstruction ? { systemInstruction: { parts: [{ text: s.systemInstruction }] } } : {}),
      ...(tools.length ? { tools: [{ functionDeclarations: tools }] } : {}),
      inputAudioTranscription: {},
      outputAudioTranscription: {},
    };
  }

  open(setup: LiveSetup, events: LiveEvents): Promise<LiveSession> {
    const key = this.o.apiKey;
    return new Promise<LiveSession>((resolve, reject) => {
      let ready = false;
      let over = false;
      let ws: LiveSocket | undefined;
      const end = (err: SpeechError | null) => {
        if (over) return;
        over = true;
        clearTimeout(timer);
        if (ws) { ws.onopen = ws.onmessage = ws.onclose = null; ws.onerror = () => undefined; try { ws.close(1000); } catch { /* already gone */ } }
        if (!ready) reject(err ?? new SpeechError('rejected', 'Closed before it was set up.'));
        else events.onClose(err);
      };
      const timer = setTimeout(() => end(new SpeechError('timeout', `No answer in ${Math.round(this.timeoutMs / 1000)} seconds.`)), this.timeoutMs);
      timer.unref?.();
      const send = (o: object): void => {
        if (over || !ready) return;
        try { ws!.send(JSON.stringify(o)); } catch { end(new SpeechError('network', 'The connection to Google broke off.')); }
      };
      try { ws = this.connect(this.url()); } catch { end(new SpeechError('network', 'Couldn’t open a session with Google.')); return; }
      ws.binaryType = 'arraybuffer';
      ws.onerror = () => end(new SpeechError('network', 'Couldn’t reach Google.'));
      ws.onopen = () => { try { ws!.send(JSON.stringify({ setup: this.setup(setup) })); } catch { end(new SpeechError('network', 'The connection to Google broke off.')); } };
      ws.onclose = (ev) => {
        if (over) return;
        const said = scrub(ev.reason ?? '', key);
        if (ev.code === 1000) { end(new SpeechError('reply', 'Google closed the session.')); return; }
        if ((ev.code === 1006 || ev.code === undefined) && !said) { end(new SpeechError('network', 'The connection to Google broke off.')); return; }
        end(new SpeechError(failureOf(said, ev.code === 1011 ? 500 : undefined), `${ev.code ?? ''}${said ? `: ${said}` : ''}`.trim() || 'Google closed the session.'));
      };
      ws.onmessage = (ev) => {
        if (over) return;
        let m: LiveMessage;
        try { m = JSON.parse(textOf(ev.data)) as LiveMessage; } catch { end(new SpeechError('reply', 'The answer wasn’t JSON.')); return; }
        if (m.error) {
          const said = scrub(m.error.message ?? m.error.status ?? '', key);
          end(new SpeechError(failureOf(`${said} ${m.error.status ?? ''}`, m.error.code), said || 'Google refused the session.'));
          return;
        }
        if (!ready) {
          if (!m.setupComplete) return;
          ready = true;
          clearTimeout(timer);
          resolve({
            audio: (pcm) => send({ realtimeInput: { audio: { data: Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength).toString('base64'), mimeType: IN_MIME } } }),
            audioEnd: () => send({ realtimeInput: { audioStreamEnd: true } }),
            text: (text) => send({ clientContent: { turns: [{ role: 'user', parts: [{ text }] }], turnComplete: true } }),
            toolResponse: (r) => send({ toolResponse: { functionResponses: [{ id: r.id, name: r.name, response: { ...r.response, scheduling: r.scheduling } }] } }),
            close: () => end(null),
          });
          return;
        }
        // a listener's own trouble must not end the session
        const tell = (f: () => void): void => { try { f(); } catch { /* theirs */ } };
        if (m.toolCall?.functionCalls?.length) {
          const calls = m.toolCall.functionCalls.filter((c) => c.id && c.name).map((c) => ({ id: c.id!, name: c.name!, args: c.args ?? {} }));
          if (calls.length) tell(() => events.onToolCall(calls));
        }
        if (m.toolCallCancellation?.ids?.length) tell(() => events.onToolCallCancellation(m.toolCallCancellation!.ids!));
        const sc = m.serverContent;
        if (sc) {
          // the person talked over the voice: said first, so audio in the same message isn't played after it
          if (sc.interrupted) tell(() => events.onInterrupted());
          if (sc.inputTranscription?.text) tell(() => events.onInputTranscript(sc.inputTranscription!.text!));
          for (const part of sc.modelTurn?.parts ?? []) {
            const d = part.inlineData;
            if (!d?.data || (d.mimeType && !/^audio\//i.test(d.mimeType))) continue;
            const rate = Number(/rate=(\d+)/i.exec(d.mimeType ?? '')?.[1]) || OUT_RATE;
            const bytes = Buffer.from(d.data, 'base64');
            const even = bytes.byteLength & ~1;
            if (even) tell(() => events.onAudio(bytes.subarray(0, even), rate));
          }
          if (sc.outputTranscription?.text) tell(() => events.onOutputTranscript(sc.outputTranscription!.text!));
          if (sc.turnComplete) tell(() => events.onTurnComplete());
        }
        // `goAway` (Google's own time limit is near) is left alone: the call runs until Google closes it
      };
    });
  }
}
