/**
 * `GET /v1/voice/live`, upgraded to a WebSocket (item 83, the owner's decision of 2026-12-10): a live call. The app
 * talks with the voice (Gemini 4 Live) through this server, speech to speech; this file is the relay between the two
 * sockets and nothing more. Contract: docs/contracts/backend-api.md §2.5.2; frames: protocol `cloud.ts`.
 *
 * - **Who:** `Authorization: Bearer <token>` (or `?token=` where a WebSocket can't set a header): an account's
 *   session, or a cloud computer's own token speaking for its owner (`VoiceService.payerOfComputer`), as `/voice/speak`.
 *   The token is never logged or put in an error.
 * - **What it may cost:** refused before the voice is opened when the minutes are used up, speech is off or too many
 *   are under way. While the call runs, every piece of voice is counted here (`VoiceService.live`); when nothing is
 *   left the app gets `voice_allowance_ended` and both sockets close.
 * - **What is kept:** nothing. No word of the call is stored or logged: one line with sizes and times at its end.
 *
 * A refusal is one `error` frame and a close with a code of ours (4400 + the HTTP status's last two digits), so an
 * app whose WebSocket can't read an HTTP refusal still learns why.
 */
import type { IncomingMessage, Server } from 'node:http';
import type { Duplex } from 'node:stream';
import { CLOUD_API_PREFIX, CLOUD_VOICE_LIVE_INSTRUCTION_MAX, CLOUD_VOICE_LIVE_PATH, CloudVoiceLiveClientFrameSchema, type CloudVoiceLiveEnd, type CloudVoiceLiveServerFrame } from '@appubot/protocol';
import { WebSocketServer, type RawData, type WebSocket } from 'ws';
import type { LiveEvents } from '../adapters/speech/types';
import { ApiError, E } from '../errors';
import type { Services } from '../services';
import type { VoiceLiveCall, VoicePayer } from '../services/voice';

export const VOICE_LIVE_ROUTE = `${CLOUD_API_PREFIX}${CLOUD_VOICE_LIVE_PATH}`;
/** the app has this long to send its `start` frame */
const START_WITHIN_MS = 10_000;
/** one frame from the app at most (a `start` with its instruction and tools is the largest) */
const MAX_FRAME_BYTES = 256 * 1024;
/** a call ends by itself after this long (the app starts another) */
export const LIVE_MAX_MS = 60 * 60_000;

/** the close code for a refusal: 4401 unauthorized, 4402 the minutes ended, 4429 too many, 4503 no voice, 4400 the rest */
export const liveCloseCode = (status: number): number => (status === 401 ? 4401 : status === 402 ? 4402 : status === 429 ? 4429 : status === 503 ? 4503 : 4400);

/** an address without what must not be logged */
export const scrubToken = (text: string): string => text.replace(/([?&]token=)[^&\s"']+/gi, '$1•••').replace(/\b(Bearer\s+)\S+/gi, '$1•••').replace(/\b(?:bk|lbs|sess)_[A-Za-z0-9._-]{8,}/g, '•••');

/** only what an instruction may hold: no control characters, bounded */
const cleanInstruction = (text: string | undefined): string | undefined => {
  // eslint-disable-next-line no-control-regex
  const t = (text ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim();
  return t ? t.slice(0, CLOUD_VOICE_LIVE_INSTRUCTION_MAX) : undefined;
};

export interface LiveRelayOptions { /** how long the app may take to send `start` (tests) */ startWithinMs?: number; maxMs?: number }

/**
 * Takes the server's WebSocket upgrades for `/v1/voice/live`; every other upgrade is refused. Returns how to end every
 * call under way (the server is stopping).
 */
export function attachVoiceLive(server: Server, s: Services, o: LiveRelayOptions = {}): { close(): Promise<void> } {
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_FRAME_BYTES, perMessageDeflate: false });
  const calls = new Set<() => Promise<void>>();
  server.on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    // node leaves an upgraded socket with nobody to hear its errors: one refused here that breaks off would end the server
    socket.on('error', () => undefined);
    let path = '';
    let queryToken: string | null = null;
    try { const u = new URL(req.url ?? '/', 'http://x'); path = u.pathname; queryToken = u.searchParams.get('token'); } catch { /* not an address */ }
    if (path !== VOICE_LIVE_ROUTE) { socket.end('HTTP/1.1 404 Not Found\r\nConnection: close\r\nContent-Length: 0\r\n\r\n'); return; }
    const header = /^Bearer\s+(.+)$/i.exec(req.headers.authorization ?? '')?.[1]?.trim();
    const token = header || queryToken || null;
    wss.handleUpgrade(req, socket, head, (ws) => { void relay(ws, token, s, o, calls); });
  });
  return {
    async close() {
      await Promise.all([...calls].map((end) => end()));
      wss.close();
    },
  };
}

