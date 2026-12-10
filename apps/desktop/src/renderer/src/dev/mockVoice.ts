/**
 * Dev-only: speech for the mock gateway. Models start missing (`?voice=ready` has the default ones and Parakeet v3
 * downloaded, `?voice=off` makes
 * this computer unable to run them); a download moves to ready in about three seconds. Transcribing always hears the
 * same sentence; speaking returns no audio, only how long it would take (the renderer's speaker waits that long).
 * LABIB: only what people get is listed (`VOICE_OFFER`: the one hearing model, no voice on the device), and replies
 * are spoken by Labib's server within the account's minutes: `?speech=ended` has them used up, `?speech=out` is
 * signed out, `?speech=down` can't reach the voice (each refuses `voice.speak` as the real computer does).
 */
import { DEFAULT_VOICE_STT_MODEL, VOICE_MODELS, VOICE_OFFER, newId, voiceThread, type EventPayload, type FileAttachment, type VoiceAllowance, type VoiceModelId, type VoiceModelStatus, type VoiceStatus } from '@appubot/protocol';
import { voiceSpeechWhy, type VoiceSpeechWhy } from '@labib/ui/voiceSpeech';
import { GatewayError } from '../lib/gateway';
import type { Handlers } from './mockHandlers';
import type { MockGateway } from './MockGateway';

type VoiceHandlers = Pick<Handlers, 'voice.status' | 'voice.models.download' | 'voice.models.cancel' | 'voice.models.remove' | 'voice.prepare' | 'voice.warm' | 'voice.transcribe' | 'voice.speak' | 'voice.speak.stop' | 'voice.allowance' | 'voice.allowance.buy' | 'voice.live.start' | 'voice.live.audio' | 'voice.live.stop'>;

const option = (): string | null => (typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('voice'));
const speechOption = (): string | null => (typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('speech'));

// LABIB: what people get (the hearing model; a voice on the device once one is offered)
const OFFERED: readonly string[] = [...VOICE_OFFER.stt, ...VOICE_OFFER.tts];
const READY: readonly string[] = OFFERED;

/** LABIB: why the mock's voice refuses to speak (`?speech=`), if it does */
function unspokenWhy(): VoiceSpeechWhy | null {
  const o = speechOption();
  return o === 'ended' ? 'allowance' : o === 'out' ? 'signed_out' : o === 'down' ? 'unreachable' : null;
}

/** LABIB: the account's minutes in the mock: 15 free ones, some used (`?speech=ended`: all of them; `?speech=out`: signed out) */
export function mockVoiceAllowance(bought = 0): VoiceAllowance {
  if (speechOption() === 'out') return { signedIn: false, why: 'signed_out' };
  const used = speechOption() === 'ended' ? 900 : 380;
  const remainingSeconds = 900 - used + bought;
  return {
    signedIn: true,
    ...(remainingSeconds > 0 ? {} : { why: 'allowance' as const }),
    allowance: {
      available: true, remainingSeconds,
      free: { seconds: 900, usedSeconds: used }, bought: { seconds: bought, usedSeconds: 0 },
      extraHour: { amount: 1000, currency: 'SAR', display: 'SAR 10', interval: 'once', taxInclusive: true },
    },
  };
}

export function mockVoiceStatus(): VoiceStatus {
  const ready = option() === 'ready';
  return {
    supported: option() !== 'off',
    ...(option() === 'off' ? { reason: 'Speech needs a 64-bit Mac or PC.' } : {}),
    models: VOICE_MODELS.filter((m) => OFFERED.includes(m.id)).map((m): VoiceModelStatus => ({
      id: m.id, kind: m.kind, name: m.name, bytes: m.bytes,
      phase: ready && READY.includes(m.id) ? 'ready' : 'missing', progress: null, message: null,
    })),
    busy: { stt: false, tts: false },
  };
}

/** LABIB: a live call's event without its call's id */
type LiveSaid = EventPayload<'voice.live.event'> extends infer E ? (E extends { sessionId: string } ? Omit<E, 'sessionId'> : never) : never;

/** LABIB: 100 ms of a quiet 220 Hz tone at 24 kHz, 16-bit, as base64: the preview's stand-in for the call's voice */
const MOCK_VOICE = ((): string => {
  const pcm = new Int16Array(2400);
  for (let i = 0; i < pcm.length; i++) pcm[i] = Math.round(500 * Math.sin((2 * Math.PI * 220 * i) / 24_000));
  const bytes = new Uint8Array(pcm.buffer);
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]!);
  return typeof btoa === 'function' ? btoa(s) : '';
})();

