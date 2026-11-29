/**
 * The phone's voice: its own speech models (modules/labib-voice) when they are downloaded, else the paired computer's
 * (`voice.transcribe` / `voice.speak`), and it says which. Holds the phone's voice picks (Settings > Voice), the model
 * downloads (core/voice/modelStore.ts over the native downloader), the one speaker that reads aloud, the microphone,
 * and dictation. The call itself is core/voice/call.ts, wired in platform/voiceCall.ts.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { speechLanguage } from '@appubot/chat-core';
import {
  SPEECH_LANGUAGES, VOICE_MODEL_SPECS, VOICE_STT_ENGINES, findVoiceModel, voiceSpecBytes, voiceTtsVoice,
  type SpeechLanguage, type VoiceModelId, type VoiceStatus,
} from '@appubot/protocol';
import { LabibVoice, type CaptureEvent, type VoiceInfo } from '../../modules/labib-voice';
import { createStore } from '../core/observable';
import { ModelStore, type ModelFs, type ModelState } from '../core/voice/modelStore';
import { defaultPhoneVoice, hearingLanguage, parsePhoneVoice, phoneModel, planFromComputer, type ComputerVoice, type PhoneEngine, type PhoneVoice } from '../core/voice/phoneModels';
import { activeComputer } from '../core/computers';
import { Hearing, nabraInput, nabraPhonemes, phonemePieces } from '../core/voice/shared';
import { Speaker, type Part, type SpeakerVoice } from '../core/voice/speaker';
import { fromBase64Pcm, toBase64Pcm } from '../core/voice/pcm';
import { callComputer, model } from './app';

const KEY = 'labib.voice.v1';
/** Supertonic's denoising passes, a live conversation's too (the desktop's `TTS_LIVE_STEPS`) */
const TTS_STEPS = 8;

export const native = LabibVoice;
const info: VoiceInfo | null = (() => { try { return native?.info() ?? null; } catch { return null; } })();
export const engineInfo = info;
export const phoneEngine: PhoneEngine | null = info ? { available: info.available, phonemizer: !!info.phonemizer, memoryBytes: info.memoryBytes } : null;

/* ---------- the models ---------- */

const fs: ModelFs = {
  stat: (paths) => native!.stat(paths),
  readText: (p) => native!.readText(p),
  writeText: (p, t) => native!.writeText(p, t),
  remove: (p) => native!.remove(p),
  usage: (p) => native!.usage(p),
  sha256: (p) => native!.sha256(p),
  download: (o, onBytes) => {
    const sub = native!.addListener('onDownload', (e) => { if (e.id === o.id) onBytes(e.have); });
    return native!.download(o).finally(() => sub.remove());
  },
  cancel: (id) => native!.cancelDownload(id),
};

export const models = new ModelStore(info?.modelsRoot ?? '/nonexistent', fs);
const ALL_IDS = Object.keys(VOICE_MODEL_SPECS) as VoiceModelId[];

export interface VoiceModel {
  voice: PhoneVoice;
  models: Partial<Record<VoiceModelId, ModelState>>;
  space: { free: number; total: number } | null;
  /** the computer's voice (what it can do for the phone), when asked */
  computer: VoiceStatus | null;
  /** the computer's own voice setup (its picks and the models it has), to set the phone up the same */
  setup: ComputerVoice | null;
  /** "same as my computer" is installing these, in this order */
  installing: VoiceModelId[];
  loaded: boolean;
}

export const voiceStore = createStore<VoiceModel>({
  voice: defaultPhoneVoice(),
  models: {},
  space: null,
  computer: null,
  setup: null,
  installing: [],
  loaded: false,
});

models.subscribe(() => {
  const states: Partial<Record<VoiceModelId, ModelState>> = {};
  for (const id of ALL_IDS) states[id] = models.state(id);
  voiceStore.set((v) => ({ ...v, models: states }));
});

let loading: Promise<void> | null = null;
/** Reads the picks and looks at what is downloaded (once; again with `force`). */
export function loadVoice(force = false): Promise<void> {
  if (loading && !force) return loading;
  loading = (async () => {
    const raw = await AsyncStorage.getItem(KEY).catch(() => null);
    const voice = parsePhoneVoice(raw, defaultPhoneVoice());
    voiceStore.set((v) => ({ ...v, voice, loaded: true }));
    if (native) {
      await models.refreshAll(ALL_IDS).catch(() => undefined);
      await refreshSpace();
    }
  })();
  return loading;
}

export async function refreshSpace(): Promise<void> {
  if (!native) return;
  const space = await native.space().catch(() => null);
  voiceStore.set((v) => ({ ...v, space }));
}

