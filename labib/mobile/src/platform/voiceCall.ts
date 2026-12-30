/**
 * The call screen's voice call: uses real-time speech-to-speech (`core/voice/liveCall.ts`) over `voice.live.*` when
 * the native streaming player & gateway support it (matching desktop latency), and falls back seamlessly to
 * turn-by-turn (`core/voice/call.ts`) when older computers or offline-only paths require it. One call at a time.
 */
import { type Message, type VoiceSpeechWhy } from '@appubot/protocol';
import { newLocalId } from '@appubot/chat-core';
import { Call, CALL_IDLE, type CallState } from '../core/voice/call';
import { LiveCall, LIVE_CALL_IDLE, type LiveEvent } from '../core/voice/liveCall';
import { isConnected } from '../core/conn';
import { questionGone } from '../core/answer'; // LABIB: a question that is gone
import { createStore } from '../core/observable';
import { carefulHearing } from '../core/voice/shared';
import { hearingLanguage } from '../core/voice/phoneModels';
import { readyToHear } from '../core/voice/speechRoute';
import { createVoiceLog } from '../core/voice/voiceLog';
import { callComputer, holdComputer, model, onComputerEvent, sendToBot, voiceChatFor } from './app';
import { callEndedThread, callThreadOf } from '../core/voice/callThread'; // LABIB: the voice conversation (wave 4)
import {
  canSpeakNow, canStreamLiveAudio, computerFallback, createLangDetector, currentRoute, endAudioSession,
  enqueueLivePcm, ensureVad, flushLivePlayback, hear, lastSpeakMode, loadVoice, micPermission, models, onLivePlayback,
  openMic, readingLanguage, refreshComputerVoice, speaker, toBase64Pcm, voiceStore, warm,
} from './voice';

/** how often the computer's models are kept loaded while a call runs through it (`VOICE_WARM_MS` is 45 s) */
const WARM_EVERY_MS = 20_000;
/** how long a call waits for its words to reach the computer */
const SEND_WAIT_MS = 30_000;

export type CallStoreState = CallState & {
  botId: string | null;
  threadId: string | null;
  live: boolean;
  working: boolean;
  speakLevel: number;
  why: VoiceSpeechWhy | null;
  where: { hear: string | null; speak: string | null; why?: string };
  fallback: { hear: string | null; speak: string | null };
  diag: string | null;
};

/** `fallback`: the computer's own lines while its cloud voice provider fails and Labib's own stands in */
export const callStore = createStore<CallStoreState>({
  ...CALL_IDLE,
  botId: null,
  threadId: null,
  live: false,
  working: false,
  speakLevel: 0,
  why: null,
  where: { hear: null, speak: null },
  fallback: { hear: null, speak: null },
  diag: null,
});

/** what happened, for logcat: timing and state only, and only in development builds (never the words of the call) */
const voiceLog = createVoiceLog({ dev: __DEV__, print: (line) => console.log(line) });
export const callLog = (): readonly string[] => voiceLog.lines();
const log = (what: string, data?: Record<string, unknown>): void => voiceLog.log(what, data);

interface ActiveCall {
  threadId: string | null;
  start(): Promise<void>;
  end(): void;
  interrupt(byVoice?: boolean): void;
  setMuted(muted: boolean): void;
  onConn(connected: boolean): void;
  onConvo(): void;
}

let call: ActiveCall | null = null;
holdComputer(() => call !== null); // the phone stays on the computer the call is with
let unwatch: (() => void) | null = null;
let warmTimer: ReturnType<typeof setInterval> | null = null;
let closeMicFn: (() => void) | null = null;
let unwatchFallback: (() => void) | null = null;

function messageOf(threadId: string, id: string): Message | undefined {
  return model.get().data.messages[threadId]?.find((m) => m.id === id);
}

function openQuestionIn(threadId: string): { questionId: string; messageId: string } | null {
  const list = model.get().data.messages[threadId] ?? [];
  for (let k = list.length - 1; k >= 0; k--) {
    const m = list[k]!;
    if (m.role !== 'agent') continue;
    const q = m.status === 'streaming' ? [...m.parts].reverse().find((p) => p.type === 'question' && p.answer === undefined && !p.form) : undefined;
    return q && q.type === 'question' ? { questionId: q.questionId, messageId: m.id } : null;
  }
  return null;
}