export function createVoiceHandlers(g: MockGateway): VoiceHandlers {
  const timers = new Map<VoiceModelId, ReturnType<typeof setInterval>>();
  const status = (): VoiceStatus => g.db.voice ?? (g.db.voice = mockVoiceStatus());
  const put = (id: VoiceModelId, patch: Partial<VoiceModelStatus>): VoiceStatus => {
    const cur = status();
    g.db.voice = { ...cur, models: cur.models.map((m) => (m.id === id ? { ...m, ...patch } : m)) };
    g.emit('voice.status', g.db.voice);
    return g.db.voice;
  };
  const stop = (id: VoiceModelId) => { clearInterval(timers.get(id)); timers.delete(id); };
  const download = (id: VoiceModelId): VoiceStatus => {
    const m = status().models.find((x) => x.id === id);
    if (!status().supported) throw new GatewayError('voice_unsupported', status().reason ?? 'Not supported');
    if (!m || m.phase === 'ready' || m.phase === 'downloading') return status();
    let progress = 0;
    const t = setInterval(() => {
      progress = Math.min(1, progress + 0.04 + Math.random() * 0.05);
      if (progress >= 1) { stop(id); put(id, { phase: 'ready', progress: null, message: null }); } else put(id, { progress });
    }, 150);
    timers.set(id, t);
    return put(id, { phase: 'downloading', progress: 0, message: null });
  };
  const ready = (id: VoiceModelId) => status().models.find((m) => m.id === id)?.phase === 'ready';
  // LABIB: everyone hears with the one model, whatever older settings name
  const stt = (): VoiceModelId => VOICE_OFFER.stt[0] ?? DEFAULT_VOICE_STT_MODEL;
  let bought = 0;
  /** LABIB: the live call under way in the preview */
  let live: string | null = null;
  return {
    'voice.status': () => status(),
    'voice.models.download': (p) => download(p.id),
    'voice.models.cancel': (p) => { stop(p.id); return put(p.id, { phase: 'missing', progress: null }); },
    'voice.models.remove': (p) => { stop(p.id); return put(p.id, { phase: 'missing', progress: null }); },
    'voice.prepare': () => {
      // LABIB: only the hearing model is on the device; Labib's server speaks
      return download(stt());
    },
    'voice.warm': () => ({ stt: ready(stt()), tts: true }),
    'voice.transcribe': (p) => {
      if (!ready(stt())) throw new GatewayError('voice_not_ready', 'The speech model is not downloaded yet.');
      // pcm16 is 2 bytes a sample at 16 kHz; base64 is 4 characters for 3 bytes
      const durationMs = p.format === 'pcm16' ? Math.round((p.audio.length * 3) / 4 / 2 / 16) : 3000;
      let recording: FileAttachment | undefined;
      if (p.keep) {
        const id = newId('f');
        recording = { id, name: `Recording ${new Date().toLocaleTimeString()}.webm`, mimeType: 'audio/webm', size: p.audio.length, url: `/files/${id}` };
        g.files = [recording, ...g.files];
      }
      return { text: 'This is what you said in the mock.', durationMs, ...(recording ? { recording } : {}) };
    },
    'voice.speak.stop': () => ({ ok: true as const }),
    'voice.speak': (p) => {
      // LABIB: Labib's server speaks, within the account's minutes; when it can't, the computer says why
      const why = unspokenWhy();
      if (why) throw new GatewayError('voice_unavailable', voiceSpeechWhy(document.documentElement.lang || 'en', why), { why });
      // about 15 characters a second, like a voice reading
      return { audio: '', mimeType: p.format === 'wav' ? 'audio/wav' as const : 'audio/ogg' as const, durationMs: Math.max(800, Math.round((p.text.length / 15) * 1000)), language: p.language ?? 'en' };
    },
    // LABIB: a live call in the preview (item 83). No voice is heard: the call's words appear as the real events bring
    // them (what you said, the agent's answer), so the screen can be seen in each phase. `?speech=ended|out|down`
    // refuses the call as the real computer does; `?live=work` has the voice hand a task to the agent (`toolStart`).
    'voice.live.start': (p) => {
      const why = unspokenWhy();
      if (why) throw new GatewayError('voice_unavailable', voiceSpeechWhy(document.documentElement.lang || 'en', why), { why });
      const thread = (p.threadId ? g.db.threads.find((x) => x.id === p.threadId) : undefined) ?? voiceThread(g.db.threads, p.botId);
      if (!thread) throw new GatewayError('not_found', 'No such thread');
      const sessionId = newId('vlive');
      live = sessionId;
      const ar = (document.documentElement.lang || 'en') === 'ar';
      const say = (e: LiveSaid, ms: number): void => { g.later(() => { if (live === sessionId) g.emit('voice.live.event', { ...e, sessionId } as EventPayload<'voice.live.event'>); }, ms); };
      const heard = ar ? 'كم صرف الفريق هذا الأسبوع؟' : 'How much did the team spend this week?';
      const answer = ar ? 'صرف الفريق هذا الأسبوع ألفًا وثمانمئة وخمسة وأربعين ريالًا.' : 'The team spent one thousand eight hundred and forty-five riyals this week.';
      say({ type: 'inputTranscript', text: heard }, 1200);
      if (new URLSearchParams(location.search).get('live') === 'work') {
        say({ type: 'toolStart', id: 'mock-ask', task: heard }, 2000);
        say({ type: 'toolDone', id: 'mock-ask', ok: true, cards: 1 }, 9000);
      }
      say({ type: 'outputTranscript', text: answer }, 2400);
      // a short quiet tone stands in for the voice, so the screen shows the agent speaking
      for (let i = 0; i < 40; i++) say({ type: 'audio', seq: i, audio: MOCK_VOICE, sampleRate: 24_000 }, 2400 + i * 90);
      say({ type: 'turnComplete' }, 6200);
      return { sessionId, threadId: thread.id, allowance: mockVoiceAllowance(bought) };
    },
    'voice.live.audio': (p) => { if (p.sessionId !== live) throw new GatewayError('not_found', 'That call is over.'); return { ok: true as const }; },
    'voice.live.stop': (p) => { if (p.sessionId === live) live = null; return { ok: true as const }; },
    'voice.allowance': () => mockVoiceAllowance(bought),
    // the mock has no payment page: the hour is simply there a moment later, as after a paid checkout
    'voice.allowance.buy': () => {
      g.later(() => { bought += 3600; g.emit('voice.allowance', mockVoiceAllowance(bought)); }, 1200);
      return { checkoutUrl: 'https://pay.example.test/checkout/mock-voice-hour' };
    },
  };
}
