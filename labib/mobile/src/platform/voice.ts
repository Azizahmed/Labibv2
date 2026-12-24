/**
 * The phone's voice: its own speech models (modules/labib-voice) when they are downloaded, else the paired computer's
 * (`voice.transcribe` / `voice.speak`), and it says which. Holds the phone's voice picks (Settings > Voice), the model
 * downloads (core/voice/modelStore.ts over the native downloader), the one speaker that reads aloud, the microphone,
 * and dictation. The call itself is core/voice/call.ts, wired in platform/voiceCall.ts.
 */
import { computerCloud } from '../core/voiceCloud';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { speechLanguage } from '@appubot/chat-core';
import {
  SPEECH_LANGUAGES, VOICE_MODEL_SPECS, VOICE_STT_ENGINES, findVoiceModel, voiceSpecBytes, voiceTtsVoice,
  type SpeechLanguage, type VoiceAllowance, type VoiceModelId, type VoiceStatus,
} from '@appubot/protocol';
import { LabibVoice, type CaptureEvent, type LivePlaybackEvent, type VoiceInfo } from '../../modules/labib-voice';
import { createStore } from '../core/observable';
import { ModelStore, type ModelFs, type ModelState } from '../core/voice/modelStore';
import { defaultPhoneVoice, hearingLanguage, parsePhoneVoice, planFromComputer, type ComputerVoice, type PhoneEngine, type PhoneVoice } from '../core/voice/phoneModels';
import { activeComputer } from '../core/computers';
import { routeFor, type MicPermission, type Route } from '../core/voice/speechRoute';
import { Hearing, kokoroText } from '../core/voice/shared';
import { Speaker, type Part, type SpeakerVoice, type StreamedSpeech } from '../core/voice/speaker';
import { fromBase64Pcm, toBase64Pcm } from '../core/voice/pcm';
export { toBase64Pcm };
import {
  MAX_RETRIES, VAD_FILE, offerSetup, packState, parseConsent, phonePack, readerFor, retryDelay, shouldResume, waitingForWifi,
  type Net, type PackItem, type PackState, type VoiceConsent,
} from '../core/voice/phonePack';
import { downloadCheck } from '../core/voice/phoneModels';
import { IOS_COHERE_NANO_SPEC, LID_DIR, LID_FILES, OverlappedLangDetector } from '../core/voice/langDetect';
import { AppState, Platform } from 'react-native';
import { callComputer, model, onComputerEvent } from './app';

const KEY = 'labib.voice.v1';
const CONSENT_KEY = 'labib.voice.consent.v1';
/** Supertonic's denoising passes, a live conversation's too (the desktop's `TTS_LIVE_STEPS`) */
const TTS_STEPS = 8;

export const native = LabibVoice;
const info: VoiceInfo | null = (() => { try { return native?.info() ?? null; } catch { return null; } })();
export const engineInfo = info;
export const phoneEngine: PhoneEngine | null = info ? { available: info.available, memoryBytes: info.memoryBytes } : null;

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

export const models = new ModelStore(
  info?.modelsRoot ?? '/nonexistent',
  fs,
  Platform.OS === 'ios' ? { 'cohere-transcribe-2-nano': IOS_COHERE_NANO_SPEC } : {},
);
const ALL_IDS = Object.keys(VOICE_MODEL_SPECS) as VoiceModelId[];

export interface VoiceModel {
  voice: PhoneVoice;
  models: Partial<Record<VoiceModelId, ModelState>>;
  space: { free: number; total: number } | null;
  /** the computer's voice (what it can do for the phone), when asked */
  computer: VoiceStatus | null;
  /** the computer's own voice setup (its picks and the models it has), to set the phone up the same */
  setup: ComputerVoice | null;
  /** the account's spoken minutes, as the paired computer has them (`voice.allowance`); null until asked, or from a computer without them */
  allowance: VoiceAllowance | null;
  /** "same as my computer" is installing these, in this order */
  installing: VoiceModelId[];
  /** what the person said about downloading voice (core/voice/phonePack.ts) */
  consent: VoiceConsent | null;
  /** the network when last looked at */
  net: Net | null;
  /** the pack's download: running, and when it tries again by itself after a failure */
  packRun: { running: boolean; attempt: number; retryAt: number | null };
  loaded: boolean;
}