async function startTurnCall(botId: string, threadId: string | null, liveFallback?: string): Promise<void> {
  unwatch?.();
  unwatch = null;
  closeMicFn?.();
  closeMicFn = null;
  if (warmTimer) clearInterval(warmTimer);
  warmTimer = null;

  callStore.set((s) => ({
    ...s,
    ...CALL_IDLE,
    live: false,
    working: false,
    speakLevel: 0,
    why: null,
    where: { hear: null, speak: null },
    diag: liveFallback ? `turn (${liveFallback})` : null,
  }));

  const lid = createLangDetector();
  const c: Call = new Call({
    now: () => Date.now(),
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    openMic: async (onChunk) => {
      closeMicFn = await openMic('call', (chunk) => {
        const frames = chunk.probs?.length ?? 1;
        const size = Math.floor(chunk.pcm.length / frames);
        for (let k = 0; k < frames; k++) {
          lid?.push(chunk.pcm.subarray(k * size, (k + 1) * size), chunk.probs ? chunk.probs[k]! : null);
        }
        onChunk(chunk);
      });
    },
    closeMic: () => { lid?.reset(); closeMicFn?.(); closeMicFn = null; },
    hear: async (pcm, timeoutMs) => {
      const lang = await lid?.resolve(pcm);
      lid?.reset();
      return hear(pcm, timeoutMs, lang);
    },
    speaker,
    connected: () => isConnected(model.get().conn),
    // LABIB: in the call's thread, the bot's voice conversation (wave 4), never its chat
    send: async (text, thread) => {
      const res = await sendToBot(botId, text, undefined, thread ?? undefined);
      if (!res?.arrived) throw new Error('send');
      // it goes through the queue of messages; one that isn't at the computer by then still goes, but the call says so
      let timer: ReturnType<typeof setTimeout> | undefined;
      const late = new Promise<never>((_, no) => { timer = setTimeout(() => no(new Error('send')), SEND_WAIT_MS); });
      return Promise.race([res.arrived, late]).finally(() => clearTimeout(timer));
    },
    // LABIB: false when the question is gone (Labib restarted since): the call sends the words as a message
    answer: async (questionId, text) => {
      try {
        await callComputer('chat.answer', { questionId, answer: text, clientId: newLocalId() });
        return true;
      } catch (e) {
        if (questionGone(e)) return false;
        throw e;
      }
    },
    cancel: async (thread) => { await callComputer('chat.cancel', { threadId: thread }); },
    message: messageOf,
    openQuestion: openQuestionIn,
    prepare: async () => {
      // the bot's agent starts now, so the first turn doesn't wait for it
      void callComputer('threads.warm', { botId, ...(threadId ? { threadId } : {}), session: true }, { background: true }).catch(() => undefined);
      // the microphone first (Android asks now, models or not), then who hears: the phone, else a computer that hears
      const route = await readyToHear({
        askMic: () => micPermission(true),
        route: () => {
          const r = currentRoute();
          callStore.set((s) => ({ ...s, where: { hear: r.hear, speak: r.speak, ...(r.why ? { why: r.why } : {}) } }));
          return r;
        },
        askComputer: refreshComputerVoice,
      });
      // Silero VAD tells your turns, whichever side hears: downloaded the first time (2.3 MB)
      await ensureVad().catch(() => { throw new Error('vad'); });
      await warm({ hear: true, speak: true });
      if (route.hear === 'computer' || route.speak === 'computer') {
        if (warmTimer) clearInterval(warmTimer);
        warmTimer = setInterval(() => { void warm({ hear: route.hear === 'computer', speak: route.speak === 'computer' }); }, WARM_EVERY_MS);
      }
      log('ready', { hear: route.hear, speak: route.speak });
    },
    readingLanguage,
    // the language hearing is told (Labib's own until one is picked), not the saved 'auto'
    careful: () => carefulHearing(hearingLanguage(voiceStore.get().voice, model.get().lang)),
    canSpeak: canSpeakNow,
    // Start speaking after the first 30-char clause rather than waiting for 60 chars even when computer reads.
    readsFar: () => false,
    onState: (s) => { if (call === c) callStore.set((cur) => ({ ...cur, ...s, threadId: c.threadId })); },
    onTiming: ({ sttMs, botMs, ttsMs }) => {
      if (call !== c) return;
      const fmt = (label: string, ms: number | null) => (ms === null ? null : `${label} ${(ms / 1000).toFixed(1)}s`);
      const mode = lastSpeakMode();
      const parts = [fmt('stt', sttMs), fmt('bot', botMs), fmt('tts', ttsMs), mode, liveFallback].filter(Boolean);
      callStore.set((cur) => ({ ...cur, diag: parts.join(' · ') }));
    },
    log,
  }, botId, threadId);

  call = c;
  let conn = isConnected(model.get().conn);
  let messages = model.get().data.messages;
  unwatch = model.subscribe(() => {
    const m = model.get();
    const now = isConnected(m.conn);
    if (now !== conn) { conn = now; c.onConn(now); }
    if (m.data.messages !== messages) { messages = m.data.messages; c.onConvo(); }
  });
  await c.start();
}