export async function setPhoneVoice(patch: Partial<PhoneVoice>): Promise<void> {
  const next = parsePhoneVoice(JSON.stringify({ ...voiceStore.get().voice, ...patch }), voiceStore.get().voice);
  voiceStore.set((v) => ({ ...v, voice: next }));
  await AsyncStorage.setItem(KEY, JSON.stringify(next)).catch(() => undefined);
}

export async function networkNow(): Promise<{ connected: boolean; metered: boolean; cellular: boolean; wifi: boolean } | null> {
  return native ? native.network().catch(() => null) : null;
}

export function downloadModel(id: VoiceModelId): Promise<void> {
  return models.download(id).finally(() => { void refreshSpace(); });
}
export const cancelModel = (id: VoiceModelId): void => models.cancel(id);
export async function removeModel(id: VoiceModelId): Promise<void> {
  if (engine.stt === id || engine.tts === id) await releaseEngines();
  await models.remove(id);
  await refreshSpace();
}

/** The computer's own voice (it hears and reads for the phone while the phone's models aren't there). */
export async function refreshComputerVoice(): Promise<VoiceStatus | null> {
  const computer = await callComputer('voice.status', {}, { timeoutMs: 8000, background: true }).catch(() => null);
  voiceStore.set((v) => ({ ...v, computer }));
  return computer;
}

/** The paired computer's voice setup: `settings.get`'s `voice` and the models `voice.status` has ready. */
export async function refreshComputerSetup(): Promise<ComputerVoice | null> {
  const c = activeComputer(model.get().computers);
  if (!c) return null;
  const [settings, status] = await Promise.all([
    callComputer('settings.get', {}, { timeoutMs: 8000, background: true }).catch(() => null),
    refreshComputerVoice(),
  ]);
  if (!settings?.voice) return voiceStore.get().setup;
  const setup: ComputerVoice = {
    computerId: c.id,
    name: c.name,
    voice: { sttModel: settings.voice.sttModel, language: settings.voice.language, ttsModel: settings.voice.ttsModel, voice: settings.voice.voice },
    ready: (status?.models ?? []).filter((m) => m.phase === 'ready').map((m) => m.id),
  };
  voiceStore.set((v) => ({ ...v, setup }));
  return setup;
}

/**
 * "Use the same voice as <computer>": the phone takes the computer's picks (same models, language and voice) and
 * downloads that pair (the speech model first), one after another. Resolves when both are in.
 */
export async function useComputerVoice(): Promise<void> {
  const setup = voiceStore.get().setup ?? (await refreshComputerSetup());
  if (!setup) throw Object.assign(new Error('no computer voice'), { code: 'no-setup' });
  const plan = planFromComputer(setup, voiceStore.get().voice, phoneEngine);
  await setPhoneVoice(plan.voice);
  if (!native) return;
  const missing = plan.install.filter((id) => !models.ready(id));
  voiceStore.set((v) => ({ ...v, installing: missing }));
  try {
    for (const id of missing) {
      await downloadModel(id);
      voiceStore.set((v) => ({ ...v, installing: v.installing.filter((x) => x !== id) }));
    }
  } finally {
    voiceStore.set((v) => ({ ...v, installing: [] }));
  }
}

/* ---------- where speech runs ---------- */

export type Place = 'phone' | 'computer';
export interface Route {
  hear: Place | null;
  speak: Place | null;
  /** why the phone's own can't: no engine here, or its model isn't downloaded */
  why?: 'no-engine' | 'not-downloaded' | 'unavailable';
}

/** On the phone when it can and its model is there; else through the computer when that hears (or reads); else nowhere. */
export function routeFor(v: PhoneVoice, ready: (id: VoiceModelId) => boolean, computer: VoiceStatus | null): Route {
  const can = (id: VoiceModelId) => !phoneModel(id, phoneEngine).unavailable;
  const here = (id: VoiceModelId) => v.where !== 'computer' && can(id) && ready(id);
  const away = v.where !== 'phone';
  const compHears = away && !!computer?.supported;
  const compSpeaks = away && !!(computer?.supported || computer?.speaks);
  const hear: Place | null = here(v.sttModel) ? 'phone' : compHears ? 'computer' : null;
  const speak: Place | null = here(v.ttsModel) ? 'phone' : compSpeaks ? 'computer' : null;
  const why = !phoneEngine?.available ? 'no-engine' as const : !can(v.sttModel) || !can(v.ttsModel) ? 'unavailable' as const : (!ready(v.sttModel) || !ready(v.ttsModel)) ? 'not-downloaded' as const : undefined;
  return { hear, speak, ...(why && (hear !== 'phone' || speak !== 'phone') ? { why } : {}) };
}

