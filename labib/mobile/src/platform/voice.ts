/**
 * The phone's voice: it hears with its own speech model (modules/labib-voice) once that is downloaded, else through the
 * paired computer (`voice.transcribe`), and it says which; replies are read through the computer (`voice.speak`, by
 * Labib's server). Holds the phone's voice picks (Settings > Voice), the model's
 * download (core/voice/modelStore.ts over the native downloader), the one speaker that reads aloud, the microphone,
 * and dictation. The call itself is core/voice/call.ts, wired in platform/voiceCall.ts.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { speechLanguage } from '@appubot/chat-core';
import {
  SPEECH_LANGUAGES, VOICE_MODEL_SPECS,
  type SpeechLanguage, type VoiceAllowance, type VoiceModelId, type VoiceStatus,
} from '@appubot/protocol';
import { LabibVoice, type CaptureEvent, type LivePlaybackEvent, type VoiceInfo } from '../../modules/labib-voice';
import { createStore } from '../core/observable';
import { ModelStore, type ModelFs, type ModelState } from '../core/voice/modelStore';
import { LiveDictation, wordsOf, type LiveEngine } from '../core/voice/liveDictation';
import { OLD_MODEL_DIRS, defaultPhoneVoice, downloadCheck, hearingLanguage, hearsWith, parsePhoneVoice, phoneHearing, tinyLanguages, type PhoneEngine, type PhoneVoice } from '../core/voice/phoneModels';
import { computerTells, routeFor, type MicPermission, type Route } from '../core/voice/speechRoute';
import { Hearing } from '../core/voice/shared';
import { Speaker, type Part, type SpeakerVoice, type StreamedSpeech } from '../core/voice/speaker';
import { fromBase64Pcm, toBase64Pcm } from '../core/voice/pcm';
export { toBase64Pcm };
import {
  MAX_RETRIES, VAD_FILE, offerSetup, packState, parseConsent, phonePack, retryDelay, shouldResume, waitingForWifi,
  type Net, type PackItem, type PackState, type VoiceConsent,
} from '../core/voice/phonePack';
import { IOS_COHERE_NANO_SPEC, OverlappedLangDetector } from '../core/voice/langDetect';
import { AppState, Platform } from 'react-native';
import { callComputer, model, onComputerEvent } from './app';

const KEY = 'labib.voice.v1';
const CONSENT_KEY = 'labib.voice.consent.v1';

export const native = LabibVoice;
const info: VoiceInfo | null = (() => { try { return native?.info() ?? null; } catch { return null; } })();
export const engineInfo = info;
export const phoneEngine: PhoneEngine | null = info ? { available: info.available, memoryBytes: info.memoryBytes, tiny: !!info.tinyasr } : null;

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
  /** the account's spoken minutes, as the paired computer has them (`voice.allowance`); null until asked, or from a computer without them */
  allowance: VoiceAllowance | null;
  /** what models of earlier builds still take on the phone (`OLD_MODEL_DIRS`) */
  oldBytes: number;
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
  allowance: null,
  oldBytes: 0,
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
      await refreshOld();
      await refreshSpace();
      watchPack();
      void resumePack();
    }
  })();
  return loading;
}

const oldDirs = (): string[] => OLD_MODEL_DIRS.map((d) => `${info!.modelsRoot}/${d}`);
/** Looks at what models of earlier builds still take: counted with hearing, and freed by its Delete, never by themselves. */
async function refreshOld(): Promise<void> {
  if (!native || !info) return;
  const sizes = await Promise.all(oldDirs().map((d) => native!.usage(d).catch(() => 0)));
  voiceStore.set((v) => ({ ...v, oldBytes: sizes.reduce((n, x) => n + x, 0) }));
}

export async function refreshSpace(): Promise<void> {
  if (!native) return;
  const space = await native.space().catch(() => null);
  voiceStore.set((v) => ({ ...v, space }));
}

export async function setPhoneVoice(patch: Partial<PhoneVoice>): Promise<void> {
  const before = voiceStore.get().voice;
  const next = parsePhoneVoice(JSON.stringify({ ...before, ...patch }), before);
  // another language may need another model, of another size: its download waits for the person's word
  if (phoneHearing(phoneEngine, next) !== phoneHearing(phoneEngine, before) && voiceStore.get().consent?.choice === 'download') await pausePack();
  voiceStore.set((v) => ({ ...v, voice: next }));
  await AsyncStorage.setItem(KEY, JSON.stringify(next)).catch(() => undefined);
}

export async function networkNow(): Promise<Net | null> {
  const net = native ? await native.network().catch(() => null) : null;
  voiceStore.set((v) => ({ ...v, net }));
  return net;
}

/* ---------- the phone's own voice, downloaded after install (core/voice/phonePack.ts) ---------- */