export async function startCall(botId: string, threadId: string | null): Promise<void> {
  endCall();
  await loadVoice();
  callStore.set(() => ({
    ...CALL_IDLE,
    botId,
    threadId,
    live: canStreamLiveAudio(),
    working: false,
    speakLevel: 0,
    why: null,
    where: { hear: null, speak: null },
    fallback: { hear: null, speak: null },
    diag: null,
  }));
  // what the computer says of its cloud voice, from this call's first reply on
  computerFallback.set(() => ({ hear: null, speak: null }));
  unwatchFallback = computerFallback.subscribe(() => callStore.set((s) => ({ ...s, fallback: computerFallback.get() })));

  if (!canStreamLiveAudio()) {
    await startTurnCall(botId, threadId);
    return;
  }

  let live!: LiveCall;
  live = new LiveCall({
    connected: () => isConnected(model.get().conn),
    askMic: () => micPermission(true),
    warmThread: () => {
      void callComputer('threads.warm', { botId, ...(threadId ? { threadId } : {}), session: true }, { background: true }).catch(() => undefined);
    },
    language: () => (model.get().lang === 'ar' ? 'ar' : 'en'),
    liveStart: (p) => callComputer('voice.live.start', p, { timeoutMs: 30_000 }),
    liveAudio: async (p) => { await callComputer('voice.live.audio', p); },
    liveStop: (sessionId) => { void callComputer('voice.live.stop', { sessionId }).catch(() => undefined); },
    onLiveEvent: (fn) => onComputerEvent((event, payload) => {
      if (event === 'voice.live.event') fn(payload as LiveEvent);
    }),
    openMic: async (onChunk) => {
      closeMicFn = await openMic('call', (c) => onChunk({ pcm: c.pcm, db: c.db }), { vad: false });
    },
    closeMic: () => { closeMicFn?.(); closeMicFn = null; },
    encodePcm: toBase64Pcm,
    enqueueAudio: enqueueLivePcm,
    flushAudio: flushLivePlayback,
    onAudioState: onLivePlayback,
    setInterval,
    clearInterval,
    onState: (s) => {
      if (call === live) callStore.set((cur) => ({ ...cur, ...s, threadId: live.threadId }));
    },
    onTiming: (ms) => {
      if (call === live) callStore.set((cur) => ({ ...cur, diag: `${(ms / 1000).toFixed(1)}s` }));
    },
    onFallback: (reason, why, code) => {
      if (call !== live) return;
      const fallbackTag = why ?? code ?? reason;
      void (async () => {
        if (reason === 'unavailable' && !currentRoute().hear) {
          await refreshComputerVoice().catch(() => undefined);
        }
        if (call !== live) return;
        if (reason === 'unsupported' || currentRoute().hear) {
          await startTurnCall(botId, threadId, fallbackTag);
          return;
        }
        unwatch?.();
        unwatch = null;
        callStore.set((cur) => ({
          ...cur,
          ...LIVE_CALL_IDLE,
          live: false,
          phase: 'error',
          error: why ?? 'failed',
          why: why ?? 'failed',
          diag: fallbackTag,
        }));
      })();
    },
    log,
  }, botId, threadId);

  call = live;
  let conn = isConnected(model.get().conn);
  unwatch = model.subscribe(() => {
    const now = isConnected(model.get().conn);
    if (now !== conn) { conn = now; live.onConn(now); }
  });
  await live.start();
}

export function endCall(): void {
  const c = call;
  call = null;
  unwatch?.();
  unwatch = null;
  unwatchFallback?.();
  unwatchFallback = null;
  if (warmTimer) clearInterval(warmTimer);
  warmTimer = null;
  closeMicFn?.();
  closeMicFn = null;
  if (c) {
    c.end();
    flushLivePlayback();
    endAudioSession();
    log('call ended');
    // LABIB: the bot remembers what was said in the call (wave 4), once per call
    const ended = callEndedThread(model.get().data.threads, c.threadId);
    if (ended) void callComputer('threads.callEnded', { id: ended }, { background: true }).catch(() => undefined);
  }
  callStore.set((s) => ({
    ...s,
    ...CALL_IDLE,
    botId: null,
    live: false,
    working: false,
    speakLevel: 0,
    why: null,
    fallback: { hear: null, speak: null },
    diag: null,
  }));
}

export const interruptCall = (): void => call?.interrupt(false);
export const muteCall = (muted: boolean): void => call?.setMuted(muted);
export const retryCall = (): void => { if (call) void call.start(); };

/**
 * The chat a call for this bot talks in: LABIB: its voice conversation (wave 4), else (a computer from before) its
 * current one, made by its first message when it has none.
 */
export const callThread = (botId: string): string | null => callThreadOf(model.get().data.threads, botId);
/** LABIB: the same, its voice conversation made on the computer first when it has none yet (wave 4). */
export const callThreadFor = async (botId: string): Promise<string | null> => (await voiceChatFor(botId)) ?? callThread(botId);

export { models as voiceModels };