export const currentRoute = (): Route => routeFor(voiceStore.get().voice, (id) => models.ready(id), voiceStore.get().computer);

/* ---------- hearing ---------- */

const engine: { stt: VoiceModelId | null; tts: VoiceModelId | null } = { stt: null, tts: null };

async function releaseEngines(): Promise<void> {
  if (!native) return;
  await native.releaseStt().catch(() => undefined);
  await native.releaseTts().catch(() => undefined);
  engine.stt = null;
  engine.tts = null;
}

/** Loads the speech model (and the voice) now, so the first turn doesn't wait for it. */
export async function warm(o: { hear?: boolean; speak?: boolean } = { hear: true, speak: true }): Promise<void> {
  const v = voiceStore.get().voice;
  const route = currentRoute();
  if (o.hear && route.hear === 'phone' && native) {
    await native.warmStt({ engine: VOICE_STT_ENGINES[v.sttModel].engine, dir: models.dir(v.sttModel), language: hearingLanguage(v) });
    engine.stt = v.sttModel;
  }
  if (o.speak && route.speak === 'phone' && native) {
    const t = voiceTtsVoice(v.ttsModel, v.voice);
    await native.warmTts({ engine: t.engine, dir: models.dir(v.ttsModel), ...(t.variant ? { variant: t.variant } : {}) });
    engine.tts = v.ttsModel;
  }
  const away = (o.hear && route.hear === 'computer') || (o.speak && route.speak === 'computer');
  if (away) {
    const only = route.hear === 'computer' && route.speak === 'computer' ? {} : route.hear === 'computer' ? { only: 'speech' as const } : { only: 'voice' as const };
    await callComputer('voice.warm', only, { timeoutMs: 120_000, background: true }).catch(() => undefined);
  }
}

/** 16 kHz PCM as words, where the route says. */
export async function hear(pcm: Int16Array, timeoutMs = 60_000): Promise<string> {
  const v = voiceStore.get().voice;
  const route = currentRoute();
  if (route.hear === 'phone' && native) {
    const { engine: e, leadMs } = VOICE_STT_ENGINES[v.sttModel];
    engine.stt = v.sttModel;
    const r = await native.transcribe({ engine: e, dir: models.dir(v.sttModel), language: hearingLanguage(v), pcm: toBase64Pcm(pcm), ...(leadMs ? { leadMs } : {}) });
    return r.text;
  }
  if (route.hear === 'computer') {
    const lang = hearingLanguage(v);
    const r = await callComputer('voice.transcribe', { audio: toBase64Pcm(pcm), format: 'pcm16', ...(lang !== 'auto' ? { language: lang } : {}) }, { timeoutMs });
    return r.text;
  }
  throw Object.assign(new Error('no hearing'), { code: 'voice_not_ready' });
}

/* ---------- reading ---------- */

const isLanguage = (x: string): x is SpeechLanguage => (SPEECH_LANGUAGES as readonly string[]).includes(x);

/** The language to read a text in: the one the voice settings name, else guessed from the text. */
export function readingLanguage(text: string): SpeechLanguage {
  const set = voiceStore.get().voice.language;
  return speechLanguage(text, isLanguage(set) ? set : 'en');
}

async function makeHere(part: Part): Promise<{ clip: number; durationMs: number }> {
  const v = voiceStore.get().voice;
  const voice = part.voice ?? v.voice;
  const t = voiceTtsVoice(v.ttsModel, voice);
  const dir = models.dir(v.ttsModel);
  engine.tts = v.ttsModel;
  const base = { engine: t.engine, dir, ...(t.variant ? { variant: t.variant } : {}), speakerId: t.speakerId };
  if (t.engine === 'nabra') {
    const sentences = await native!.phonemize({ dataDir: `${dir}/piper-phonemize`, text: nabraInput(part.text), voice: 'ar' });
    const pieces = phonemePieces(nabraPhonemes(sentences));
    if (!pieces.length) throw new Error('nothing to read');
    return native!.synthesize({ ...base, phonemes: pieces });
  }
  // the phone reads only with Nabra for now (core/voice/phoneModels.ts `PHONE_MODELS`); the module's other voice
  // engines aren't offered on phones yet
  return native!.synthesize({ ...base, text: part.text, language: part.language, numSteps: TTS_STEPS });
}

async function makeAway(part: Part): Promise<{ clip: number; durationMs: number }> {
  const res = await callComputer('voice.speak', { text: part.text, language: part.language, format: 'wav', ...(part.live ? { live: true } : {}) }, { timeoutMs: part.live ? 30_000 : 60_000 });
  if (!res.audio) throw new Error('the computer sent no audio');
  return native!.clipFromWav(res.audio);
}

