/**
 * The speech models on the phone: the desktop's catalogue and its files (`VOICE_MODELS`, `VOICE_MODEL_SPECS`, both in
 * @appubot/protocol). The phone uses the same voice as its computer (`planFromComputer`): the same models, language and
 * voice, downloaded from the same pinned files (same sha256) into the same folders. Pure.
 */
import type { ComputerCloud } from '../voiceCloud';
import { translate, translatePlural, type Lang } from '../i18n';
import type { MessageKey } from '../strings';
import {
  VOICE_MODEL_SPECS, findVoiceModel, isSttModel, isTtsModel, sttLanguageFor, voiceFor, voiceSpecBytes,
  type VoiceModelId, type VoiceModelInfo, type VoiceSttModelId, type VoiceTtsModelId,
} from '@appubot/protocol';

/** What the phone itself knows of its speech engine (the native module's `info()`), or null where it has none. */
export interface PhoneEngine {
  /** the native module is in this build (Android) */
  available: boolean;
  memoryBytes: number;
}

/**
 * The models the phone runs: Nemotron 3.5 hears, and Kokoro reads English (core/voice/phonePack.ts). Nabra Saudi, the
 * Arabic voice, needs espeak-ng's phonemes, and espeak-ng (GPL-3.0) is not in the phone app (the owner's decision,
 * 2026-12-01, Jadawel 1171 #37): on the phone Nabra reads through the paired computer, its own voice or its cloud voice
 * (`computer-reads`), as a model the phone can't run does.
 * The phone follows the computer's `settings.voice`, so another pair picked there later is offered too; until it is
 * added here (and tried on a phone) the phone says it isn't supported on phones yet.
 */
export const PHONE_MODELS: readonly VoiceModelId[] = ['nemotron-3.5-asr', 'kokoro-en'];
/** The Saudi voices the phone offers for Arabic (Settings › Voice): Nabra Saudi, and the same voice small and fast. */
export const NABRA_MODELS = ['nabra-saudi', 'nabra-saudi-7m'] as const satisfies readonly VoiceTtsModelId[];
export const isNabra = (id: string): boolean => (NABRA_MODELS as readonly string[]).includes(id);

/** `computer-reads`: Nabra Saudi, read by the computer (no espeak-ng on the phone); `not-on-phones`: not offered here yet */
export type Unavailable = 'no-engine' | 'computer-reads' | 'not-on-phones';
export interface PhoneModel {
  info: VoiceModelInfo;
  /** the download (all its files) */
  bytes: number;
  /** why it can't run on this phone */
  unavailable?: Unavailable;
}

export function phoneModel(id: VoiceModelId, engine: PhoneEngine | null): PhoneModel {
  const info = findVoiceModel(id)!;
  const bytes = voiceSpecBytes(VOICE_MODEL_SPECS[id]);
  const unavailable: Unavailable | undefined = !engine?.available ? 'no-engine'
    : isNabra(id) ? 'computer-reads'
      : !PHONE_MODELS.includes(id) ? 'not-on-phones'
        : undefined;
  return { info, bytes, ...(unavailable ? { unavailable } : {}) };
}

/** The phone's voice (what the desktop keeps in `Settings.voice`), and where speech runs. */
export interface PhoneVoice {
  sttModel: VoiceSttModelId;
  /** what to expect: 'auto' or ISO 639-1 */
  language: string;
  ttsModel: VoiceTtsModelId;
  voice: string;
  /**
   * `auto`: on the phone once its models are downloaded, else through the paired computer (and it says so);
   * `phone`: on the phone only; `computer`: always through the computer.
   */
  where: 'auto' | 'phone' | 'computer';
  /** set up as this computer is ("same as my computer"), with its picks when that was done */
  follows?: { computerId: string; picks: string };
}

/* ---------- the same voice as the computer ---------- */

/** What the paired computer uses for voice: its `settings.voice` and the models its `voice.status` has ready. */
export interface ComputerVoice {
  computerId: string;
  name: string;
  voice: { sttModel: string; language: string; ttsModel: string; voice: string };
  ready: readonly string[];
  /** the computer's cloud voice (which provider hears, which speaks), by name only: read, never set, from the phone */
  cloud?: ComputerCloud;
}

export interface VoicePlan {
  /** the phone's picks: exactly the computer's (same models, language, voice) */
  voice: PhoneVoice;
  /** what to install on the phone: the computer's picked pair (those this phone runs) */
  install: VoiceModelId[];
  /** what the computer picked that the phone can't run yet */
  unsupported: VoiceModelId[];
}

export const picksOf = (v: ComputerVoice['voice']): string => JSON.stringify([v.sttModel, v.language, v.ttsModel, v.voice]);

/**
 * The phone set up as the computer is: its speech model, language, voice model and voice (one this build doesn't know
 * keeps the phone's), and the two to download. A model this phone can't run yet is left out (the screen says so).
 */
