/**
 * LABIB: a live call's line to Labib's server (`/v1/voice/live`, item 83): one WebSocket carrying JSON frames (protocol
 * `cloud.ts`, `CloudVoiceLive*`). `openVoiceLive` connects as an account (a session token) or as a cloud computer (its
 * backend token), sends `start`, and resolves once the voice is set up; a refusal rejects as a `CloudApiError` with the
 * server's own code (`unauthorized`, `voice_allowance_ended`, `voice_unavailable`, `rate_limited`).
 *
 * How the socket is made is the caller's (`connect`): Node and Electron's main process set the `Authorization` header
 * (the `ws` package); a browser or React Native WebSocket can't, so the default puts the token in the address
 * (`?token=`), which the server keeps out of its logs.
 */
import { CLOUD_API_PREFIX, CLOUD_VOICE_LIVE_PATH, CloudErrorCode, CloudVoiceLiveServerFrameSchema, type CloudVoiceAllowance, type CloudVoiceLiveClientFrame, type CloudVoiceLiveServerFrame } from '@appubot/protocol';
import { CloudApiError } from './cloudApi';

/** the part of a WebSocket a call uses (the runtime's own, the `ws` package's, or a test's) */
export interface VoiceLiveSocket {
  onopen: ((ev: unknown) => void) | null;
  onmessage: ((ev: { data: unknown }) => void) | null;
  onerror: ((ev: unknown) => void) | null;
  onclose: ((ev: { code?: number; reason?: string }) => void) | null;
  send(data: string): void;
  close(code?: number, reason?: string): void;
}
/** opens the socket: `url` has no token in it; `token` is the bearer to send */
export type VoiceLiveConnect = (url: string, token: string) => VoiceLiveSocket;

/** the call's address on a backend: `https://…` → `wss://…/v1/voice/live` */
export const voiceLiveUrl = (baseUrl: string): string => `${baseUrl.replace(/\/+$/, '').replace(/^http/i, 'ws')}${CLOUD_API_PREFIX}${CLOUD_VOICE_LIVE_PATH}`;

/** the runtime's own WebSocket, the token in the address (it can't set a header) */
export const queryTokenConnect: VoiceLiveConnect = (url, token) => new WebSocket(`${url}?token=${encodeURIComponent(token)}`) as unknown as VoiceLiveSocket;

export interface VoiceLiveOptions {
  baseUrl: string;
  token: string;
  start: Omit<Extract<CloudVoiceLiveClientFrame, { type: 'start' }>, 'type'>;
  connect?: VoiceLiveConnect;
  /** every frame after `ready`, in order */
  onFrame(frame: CloudVoiceLiveServerFrame): void;
  /** the line is gone (after it was ready): `error` when the server said why or it broke off */
  onClose(error: CloudApiError | null): void;
  /** how long the voice may take to be set up */
  timeoutMs?: number;
}

export interface VoiceLiveLine {
  /** the allowance when the call started */
  allowance: CloudVoiceAllowance;
  send(frame: Exclude<CloudVoiceLiveClientFrame, { type: 'start' }>): void;
  /** hangs up: the server counts what was said and closes */
  close(): void;
}

const codeOf = (code: string): CloudErrorCode | 'bad_answer' => { const c = CloudErrorCode.safeParse(code); return c.success ? c.data : 'bad_answer'; };
const statusOf = (code: string): number => (code === 'unauthorized' ? 401 : code === 'voice_allowance_ended' ? 402 : code === 'rate_limited' ? 429 : code === 'voice_unavailable' ? 503 : 400);

export function openVoiceLive(o: VoiceLiveOptions): Promise<VoiceLiveLine> {
  return new Promise<VoiceLiveLine>((resolve, reject) => {
    let ready = false;
    let over = false;
    /** what the server said was wrong, kept for the close that follows it */
    let said: CloudApiError | null = null;
    let ws: VoiceLiveSocket;
    const end = (err: CloudApiError | null): void => {
      if (over) return;
      over = true;
      clearTimeout(timer);
      ws.onopen = ws.onmessage = ws.onclose = null;
      ws.onerror = () => undefined;
      try { ws.close(1000); } catch { /* already gone */ }
      if (!ready) reject(err ?? new CloudApiError('network', 'The call ended before it began.', 0));
      else o.onClose(err);
    };
    const timer = setTimeout(() => end(new CloudApiError('network', 'Labib’s voice didn’t answer in time.', 0)), o.timeoutMs ?? 20_000);
    try { ws = (o.connect ?? queryTokenConnect)(voiceLiveUrl(o.baseUrl), o.token); } catch (e) {
      clearTimeout(timer);
      reject(new CloudApiError('network', `Couldn’t reach Labib’s voice: ${(e as Error).message}`, 0));
      return;
    }
    const send = (frame: CloudVoiceLiveClientFrame): void => {
      if (over) return;
      try { ws.send(JSON.stringify(frame)); } catch { end(new CloudApiError('network', 'The call’s connection broke off.', 0)); }
    };
    ws.onopen = () => send({ type: 'start', ...o.start });
    ws.onerror = () => end(said ?? new CloudApiError('network', 'Couldn’t reach Labib’s voice.', 0));
    ws.onclose = (ev) => end(said ?? (ev.code === 1000 && ready ? null : new CloudApiError('network', 'The call’s connection broke off.', 0)));
    ws.onmessage = (ev) => {
      if (over) return;
      let json: unknown;
      try { json = JSON.parse(typeof ev.data === 'string' ? ev.data : String(ev.data)); } catch { return; }
      const parsed = CloudVoiceLiveServerFrameSchema.safeParse(json);
      // a frame a newer server sends and this app doesn't know: skipped
      if (!parsed.success) return;
      const f = parsed.data;
      if (f.type === 'error') {
        said = new CloudApiError(codeOf(f.code), f.message, statusOf(f.code), f.retryAfter);
        // before the call began it is the refusal; in it, the `ended` frame and the close follow
        if (!ready) end(said);
        else o.onFrame(f);
        return;
      }
      if (!ready) {
        if (f.type !== 'ready') return;
        ready = true;
        clearTimeout(timer);
        resolve({ allowance: f.allowance, send, close: () => { send({ type: 'stop' }); /* the server answers `ended` and closes; if it doesn't, we do */ const t = setTimeout(() => end(null), 2000); (t as { unref?: () => void }).unref?.(); } });
        return;
      }
      o.onFrame(f);
    };
  });
}