const speakerVoice: SpeakerVoice = {
  make: (part) => (currentRoute().speak === 'phone' ? makeHere(part) : makeAway(part)),
  play: (clip) => native?.play(clip),
  drop: (clip) => native?.dropClip(clip),
  stop: () => native?.stopPlayback(),
  duck: (on) => native?.duck(on),
  onPlayback: (fn) => {
    const sub = native?.addListener('onPlayback', fn);
    return () => sub?.remove();
  },
};

/** the one speaker of the app (a call's readings, a voice's sample) */
export const speaker = new Speaker(speakerVoice);

/** Plays a few words in a voice (Settings > Voice's "play a sample"). */
export function playSample(text: string, voice?: string): void {
  speaker.stop('sample');
  native?.endSession();
  speaker.enqueue('sample', text, readingLanguage(text), voice ? { voice } : {});
}

/* ---------- the microphone ---------- */

export type MicPermission = 'granted' | 'denied' | 'blocked';
export async function micPermission(ask: boolean): Promise<MicPermission> {
  if (!native) return 'denied';
  const r = await native.micPermission(ask).catch(() => ({ granted: false, canAskAgain: true }));
  return r.granted ? 'granted' : r.canAskAgain === false ? 'blocked' : 'denied';
}

/** A WAV on the phone that stands in for the microphone (debug builds; the emulator has no voice to hear). */
let debugWav: string | null = null;
export function setDebugWav(path: string | null): void { debugWav = path && info?.debug ? path : null; }
export const debugWavPath = (): string | null => debugWav;

export interface MicChunk { pcm: Int16Array; probs: number[] | null; db: number }

/** Opens the microphone (a call: echo cancelling and the loudspeaker); chunks until `closeMic`. */
export async function openMic(mode: 'call' | 'dictation', onChunk: (c: MicChunk) => void): Promise<() => void> {
  if (!native) throw Object.assign(new Error('no microphone'), { code: 'no-engine' });
  const sub = native.addListener('onCapture', (e: CaptureEvent) => onChunk({ pcm: fromBase64Pcm(e.pcm), probs: e.probs, db: e.db }));
  try {
    await native.startCapture({ mode, vad: true, ...(debugWav ? { wav: debugWav } : {}) });
  } catch (e) {
    sub.remove();
    throw e;
  }
  return () => { sub.remove(); native?.stopCapture(); };
}

export function endAudioSession(): void { native?.endSession(); }

/* ---------- dictation ---------- */

export interface Dictation {
  /** the words so far */
  text: string;
  level: number;
}

/**
 * Dictation into the composer: listens, hears phrase by phrase while you speak (the call's `Hearing`), and gives the
 * words when you stop it. `onUpdate`: the words so far and the loudness, for the composer.
 */
export async function startDictation(onUpdate: (d: Dictation) => void): Promise<{ stop: () => Promise<string>; cancel: () => void }> {
  const route = currentRoute();
  if (!route.hear) throw Object.assign(new Error('no hearing'), { code: 'voice_not_ready' });
  let text = '';
  let level = 0;
  const hearing = new Hearing((pcm) => hear(pcm), (t) => { text = t; onUpdate({ text, level }); }, { whole: !!findVoiceModel(voiceStore.get().voice.sttModel)?.hearsWhole });
  hearing.accept();
  const loud = { floor: -60, level: 0 };
  const close = await openMic('dictation', (c) => {
    // frame by frame, each with its own speech probability (as the call's VadFeed hands them on)
    const frames = c.probs?.length ?? 1;
    const size = Math.floor(c.pcm.length / frames);
    for (let k = 0; k < frames; k++) hearing.push(c.pcm.subarray(k * size, (k + 1) * size), c.probs ? c.probs[k]! : null);
    const x = Math.max(0, Math.min(1, (c.db - loud.floor - 6) / 30));
    loud.floor = c.db < loud.floor ? c.db : Math.min(-25, loud.floor + 0.08);
    level = x * x;
    onUpdate({ text, level });
  });
  let done = false;
  return {
    stop: async () => {
      if (done) return text;
      done = true;
      close();
      endAudioSession();
      const heard = await hearing.finish();
      return heard.text;
    },
    cancel: () => { if (!done) { done = true; close(); endAudioSession(); } },
  };
}

/** Bytes of every model the phone keeps. */
export const usedBytes = (): number => models.usedBytes(ALL_IDS);
export const totalBytes = (id: VoiceModelId): number => voiceSpecBytes(VOICE_MODEL_SPECS[id]);