export function planFromComputer(c: ComputerVoice, current: PhoneVoice, engine: PhoneEngine | null): VoicePlan {
  const sttModel = isSttModel(c.voice.sttModel) ? c.voice.sttModel : current.sttModel;
  const ttsModel = isTtsModel(c.voice.ttsModel) ? c.voice.ttsModel : current.ttsModel;
  const voice: PhoneVoice = {
    sttModel, language: c.voice.language || 'auto', ttsModel, voice: voiceFor(ttsModel, c.voice.voice),
    where: current.where === 'computer' ? 'auto' : current.where,
    follows: { computerId: c.computerId, picks: picksOf(c.voice) },
  };
  const pair: VoiceModelId[] = [sttModel, ttsModel];
  return {
    voice,
    install: pair.filter((id) => !phoneModel(id, engine).unavailable),
    unsupported: pair.filter((id) => { const u = phoneModel(id, engine).unavailable; return u === 'not-on-phones' || u === 'computer-reads'; }),
  };
}

/** Where the phone stands against its computer's voice: following it, following older picks, or not following it. */
export function followState(phone: PhoneVoice, c: ComputerVoice | null): 'none' | 'same' | 'changed' | 'unfollowed' {
  if (!c) return 'none';
  if (!phone.follows || phone.follows.computerId !== c.computerId) return 'unfollowed';
  return phone.follows.picks === picksOf(c.voice) ? 'same' : 'changed';
}

/**
 * What "Same voice as <computer>" offers: `done` once the phone already uses the computer's picks (the same models,
 * language and voice, however it got them) and the models it runs are downloaded, so nothing is left to do; `changed`
 * when the computer's picks moved on from the ones the phone followed; else `offer` (the button); `none` before the
 * computer is known.
 */
export type SameVoice = 'none' | 'offer' | 'changed' | 'done';

export function sameVoice(phone: PhoneVoice, c: ComputerVoice | null, engine: PhoneEngine | null, ready: (id: VoiceModelId) => boolean): SameVoice {
  if (!c) return 'none';
  const plan = planFromComputer(c, phone, engine);
  const picks = (v: PhoneVoice) => [v.sttModel, v.language, v.ttsModel, v.voice].join('|');
  // a phone with no engine leaves something to do; a model not on phones (or Nabra, which the computer reads) is the computer's part
  const runnable = plan.install.length + plan.unsupported.length === 2;
  if (picks(plan.voice) === picks(phone) && runnable && plan.install.every(ready)) return 'done';
  return followState(phone, c) === 'changed' ? 'changed' : 'offer';
}

/** Before the computer is asked: the user's pair (Nemotron hears in any of its languages, Nabra Saudi reads). */
export function defaultPhoneVoice(): PhoneVoice {
  return { sttModel: 'nemotron-3.5-asr', language: 'auto', ttsModel: 'nabra-saudi', voice: voiceFor('nabra-saudi', undefined), where: 'auto' };
}

/** What was saved, made whole: an unknown model is the default, a voice the model hasn't got its first. */
export function parsePhoneVoice(raw: string | null, fallback: PhoneVoice): PhoneVoice {
  let d: Partial<PhoneVoice> = {};
  try { d = raw ? (JSON.parse(raw) as Partial<PhoneVoice>) : {}; } catch { d = {}; }
  const sttModel = typeof d.sttModel === 'string' && isSttModel(d.sttModel) ? d.sttModel : fallback.sttModel;
  const ttsModel = typeof d.ttsModel === 'string' && isTtsModel(d.ttsModel) ? d.ttsModel : fallback.ttsModel;
  const voice = voiceFor(ttsModel, typeof d.voice === 'string' ? d.voice : undefined);
  const language = typeof d.language === 'string' && d.language ? d.language : fallback.language;
  const where = d.where === 'phone' || d.where === 'computer' || d.where === 'auto' ? d.where : fallback.where;
  const f = d.follows;
  const follows = f && typeof f.computerId === 'string' && typeof f.picks === 'string' ? { computerId: f.computerId, picks: f.picks } : undefined;
  return { sttModel, language, ttsModel, voice, where, ...(follows ? { follows } : {}) };
}

/** The language the speech model is told to expect (the desktop's rule). */
export const hearingLanguage = (v: PhoneVoice): string => sttLanguageFor(v.sttModel, v.language);

/** A size for people: 145 MB, 1.0 GB (the desktop's `modelSize`). */
export function modelSize(bytes: number): string {
  return bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.round(bytes / 1e6)} MB`;
}

/** a download this big on mobile data asks first */
export const BIG_ON_MOBILE_BYTES = 100e6;
/** room kept free on the phone after a download */
export const SPACE_MARGIN_BYTES = 500e6;

/** Whether a download fits, and whether it asks first (mobile data). */
export function downloadCheck(o: { bytesLeft: number; free: number; metered: boolean; cellular: boolean }): { fits: boolean; askFirst: boolean } {
  return { fits: o.free >= o.bytesLeft + SPACE_MARGIN_BYTES, askFirst: (o.metered || o.cellular) && o.bytesLeft >= BIG_ON_MOBILE_BYTES };
}

/**
 * Which languages a model speaks (protocol's English `speaks`: "English", "14 languages", "About 100 languages"), in
 * the phone's language, as Settings › Voice says it on the desktop. One Labib doesn't know yet stays as it came.
 */
export function speaksWords(speaks: string, lang: Lang): string {
  if (lang === 'en') return speaks;
  const n = /^(\d+) languages$/.exec(speaks);
  if (n) return translatePlural(lang, 'vs.speaks.langs', Number(n[1]));
  if (speaks === 'About 100 languages') return translate(lang, 'vs.speaks.about100');
  const key = `vs.speaks.${speaks}` as MessageKey;
  const said = translate(lang, key);
  return said === key ? speaks : said;
}