export const voiceStore = createStore<VoiceModel>({
  voice: defaultPhoneVoice(),
  models: {},
  space: null,
  computer: null,
  setup: null,
  allowance: null,
  installing: [],
  consent: null,
  net: null,
  packRun: { running: false, attempt: 0, retryAt: null },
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
    const [raw, rawConsent] = await Promise.all([AsyncStorage.getItem(KEY).catch(() => null), AsyncStorage.getItem(CONSENT_KEY).catch(() => null)]);
    const voice = parsePhoneVoice(raw, defaultPhoneVoice());
    voiceStore.set((v) => ({ ...v, voice, consent: parseConsent(rawConsent), loaded: true }));
    if (native) {
      await models.refreshAll(ALL_IDS).catch(() => undefined);
      await refreshSpace();
      watchPack();
      void resumePack();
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

export async function networkNow(): Promise<Net | null> {
  const net = native ? await native.network().catch(() => null) : null;
  voiceStore.set((v) => ({ ...v, net }));
  return net;
}

/** A model downloaded by the person's own hand: it is part of the pack again (a deleted one is left out until then). */
export function downloadModel(id: VoiceModelId): Promise<void> {
  const c = voiceStore.get().consent;
  if (c?.skip?.includes(id)) void saveConsent({ ...c, skip: c.skip.filter((x) => x !== id) });
  return models.download(id).finally(() => { void refreshSpace(); });
}
export const cancelModel = (id: VoiceModelId): void => models.cancel(id);
/** Deletes a model's files; the pack doesn't download it again by itself. Once nothing is left, the next voice use asks again. */
export async function removeModel(id: VoiceModelId): Promise<void> {
  if (engine.stt === id || engine.tts === id) await releaseEngines();
  await models.remove(id);
  await refreshSpace();
  const c = voiceStore.get().consent;
  if (!c) return;
  const left = phonePack(voiceStore.get().voice, phoneEngine).some((it) => it.id !== id && models.state(it.id).have > 0);
  await saveConsent(left ? { ...c, skip: [...new Set([...(c.skip ?? []), id])] } : null);
}

/* ---------- the phone's own voice, downloaded after install (core/voice/phonePack.ts) ---------- */

async function saveConsent(consent: VoiceConsent | null): Promise<void> {
  voiceStore.set((v) => ({ ...v, consent }));
  await (consent ? AsyncStorage.setItem(CONSENT_KEY, JSON.stringify(consent)) : AsyncStorage.removeItem(CONSENT_KEY)).catch(() => undefined);
}

/** What this phone downloads to hear and read Arabic and English by itself (less what the person deleted). */
export const currentPack = (): PackItem[] => phonePack(voiceStore.get().voice, phoneEngine, voiceStore.get().consent?.skip ?? []);
/** Every model the phone may use for its voice, deleted ones too (Settings › Voice lists them all). */
export const fullPack = (): PackItem[] => phonePack(voiceStore.get().voice, phoneEngine);
export const currentPackState = (): PackState => packState(currentPack(), (id) => voiceStore.get().models[id]);
export const isWaitingForWifi = (): boolean => waitingForWifi({ consent: voiceStore.get().consent, pack: currentPackState(), net: voiceStore.get().net });

/** Whether this voice use asks first about downloading the phone's voice (not asked yet, and something is left to download). */
export const needsSetup = (): boolean => offerSetup({ engine: phoneEngine, where: voiceStore.get().voice.where, pack: currentPackState(), consent: voiceStore.get().consent });

/** The person answered "use my computer": voice runs through it, and a voice use doesn't ask again. */
export async function chooseComputerVoice(): Promise<void> {
  await saveConsent({ choice: 'computer', at: Date.now() });
}

export type PackStart = 'started' | 'nospace' | 'nothing';

let retryTimer: ReturnType<typeof setTimeout> | null = null;
let packing: Promise<void> | null = null;

/**
 * The person said download (`mobile`: on mobile data too): remembered, then the pack downloads model after model,
 * each one resumed from what is there. Says `nospace` (and doesn't start) when it wouldn't fit.
 */
export async function downloadPack(o: { mobile?: boolean } = {}): Promise<PackStart> {
  const before = voiceStore.get().consent;
  await saveConsent({ choice: 'download', at: Date.now(), ...(o.mobile || before?.mobile ? { mobile: true } : {}), ...(before?.choice === 'download' && before.skip?.length ? { skip: before.skip } : {}) });
  await models.refreshAll(currentPack().map((x) => x.id)).catch(() => undefined);
  await refreshSpace();
  const left = currentPackState().left;
  if (left <= 0) return 'nothing';
  const free = voiceStore.get().space?.free ?? Infinity;
  if (!downloadCheck({ bytesLeft: left, free, metered: false, cellular: false }).fits) return 'nospace';
  voiceStore.set((v) => ({ ...v, packRun: { ...v.packRun, attempt: 0 } }));
  // now on Wi-Fi (or mobile data they allowed); else it waits for Wi-Fi, or for the phone to be online
  const net = await networkNow();
  if (shouldResume({ consent: voiceStore.get().consent, pack: currentPackState(), net })) void runPack();
  return 'started';
}

/** Stops the pack's download (what came is kept; it goes on from there). Not by itself again until the person says so. */
export async function pausePack(): Promise<void> {
  if (retryTimer) clearTimeout(retryTimer);
  retryTimer = null;
  const c = voiceStore.get().consent;
  // paused by hand: it waits for the person (consent back to "not asked", the files kept)
  if (c?.choice === 'download') await saveConsent(null);
  for (const it of currentPack()) models.cancel(it.id);
  voiceStore.set((v) => ({ ...v, packRun: { running: false, attempt: 0, retryAt: null } }));
}

/** Deletes every voice model on the phone; the next voice use asks again. */
export async function removeAllModels(): Promise<void> {
  await pausePack();
  await releaseEngines();
  for (const id of ALL_IDS) if (models.state(id).used > 0 || models.state(id).have > 0 || models.ready(id)) await models.remove(id).catch(() => undefined);
  await saveConsent(null);
  await refreshSpace();
}

function runPack(): Promise<void> {
  if (packing) return packing;
  if (retryTimer) clearTimeout(retryTimer);
  retryTimer = null;
  voiceStore.set((v) => ({ ...v, packRun: { ...v.packRun, running: true, retryAt: null } }));
  packing = (async () => {
    let failed: string | undefined;
    try {
      for (const it of currentPack()) {
        if (voiceStore.get().consent?.choice !== 'download') return;
        if (models.ready(it.id)) continue;
        await models.download(it.id);
        // cancelled (paused by hand): stop here
        if (!models.ready(it.id)) return;
      }
      voiceStore.set((v) => ({ ...v, packRun: { running: false, attempt: 0, retryAt: null } }));
      if (native?.detectLanguage) void ensureLid().catch(() => undefined);
    } catch (e) {
      failed = (e as { code?: string }).code ?? 'unknown';
    } finally {
      packing = null;
      voiceStore.set((v) => ({ ...v, packRun: { ...v.packRun, running: false } }));
      void refreshSpace();
    }
    if (failed !== undefined) {
      // a dropped connection: tried again by itself, waiting a little longer each time
      const attempt = voiceStore.get().packRun.attempt + 1;
      const wait = retryDelay(attempt, failed);
      voiceStore.set((v) => ({ ...v, packRun: { running: false, attempt, retryAt: wait === null ? null : Date.now() + wait } }));
      if (wait !== null) retryTimer = setTimeout(() => { retryTimer = null; void resumePack(); }, wait);
    }
  })();
  return packing;
}

/** Goes on with a stopped download when the person said download and the network allows it (Wi-Fi, or mobile data they allowed). */
export async function resumePack(): Promise<void> {
  if (!native || packing) return;
  const net = await networkNow();
  if (shouldResume({ consent: voiceStore.get().consent, pack: currentPackState(), net })) void runPack();
}

let watching = false;
/** Once: the app back in front, and every half minute while a download waits on Wi-Fi or on a retry, it looks again. */
function watchPack(): void {
  if (watching) return;
  watching = true;
  AppState.addEventListener('change', (s) => { if (s === 'active') { voiceStore.set((v) => ({ ...v, packRun: { ...v.packRun, attempt: 0 } })); void resumePack(); } });
  setInterval(() => {
    const v = voiceStore.get();
    // after its tries in a row it waits for the person, or for the app's next return to the front
    if (v.consent?.choice !== 'download' || packing || retryTimer || v.packRun.attempt > MAX_RETRIES || currentPackState().phase === 'ready') return;
    if (AppState.currentState !== 'active') return;
    void resumePack();
  }, 30_000);
}

/** The computer's own voice (it hears and reads for the phone while the phone's models aren't there). */
export async function refreshComputerVoice(): Promise<VoiceStatus | null> {
  const computer = await callComputer('voice.status', {}, { timeoutMs: 8000, background: true }).catch(() => null);
  voiceStore.set((v) => ({ ...v, computer }));
  return computer;
}

/**
 * The account's spoken minutes: Labib's server speaks, asked through the paired computer, which also knows what is
 * left. `fresh`: the computer asks the server again; otherwise what it last had. Null from a computer without them.
 */
let allowanceAt = 0;
export async function refreshAllowance(fresh = true): Promise<VoiceAllowance | null> {
  allowanceAt = Date.now();
  const allowance = await callComputer('voice.allowance', fresh ? { refresh: true } : {}, { timeoutMs: 10_000, background: true }).catch(() => null);
  voiceStore.set((v) => ({ ...v, allowance }));
  return allowance;
}

/** Whether the account can be spoken to again, from what the computer last said (asked anew at most every 30 s). */
export function canSpeakNow(): boolean {
  if (Date.now() - allowanceAt > 30_000) void refreshAllowance(false);
  const a = voiceStore.get().allowance;
  return !!a?.signedIn && !!a.allowance?.available && a.allowance.remainingSeconds > 0;
}

/** The payment page for one more hour of spoken replies (the computer asks Labib's server for it); `email`: refused until the account's email is confirmed. */
export async function voiceHourCheckout(): Promise<{ url: string } | { failed: 'email' | 'other' }> {
  try {
    return { url: (await callComputer('voice.allowance.buy', {}, { timeoutMs: 20_000 })).checkoutUrl };
  } catch (e) {
    return { failed: (e as { code?: unknown } | null)?.code === 'email_unverified' ? 'email' : 'other' };
  }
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
    cloud: computerCloud(settings.voice.cloud),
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

export type { Place, Route } from '../core/voice/speechRoute';

/** Where speech runs now (core/voice/speechRoute.ts): on the phone, else through a computer that hears, else nowhere. */
export const currentRoute = (): Route => routeFor(voiceStore.get().voice, phoneEngine, (id) => models.ready(id), voiceStore.get().computer);

/* ---------- hearing ---------- */

const engine: { stt: VoiceModelId | null; tts: VoiceModelId | null } = { stt: null, tts: null };

async function releaseEngines(): Promise<void> {
  if (!native) return;
  await native.releaseStt().catch(() => undefined);
  await native.releaseLid?.().catch(() => undefined);
  await native.releaseTts().catch(() => undefined);
  engine.stt = null;
  engine.tts = null;
}

let lidDirCached: string | null = null;
let lidReady: Promise<string | null> | null = null;

/**
 * Ensures spoken-language identification is ready without blocking STT:
 * - iOS uses built-in Apple Speech recognition (no download).
 * - Android downloads Whisper-tiny INT8 (~102 MB, sha256-checked) in background alongside Cohere Nano.
 */
export function ensureLid(): Promise<string | null> {
  if (!native || !info || !native.detectLanguage) return Promise.resolve(null);
  if (Platform.OS === 'ios') return Promise.resolve('');
  if (lidReady) return lidReady;
  const dir = `${info.modelsRoot}/${LID_DIR}`;
  lidReady = (async () => {
    const dests = LID_FILES.map((f) => `${dir}/${f.name}`);
    const stats = await native.stat(dests);
    const allPresent = LID_FILES.every((f, i) => stats[i]?.size === f.bytes);
    if (!allPresent) {
      for (let i = 0; i < LID_FILES.length; i++) {
        const f = LID_FILES[i]!;
        const dest = dests[i]!;
        if (stats[i]?.size === f.bytes) continue;
        await native.download({ id: `lid-${f.name}`, url: f.url, dest, bytes: f.bytes, sha256: f.sha256 });
      }
    }
    lidDirCached = dir;
    return dir;
  })().catch(() => {
    lidReady = null;
    return null;
  });
  return lidReady;
}

/** Creates an overlapped AR/EN spoken-language detector for the current dictation or call session. */
export function createLangDetector(): OverlappedLangDetector {
  const fallback = (): 'ar' | 'en' => (model.get().lang === 'ar' ? 'ar' : 'en');
  return new OverlappedLangDetector({
    fallback,
    detect: async (pcm) => {
      if (!native?.detectLanguage) return null;
      const fb = fallback();
      if (Platform.OS !== 'ios' && !lidDirCached) {
        void ensureLid();
        return null;
      }
      const res = await native.detectLanguage({
        ...(lidDirCached ? { dir: lidDirCached } : {}),
        pcm: toBase64Pcm(pcm),
        fallback: fb,
      });
      return res.language;
    },
  });
}

/** Loads the speech model (and the voice) now, so the first turn doesn't wait for it. */
export async function warm(o: { hear?: boolean; speak?: boolean } = { hear: true, speak: true }): Promise<void> {
  const v = voiceStore.get().voice;
  const route = currentRoute();
  if (o.hear && route.hear === 'phone' && native) {
    if (native.detectLanguage) void ensureLid();
    await native.warmStt({ engine: VOICE_STT_ENGINES[v.sttModel].engine, dir: models.dir(v.sttModel), language: hearingLanguage(v, model.get().lang) });
    engine.stt = v.sttModel;
  }
  if (o.speak && route.speak === 'phone' && native) {
    // the voice for the app's language (Kokoro for an English app once it's here), its lexicon too: the first reply
    // most likely comes in that language, and a voice loads in a second or more
    const r = readerFor(v, model.get().lang, phoneEngine, (id) => models.ready(id));
    const t = voiceTtsVoice(r.model, r.voice);
    const dir = models.dir(r.model);
    await native.warmTts({ engine: t.engine, dir, ...(t.variant ? { variant: t.variant } : {}) });
    if (t.engine === 'kokoro') await native.knownWords({ dir, ...(t.variant ? { variant: t.variant } : {}), words: ['the'] }).catch(() => undefined);
    engine.tts = r.model;
  }
  const away = (o.hear && route.hear === 'computer') || (o.speak && route.speak === 'computer');
  if (away) {
    const only = route.hear === 'computer' && route.speak === 'computer' ? {} : route.hear === 'computer' ? { only: 'speech' as const } : { only: 'voice' as const };
    await callComputer('voice.warm', only, { timeoutMs: 120_000, background: true }).catch(() => undefined);
  }
}

/**
 * The computer's own line when its cloud voice provider failed and it heard or read with its own model instead
 * (`voice.transcribe` / `voice.speak`'s `notice`, in the computer's language); null again once a reply comes without
 * one. A call shows it (platform/voiceCall.ts, core/voice/callNotice.ts).
 */
export const computerFallback = createStore<{ hear: string | null; speak: string | null }>({ hear: null, speak: null });
function fellBack(kind: 'hear' | 'speak', notice: string | undefined): void {
  computerFallback.set((s) => (s[kind] === (notice ?? null) ? s : { ...s, [kind]: notice ?? null }));
}

/** 16 kHz PCM as words, where the route says. */
export async function hear(pcm: Int16Array, timeoutMs = 60_000, detectedLang?: 'ar' | 'en'): Promise<string> {
  const v = voiceStore.get().voice;
  const route = currentRoute();
  const lang = detectedLang ?? hearingLanguage(v, model.get().lang);
  if (route.hear === 'phone' && native) {
    const { engine: e, leadMs } = VOICE_STT_ENGINES[v.sttModel];
    engine.stt = v.sttModel;
    const r = await native.transcribe({ engine: e, dir: models.dir(v.sttModel), language: lang, pcm: toBase64Pcm(pcm), ...(leadMs ? { leadMs } : {}) });
    return r.text;
  }
  if (route.hear === 'computer') {
    const r = await callComputer('voice.transcribe', { audio: toBase64Pcm(pcm), format: 'pcm16', ...(lang !== 'auto' ? { language: lang } : {}) }, { timeoutMs });
    fellBack('hear', r.notice);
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

/**
 * Kokoro's reading of a text (the desktop's `kokoroText`): numbers as words, and the words its lexicon lacks spelled
 * or split. The lexicon lives in the native module, so the words it may be asked about are found first (every
 * lookup a reading could make), asked in one call, then the text is rewritten with the answers.
 */
async function kokoroReading(dir: string, variant: string | undefined, text: string): Promise<string> {
  const asked = new Set<string>();
  kokoroText(text, (w) => { asked.add(w); return false; });
  const words = [...asked];
  const known = words.length ? await native!.knownWords({ dir, ...(variant ? { variant } : {}), words }) : [];
  const have = new Set(words.filter((_, i) => known[i]));
  return kokoroText(text, (w) => have.has(w));
}

let speakMode: 'stream' | 'wav' | 'phone' | null = null;
export const lastSpeakMode = (): 'stream' | 'wav' | 'phone' | null => speakMode;

async function makeHere(part: Part): Promise<{ clip: number; durationMs: number }> {
  speakMode = 'phone';
  const v = voiceStore.get().voice;
  // a piece in Arabic or English goes to a voice that reads it when one is downloaded (core/voice/phonePack.ts)
  const reader = readerFor(v, part.language, phoneEngine, (id) => models.ready(id));
  const ttsModel = reader.model;
  const voice = ttsModel === v.ttsModel ? part.voice ?? v.voice : reader.voice;
  const t = voiceTtsVoice(ttsModel, voice);
  const dir = models.dir(ttsModel);
  engine.tts = ttsModel;
  const base = { engine: t.engine, dir, ...(t.variant ? { variant: t.variant } : {}), speakerId: t.speakerId };
  // Nabra needs espeak-ng's phonemes, which the app doesn't carry: the computer reads it (phoneModels.ts `computer-reads`)
  if (t.engine === 'nabra') throw new Error('Nabra Saudi reads on the computer');
  if (t.engine === 'kokoro') {
    const text = await kokoroReading(dir, t.variant, part.text);
    if (!text.trim()) throw new Error('nothing to read');
    return native!.synthesize({ ...base, text, language: 'en' });
  }
  // Nabra (no espeak-ng in the app) and Supertonic aren't read on phones (core/voice/phoneModels.ts `PHONE_MODELS`)
  return native!.synthesize({ ...base, text: part.text, language: part.language, numSteps: TTS_STEPS });
}

/** A reading made on the phone as a call makes it (its language's voice), kept as a clip: the voice test's. */
export const readHere = (text: string, language: SpeechLanguage): Promise<{ clip: number; durationMs: number; ms?: number }> =>
  makeHere({ owner: 'test', text, language });

// a refusal (`voice_unavailable`: signed out, the minutes ran out, no way to the voice) comes through as it is: the
// speaker reads its code and why, and the call writes the reply on its board (core/voice/speaker.ts `unspokenWhy`)
async function makeAway(part: Part): Promise<{ clip: number; durationMs: number }> {
  speakMode = 'wav';
  // a call's reading names its bot, so the computer reads it in that bot's own voice
  const res = await callComputer('voice.speak', { text: part.text, language: part.language, format: 'wav', ...(part.live ? { live: true } : {}), ...(part.botId ? { botId: part.botId } : {}) }, { timeoutMs: part.live ? 30_000 : 60_000 });
  if (!res.audio) throw new Error('the computer sent no audio');
  fellBack('speak', res.notice);
  return native!.clipFromWav(res.audio);
}

/** Streams a live turn-by-turn clause over `voice.speak.audio` into the native PCM track on first chunk arrival. */
function streamAway(part: Part): StreamedSpeech | null {
  if (!part.live || currentRoute().speak !== 'computer' || !canStreamLiveAudio()) return null;
  const id = `sp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const buffered: { audio: string; sampleRate: number }[] = [];
  let cancelled = false;
  let piping = false;
  let rpcDone = false;
  let waitingIdle = false;
  let readySettled = false;
  let firstChunk = false;
  let stallTimer: ReturnType<typeof setTimeout> | null = null;
  let offEvent: (() => void) | null = null;
  let offAudio: (() => void) | null = null;
  let resolvePlay: (() => void) | null = null;
  let resolveReady!: (v: { streamed: true } | { streamed: false; clip: number; durationMs: number }) => void;
  let rejectReady!: (e: unknown) => void;

  const clearStall = () => {
    if (stallTimer) {
      clearTimeout(stallTimer);
      stallTimer = null;
    }
  };
  const cleanupListeners = () => {
    clearStall();
    offEvent?.();
    offEvent = null;
    offAudio?.();
    offAudio = null;
  };
  const maybeFinish = () => {
    if (cancelled) return;
    if (rpcDone && !waitingIdle && resolvePlay) {
      cleanupListeners();
      const done = resolvePlay;
      resolvePlay = null;
      done();
    }
  };
  const bumpStall = () => {
    clearStall();
    if (!resolvePlay || cancelled) return;
    stallTimer = setTimeout(() => {
      if (cancelled) return;
      waitingIdle = false;
      cleanupListeners();
      const done = resolvePlay;
      resolvePlay = null;
      done?.();
    }, 30_000);
  };

  const ready = new Promise<{ streamed: true } | { streamed: false; clip: number; durationMs: number }>((resolve, reject) => {
    resolveReady = (v) => {
      if (readySettled) return;
      readySettled = true;
      resolve(v);
    };
    rejectReady = (e) => {
      if (readySettled) return;
      readySettled = true;
      reject(e);
    };
  });

  offEvent = onComputerEvent((event, payload) => {
    if (cancelled || event !== 'voice.speak.audio') return;
    const p = payload as { stream: string; audio: string; sampleRate: number };
    if (p.stream !== id) return;
    if (!firstChunk) {
      firstChunk = true;
      speakMode = 'stream';
      resolveReady({ streamed: true });
    }
    if (piping) {
      waitingIdle = true;
      enqueueLivePcm(p.audio, p.sampleRate);
      bumpStall();
    } else {
      buffered.push({ audio: p.audio, sampleRate: p.sampleRate });
    }
  });

  void callComputer(
    'voice.speak',
    {
      text: part.text,
      language: part.language,
      format: 'wav',
      live: true,
      stream: id,
      ...(part.botId ? { botId: part.botId } : {}),
    },
    { timeoutMs: 30_000 },
  )
    .then(async (res) => {
      if (cancelled) return;
      fellBack('speak', res.notice);
      if (res.streamed) {
        rpcDone = true;
        offEvent?.();
        offEvent = null;
        if (!firstChunk) {
          rejectReady(new Error('the computer sent no audio'));
          return;
        }
        maybeFinish();
        return;
      }
      rpcDone = true;
      offEvent?.();
      offEvent = null;
      if (!res.audio) {
        rejectReady(new Error('the computer sent no audio'));
        return;
      }
      speakMode = 'wav';
      const clip = await native!.clipFromWav(res.audio);
      if (cancelled) {
        native?.dropClip(clip.clip);
        return;
      }
      resolveReady({ streamed: false, ...clip });
    })
    .catch((e) => {
      if (cancelled) return;
      rpcDone = true;
      offEvent?.();
      offEvent = null;
      if (firstChunk) {
        maybeFinish();
      } else {
        rejectReady(e);
      }
    });

  return {
    ready,
    play: (onLevel) => {
      if (cancelled) return Promise.resolve();
      return new Promise<void>((resolve) => {
        resolvePlay = resolve;
        offAudio = onLivePlayback((e) => {
          if (cancelled) return;
          if (e.state === 'start' || e.state === 'level') {
            onLevel(e.db);
            bumpStall();
            return;
          }
          if (e.state === 'idle') {
            waitingIdle = false;
            maybeFinish();
          }
        });
        piping = true;
        for (const chunk of buffered.splice(0)) {
          waitingIdle = true;
          enqueueLivePcm(chunk.audio, chunk.sampleRate);
        }
        bumpStall();
        maybeFinish();
      });
    },
    cancel: () => {
      if (cancelled) return;
      cancelled = true;
      const wasPiping = piping;
      cleanupListeners();
      if (wasPiping) flushLivePlayback();
      void callComputer('voice.speak.stop', { stream: id }, { background: true }).catch(() => undefined);
      rejectReady(new Error('cancelled'));
      if (resolvePlay) {
        const done = resolvePlay;
        resolvePlay = null;
        done();
      }
    },
  };
}

const speakerVoice: SpeakerVoice = {
  make: (part) => (currentRoute().speak === 'phone' ? makeHere(part) : makeAway(part)),
  stream: (part) => streamAway(part),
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

export type { MicPermission } from '../core/voice/speechRoute';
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

let vadReady: Promise<string> | null = null;
/**
 * Silero VAD on the phone (core/voice/phonePack.ts `VAD_FILE`): there and checked, else downloaded now (2.3 MB).
 * Resolves with its path; rejects (code `vad`) when it can't be had, offline the first time.
 */
export function ensureVad(): Promise<string> {
  if (!native || !info) return Promise.reject(Object.assign(new Error('vad'), { code: 'vad' }));
  if (Platform.OS === 'ios') return Promise.resolve('');
  if (vadReady) return vadReady;
  const dest = `${info.modelsRoot}/${VAD_FILE.dir}/${VAD_FILE.name}`;
  vadReady = (async () => {
    const [st] = await native.stat([dest]);
    if (st?.size === VAD_FILE.bytes && (await native.sha256(dest).catch(() => '')) === VAD_FILE.sha256) return dest;
    if (st && st.size >= 0) await native.remove(dest);
    await native.download({ id: 'silero-vad', url: VAD_FILE.url, dest, bytes: VAD_FILE.bytes, sha256: VAD_FILE.sha256 });
    return dest;
  })().catch((e: unknown) => {
    vadReady = null;
    throw Object.assign(new Error('vad'), { code: 'vad', cause: e });
  });
  return vadReady;
}

/** Opens the microphone (a call: echo cancelling and the loudspeaker); chunks until `closeMic`. */
export async function openMic(mode: 'call' | 'dictation', onChunk: (c: MicChunk) => void, opts?: { vad?: boolean }): Promise<() => void> {
  if (!native) throw Object.assign(new Error('no microphone'), { code: 'no-engine' });
  const withVad = opts?.vad ?? true;
  // speech is told from silence on the phone when using local turns: Silero VAD comes first (downloaded once)
  const vadPath = withVad ? await ensureVad() : undefined;
  const sub = native.addListener('onCapture', (e: CaptureEvent) => onChunk({ pcm: fromBase64Pcm(e.pcm), probs: e.probs, db: e.db }));
  try {
    await native.startCapture({ mode, vad: withVad, ...(vadPath !== undefined ? { vadPath } : {}), ...(debugWav ? { wav: debugWav } : {}) });
  } catch (e) {
    sub.remove();
    throw e;
  }
  return () => { sub.remove(); native?.stopCapture(); };
}

export const canStreamLiveAudio = (): boolean => !!native?.enqueueLivePcm;

export function enqueueLivePcm(pcmBase64: string, sampleRate: number): void {
  native?.enqueueLivePcm?.(pcmBase64, sampleRate);
}

export function flushLivePlayback(): void {
  native?.flushLivePlayback?.();
}

export function onLivePlayback(fn: (e: LivePlaybackEvent) => void): () => void {
  const sub = native?.addListener('onLivePlayback', fn);
  return () => sub?.remove();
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
  const lid = createLangDetector();
  const hearing = new Hearing(
    async (pcm) => {
      const lang = await lid.resolve(pcm);
      lid.reset();
      return hear(pcm, 60_000, lang);
    },
    (t) => { text = t; onUpdate({ text, level }); },
    { whole: !!findVoiceModel(voiceStore.get().voice.sttModel)?.hearsWhole },
  );
  hearing.accept();
  const loud = { floor: -60, level: 0 };
  const close = await openMic('dictation', (c) => {
    // frame by frame, each with its own speech probability (as the call's VadFeed hands them on)
    const frames = c.probs?.length ?? 1;
    const size = Math.floor(c.pcm.length / frames);
    for (let k = 0; k < frames; k++) {
      const slice = c.pcm.subarray(k * size, (k + 1) * size);
      const prob = c.probs ? c.probs[k]! : null;
      lid.push(slice, prob);
      hearing.push(slice, prob);
    }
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

/** Bytes of every model the phone keeps (Silero VAD's 2.3 MB aside). */
export const usedBytes = (): number => models.usedBytes(ALL_IDS);
export const totalBytes = (id: VoiceModelId): number => voiceSpecBytes(models.spec(id));
