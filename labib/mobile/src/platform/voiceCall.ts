/**
 * The call screen's voice call (core/voice/call.ts) wired to the phone: the microphone and the speaker of
 * platform/voice.ts, hearing on the phone or the computer, `chat.send` / `chat.answer` through the app's model, and the
 * chat as the phone holds it. One call at a time.
 */
import { findVoiceModel, type Message } from '@appubot/protocol';
import { newLocalId } from '@appubot/chat-core';
import { Call, CALL_IDLE, type CallState } from '../core/voice/call';
import { isConnected } from '../core/conn';
import { questionGone } from '../core/answer'; // LABIB: a question that is gone
import { createStore } from '../core/observable';
import { carefulHearing } from '../core/voice/shared';
import { hearingLanguage } from '../core/voice/phoneModels';
import { readyToHear } from '../core/voice/speechRoute';
import { createVoiceLog } from '../core/voice/voiceLog';
import { callComputer, model, sendToBot, voiceChatFor } from './app';
import { callEndedThread, callThreadOf } from '../core/voice/callThread'; // LABIB: the voice conversation (wave 4)
import {
  canSpeakNow, computerFallback, currentRoute, endAudioSession, ensureVad, hear, loadVoice, micPermission, models, openMic, readingLanguage, refreshComputerVoice,
  speaker, voiceStore, warm,
} from './voice';

/** how often the computer's models are kept loaded while a call runs through it (`VOICE_WARM_MS` is 45 s) */
const WARM_EVERY_MS = 20_000;

/** `fallback`: the computer's own lines while its cloud voice provider fails and its own model stands in */
export const callStore = createStore<CallState & { botId: string | null; threadId: string | null; where: { hear: string | null; speak: string | null; why?: string }; fallback: { hear: string | null; speak: string | null } }>({
  ...CALL_IDLE, botId: null, threadId: null, where: { hear: null, speak: null }, fallback: { hear: null, speak: null },
});

/** what happened, for logcat: timing and state only, and only in development builds (never the words of the call) */
const voiceLog = createVoiceLog({ dev: __DEV__, print: (line) => console.log(line) });
export const callLog = (): readonly string[] => voiceLog.lines();
const log = (what: string, data?: Record<string, unknown>): void => voiceLog.log(what, data);

let call: Call | null = null;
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

export async function startCall(botId: string, threadId: string | null): Promise<void> {
  endCall();
  await loadVoice();
  callStore.set(() => ({ ...CALL_IDLE, botId, threadId, where: { hear: null, speak: null }, fallback: { hear: null, speak: null } }));
  // what the computer says of its cloud voice, from this call's first reply on
  computerFallback.set(() => ({ hear: null, speak: null }));
  unwatchFallback = computerFallback.subscribe(() => callStore.set((s) => ({ ...s, fallback: computerFallback.get() })));
  const c: Call = new Call({
    now: () => Date.now(),
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    openMic: async (onChunk) => {
      closeMicFn = await openMic('call', onChunk);
    },
    closeMic: () => { closeMicFn?.(); closeMicFn = null; },
    hear: (pcm, timeoutMs) => hear(pcm, timeoutMs),
    speaker,
    connected: () => isConnected(model.get().conn),
    // LABIB: in the call's thread, the bot's voice conversation (wave 4), never its chat
    send: async (text, thread) => {
      const res = await sendToBot(botId, text, undefined, thread ?? undefined);
      if (!res?.replyId) throw new Error('send');
      return { threadId: res.threadId, replyId: res.replyId };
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
      log('ready', { hear: route.hear, speak: route.speak, stt: voiceStore.get().voice.sttModel, tts: voiceStore.get().voice.ttsModel });
    },
    readingLanguage,
    // the language hearing is told (Labib's own until one is picked), not the saved 'auto'
    careful: () => carefulHearing({ sttModel: voiceStore.get().voice.sttModel, language: hearingLanguage(voiceStore.get().voice, model.get().lang) }),
    canSpeak: canSpeakNow,
    hearsWhole: () => !!findVoiceModel(voiceStore.get().voice.sttModel)?.hearsWhole,
    readsFar: () => currentRoute().speak === 'computer',
    onState: (s) => { if (call === c) callStore.set((cur) => ({ ...cur, ...s, threadId: c.threadId })); },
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

export function endCall(): void {
  const c = call;
  call = null;
  unwatch?.();
  unwatch = null;
  unwatchFallback?.();
  unwatchFallback = null;
  if (warmTimer) clearInterval(warmTimer);
  warmTimer = null;
  if (c) {
    c.end();
    endAudioSession();
    log('call ended');
    // LABIB: the bot remembers what was said in the call (wave 4), once per call
    const ended = callEndedThread(model.get().data.threads, c.threadId);
    if (ended) void callComputer('threads.callEnded', { id: ended }, { background: true }).catch(() => undefined);
  }
  callStore.set((s) => ({ ...s, ...CALL_IDLE, botId: null, fallback: { hear: null, speak: null } }));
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