async function relay(ws: WebSocket, token: string | null, s: Services, o: LiveRelayOptions, calls: Set<() => Promise<void>>): Promise<void> {
  const ctx = s.ctx;
  let call: VoiceLiveCall | null = null;
  let over = false;
  const send = (f: CloudVoiceLiveServerFrame): void => {
    if (ws.readyState !== ws.OPEN) return;
    try { ws.send(JSON.stringify(f)); } catch { /* the app left */ }
  };
  const refuse = (e: unknown): void => {
    if (over) return;
    over = true;
    clearTimeout(startTimer);
    const err = e instanceof ApiError ? e : null;
    if (!err) ctx.log(`voice: live call failed: ${scrubToken(e instanceof Error ? e.message : String(e))}`);
    send({ type: 'error', code: err?.code ?? 'internal', message: err?.message ?? 'Something went wrong.', ...(err?.retryAfter !== undefined ? { retryAfter: err.retryAfter } : {}) });
    try { ws.close(liveCloseCode(err?.status ?? 500), err?.code ?? 'internal'); } catch { /* gone */ }
  };
  /** the call is over: the voice closes, the rest is counted, the app hears how much and why */
  const finish = async (why: CloudVoiceLiveEnd): Promise<void> => {
    if (over) return;
    over = true;
    clearTimeout(startTimer);
    clearTimeout(maxTimer);
    const c = call;
    if (c) {
      calls.delete(endNow);
      const done = await c.end(why).catch(() => null);
      if (why === 'allowance') send({ type: 'error', code: 'voice_allowance_ended', message: E.voiceAllowanceEnded().message });
      send({ type: 'ended', why, durationMs: done?.durationMs ?? 0, ...(done ? { allowance: done.allowance } : {}) });
    }
    try { ws.close(why === 'allowance' ? 4402 : why === 'failed' ? 4503 : 1000, why); } catch { /* gone */ }
  };
  const endNow = (): Promise<void> => finish('closing');
  const startTimer = setTimeout(() => refuse(E.invalid('No start frame.')), o.startWithinMs ?? START_WITHIN_MS);
  let maxTimer: NodeJS.Timeout | undefined;

  /** the allowance after a count, told to the app */
  const tell = (c: VoiceLiveCall): void => { void c.checkpoint().then((allowance) => { if (!over) send({ type: 'allowance', allowance }); }).catch(() => undefined); };
  const events: LiveEvents = {
    onAudio: (pcm, sampleRate) => {
      if (over || !call) return;
      // counted before it is sent on: what the voice made, never what the app says it played
      const left = call.add(pcm.byteLength, sampleRate);
      send({ type: 'audio', pcm: Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength).toString('base64'), sampleRate });
      if (!left) void finish('allowance');
    },
    onInterrupted: () => { if (!over) send({ type: 'interrupted' }); },
    onInputTranscript: (text) => { if (!over) send({ type: 'inputTranscript', text }); },
    onOutputTranscript: (text) => { if (!over) send({ type: 'outputTranscript', text }); },
    onTurnComplete: () => { if (over || !call) return; send({ type: 'turnComplete' }); tell(call); },
    onToolCall: (list) => { if (!over) send({ type: 'toolCall', calls: list }); },
    onToolCallCancellation: (ids) => { if (!over) send({ type: 'toolCallCancellation', ids }); },
    onClose: (err) => {
      if (over) return;
      // the provider's own words stay in the log (they hold no key); the app gets one plain reason
      if (err) ctx.log(`voice: the live voice broke off (${err.kind}): ${err.message}`);
      void finish(err ? 'failed' : 'stopped');
    },
  };

  let starting = false;
  ws.on('message', (data: RawData, isBinary: boolean) => {
    if (over || isBinary) return;
    let frame;
    try { frame = CloudVoiceLiveClientFrameSchema.parse(JSON.parse(data.toString())); } catch {
      // a frame this server doesn't know: before the call it is a refusal, in it it is skipped (a newer app)
      if (!call && !starting) refuse(E.invalid('The first frame must be a start frame.'));
      return;
    }
    if (frame.type === 'start') {
      if (call || starting) return;
      starting = true;
      clearTimeout(startTimer);
      void (async () => {
        try {
          const payer: VoicePayer = token?.startsWith('bk_') ? await s.voice.payerOfComputer(token) : { account: (await s.auth.authenticate(token)).account };
          const opened = await s.voice.live(payer, {
            ...(frame.language ? { language: frame.language } : {}), ...(frame.voice ? { voice: frame.voice } : {}),
            ...(cleanInstruction(frame.systemInstruction) ? { systemInstruction: cleanInstruction(frame.systemInstruction)! } : {}),
            ...(frame.tools?.length ? { tools: frame.tools } : {}),
          }, events);
          // the app left while the voice was opened: nothing was said, nothing is counted
          if (over || ws.readyState !== ws.OPEN) { await opened.end('left'); return; }
          call = opened;
          calls.add(endNow);
          maxTimer = setTimeout(() => { void finish('stopped'); }, o.maxMs ?? LIVE_MAX_MS);
          maxTimer.unref?.();
          send({ type: 'ready', allowance: opened.allowance() });
        } catch (e) { refuse(e); }
      })();
      return;
    }
    if (!call) return;
    switch (frame.type) {
      case 'audio': {
        const bytes = Buffer.from(frame.pcm, 'base64');
        const even = bytes.byteLength & ~1;
        if (even) call.session.audio(bytes.subarray(0, even));
        break;
      }
      case 'audioEnd': call.session.audioEnd(); break;
      case 'text': call.session.text(frame.text); break;
      case 'toolResponse': call.session.toolResponse({ id: frame.id, name: frame.name, response: frame.response, scheduling: frame.scheduling }); break;
      case 'stop': void finish('stopped'); break;
    }
  });
  ws.on('close', () => { clearTimeout(startTimer); if (call) void finish('stopped'); else over = true; });
  ws.on('error', () => { if (call) void finish('stopped'); else over = true; });
}