async function saveConsent(consent: VoiceConsent | null): Promise<void> {
  voiceStore.set((v) => ({ ...v, consent }));
  await (consent ? AsyncStorage.setItem(CONSENT_KEY, JSON.stringify(consent)) : AsyncStorage.removeItem(CONSENT_KEY)).catch(() => undefined);
}

/** What this phone downloads to hear by itself. */
export const currentPack = (): PackItem[] => phonePack(phoneEngine, voiceStore.get().voice);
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
  await saveConsent({ choice: 'download', at: Date.now(), ...(o.mobile || before?.mobile ? { mobile: true } : {}) });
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

/** Deletes the speech model on the phone (and what earlier builds left); the next voice use asks again. */
export async function removeAllModels(): Promise<void> {
  await pausePack();
  await releaseEngines();
  for (const id of ALL_IDS) if (models.state(id).used > 0 || models.state(id).have > 0 || models.ready(id)) await models.remove(id).catch(() => undefined);
  for (const d of voiceStore.get().oldBytes > 0 ? oldDirs() : []) await native?.remove(d).catch(() => undefined);
  await refreshOld();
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

/** The computer's voice (it hears for the phone while the phone's model isn't there, and reads the replies). */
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

/* ---------- where speech runs ---------- */

export type { Place, Route } from '../core/voice/speechRoute';

/** Where speech runs now (core/voice/speechRoute.ts): on the phone, else through a computer that hears, else nowhere. */
export const currentRoute = (): Route => routeFor(voiceStore.get().voice, phoneEngine, (id) => models.ready(id), voiceStore.get().computer);

/* ---------- hearing ---------- */

async function releaseEngines(): Promise<void> {
  if (!native) return;
  await native.releaseStt().catch(() => undefined);
  await native.releaseLid?.().catch(() => undefined);
  await native.tinyRelease?.().catch(() => undefined);
}

/** the model the phone hears with now, or null (core/voice/phoneModels.ts) */
const hearingNow = (): VoiceModelId | null => hearsWith(phoneEngine, voiceStore.get().voice, (id) => models.ready(id));
const tinyDir = (): string => models.dir('tinyasr');
const tinyNow = (): string[] => tinyLanguages(voiceStore.get().voice, model.get().lang);

/** An overlapped AR/EN spoken-language detector for a dictation or a call: on an iPhone, while no language is picked; elsewhere the model that hears tells them apart. */
export function createLangDetector(): OverlappedLangDetector | null {
  if (!native?.detectLanguage || voiceStore.get().voice.language !== 'auto') return null;
  const fallback = (): 'ar' | 'en' => (model.get().lang === 'ar' ? 'ar' : 'en');
  return new OverlappedLangDetector({
    fallback,
    detect: async (pcm) => {
      if (!native?.detectLanguage) return null;
      return (await native.detectLanguage({ pcm: toBase64Pcm(pcm), fallback: fallback() })).language;
    },
  });
}

/** Loads the speech model now, so the first turn doesn't wait for it. */
export async function warm(o: { hear?: boolean; speak?: boolean } = { hear: true, speak: true }): Promise<void> {
  const v = voiceStore.get().voice;
  const route = currentRoute();
  if (o.hear && route.hear === 'phone' && native) {
    const id = hearingNow()!;
    if (id === 'tinyasr') {
      // the bigger one may still be in memory from before
      await native.releaseStt().catch(() => undefined);
      await native.tinyWarm!({ dir: tinyDir(), language: tinyNow()[0]! });
    } else await native.warmStt({ dir: models.dir(id), language: hearingLanguage(v, model.get().lang) });
  }
  const away = (o.hear && route.hear === 'computer') || (o.speak && route.speak === 'computer');
  if (away) {
    const only = route.hear === 'computer' && route.speak === 'computer' ? {} : route.hear === 'computer' ? { only: 'speech' as const } : { only: 'voice' as const };
    await callComputer('voice.warm', only, { timeoutMs: 120_000, background: true }).catch(() => undefined);
  }
}

/**
 * The computer's own line when its cloud voice provider failed: it heard with its own model, or Labib's voice read, instead
 * (`voice.transcribe` / `voice.speak`'s `notice`, in the computer's language); null again once a reply comes without
 * one. A call shows it (platform/voiceCall.ts, core/voice/callNotice.ts).
 */
export const computerFallback = createStore<{ hear: string | null; speak: string | null }>({ hear: null, speak: null });
function fellBack(kind: 'hear' | 'speak', notice: string | undefined): void {
  computerFallback.set((s) => (s[kind] === (notice ?? null) ? s : { ...s, [kind]: notice ?? null }));
}

/** 16 kHz PCM as words, where the route says. `detectedLang`: what `createLangDetector` heard. */
export async function hear(pcm: Int16Array, timeoutMs = 60_000, detectedLang?: 'ar' | 'en'): Promise<string> {
  const v = voiceStore.get().voice;
  const route = currentRoute();
  const lang = detectedLang ?? hearingLanguage(v, model.get().lang);
  if (route.hear === 'phone' && native) {
    const id = hearingNow()!;
    if (id === 'tinyasr') return wordsOf((await native.tinyHear!({ dir: tinyDir(), languages: tinyNow(), pcm: toBase64Pcm(pcm) })).words);
    return (await native.transcribe({ dir: models.dir(id), language: lang, pcm: toBase64Pcm(pcm) })).text;
  }
  if (route.hear === 'computer') {
    // a computer that tells the language by itself isn't told a guess
    const guess = !detectedLang && v.language === 'auto';
    const told = guess && computerTells(voiceStore.get().computer) ? undefined : lang;
    const r = await callComputer('voice.transcribe', { audio: toBase64Pcm(pcm), format: 'pcm16', ...(told ? { language: told } : {}) }, { timeoutMs });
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

let speakMode: 'stream' | 'wav' | null = null;
export const lastSpeakMode = (): 'stream' | 'wav' | null => speakMode;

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
  make: makeAway,
  stream: streamAway,
  play: (clip) => native?.play(clip),
  drop: (clip) => native?.dropClip(clip),
  stop: () => native?.stopPlayback(),
  duck: (on) => native?.duck(on),
  onPlayback: (fn) => {
    const sub = native?.addListener('onPlayback', fn);
    return () => sub?.remove();
  },
};

/** the one speaker of the app (a call's readings) */
export const speaker = new Speaker(speakerVoice);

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

/** TinyASR's live reading, as core/voice/liveDictation.ts drives it */
const liveEngine: LiveEngine = {
  open: (id, language) => native!.tinyOpen!({ id, dir: tinyDir(), language }),
  push: (id, pcm) => native!.tinyPush!(id, toBase64Pcm(pcm)),
  finish: (id) => native!.tinyFinish!(id),
  reread: (id) => native!.tinyReread!(id),
  close: (id) => native!.tinyClose!(id),
  tell: (pcm, languages) => native!.tinyTell!({ dir: tinyDir(), languages: [...languages], pcm: toBase64Pcm(pcm) }),
};

/**
 * Dictation into the composer: the words appear while you speak when the phone hears with TinyASR
 * (core/voice/liveDictation.ts), else phrase by phrase (the call's `Hearing`); it gives the words when you stop it.
 * `onUpdate`: the words so far and the loudness, for the composer.
 */
export async function startDictation(onUpdate: (d: Dictation) => void): Promise<{ stop: () => Promise<string>; cancel: () => void }> {
  const route = currentRoute();
  if (!route.hear) throw Object.assign(new Error('no hearing'), { code: 'voice_not_ready' });
  let text = '';
  let level = 0;
  const words = (t: string) => { text = t; onUpdate({ text, level }); };
  const live = route.hear === 'phone' && hearingNow() === 'tinyasr';
  if (live) void native?.releaseStt().catch(() => undefined); // the bigger model may still be in memory
  const takes = live ? new LiveDictation(liveEngine, tinyNow(), words) : phrases(words);
  const loud = { floor: -60, level: 0 };
  const close = await openMic('dictation', (c) => {
    takes.push(c.pcm, c.probs);
    const x = Math.max(0, Math.min(1, (c.db - loud.floor - 6) / 30));
    loud.floor = c.db < loud.floor ? c.db : Math.min(-25, loud.floor + 0.08);
    level = x * x;
    onUpdate({ text, level });
  }, { vad: !live }).catch((e: unknown) => { takes.cancel(); throw e; });
  let done = false;
  return {
    stop: async () => {
      if (done) return text;
      done = true;
      close();
      endAudioSession();
      return takes.finish();
    },
    cancel: () => { if (!done) { done = true; close(); endAudioSession(); takes.cancel(); } },
  };
}

/** Dictation phrase by phrase: through the computer, or with the phone's bigger model. */
function phrases(onText: (t: string) => void): { push(pcm: Int16Array, probs: number[] | null): void; finish(): Promise<string>; cancel(): void } {
  const lid = createLangDetector();
  const hearing = new Hearing(async (pcm) => {
    const lang = await lid?.resolve(pcm);
    lid?.reset();
    return hear(pcm, 60_000, lang);
  }, onText);
  hearing.accept();
  return {
    push: (pcm, probs) => {
      // frame by frame, each with its own speech probability (as the call's VadFeed hands them on)
      const frames = probs?.length ?? 1;
      const size = Math.floor(pcm.length / frames);
      for (let k = 0; k < frames; k++) {
        const slice = pcm.subarray(k * size, (k + 1) * size);
        const prob = probs ? probs[k]! : null;
        lid?.push(slice, prob);
        hearing.push(slice, prob);
      }
    },
    finish: async () => (await hearing.finish()).text,
    cancel: () => undefined,
  };
}

/** Bytes of the speech model on the phone and of what earlier builds left (Silero VAD's 2.3 MB aside). */
export const usedBytes = (): number => models.usedBytes(ALL_IDS) + voiceStore.get().oldBytes;
