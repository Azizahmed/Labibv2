/**
 * The speech model on the phone, by the language picked, as on the desktop (`hearingModel`): TinyASR for Arabic and
 * English, Cohere Transcribe 2 Nano for the others, and for all of them on an iPhone, which has no TinyASR yet. Nobody
 * picks a model or sees it named. Their files are the desktop's own pinned ones (`VOICE_MODEL_SPECS`, in
 * @appubot/protocol). The phone has no voice of its own: Labib's server speaks, asked through the paired computer
 * (`voice.speak`). Pure.
 */
import { hearingModel, sttLanguageFor, voiceModelInfo, type VoiceModelId } from '@appubot/protocol';

/** What the phone itself knows of its speech engine (the native module's `info()`), or null where it has none. */
export interface PhoneEngine {
  /** the native module is in this build */
  available: boolean;
  memoryBytes: number;
  /** TinyASR runs in this build */
  tiny: boolean;
}

const NANO: VoiceModelId = 'cohere-transcribe-2-nano';

/** the model this phone hears the picked language with */
export const phoneHearing = (engine: PhoneEngine | null, v: PhoneVoice): VoiceModelId => (engine?.tiny ? hearingModel(v.language) : NANO);

/** The model it hears with now: that one once it is downloaded, meanwhile the one an earlier build downloaded; null when neither is here. */
export function hearsWith(engine: PhoneEngine | null, v: PhoneVoice, ready: (id: VoiceModelId) => boolean): VoiceModelId | null {
  if (!engine?.available) return null;
  const wanted = phoneHearing(engine, v);
  return ready(wanted) ? wanted : ready(NANO) ? NANO : null;
}

/**
 * Folders of the models earlier builds downloaded and Labib no longer has. They are never deleted by themselves: their
 * size counts in Settings › Voice, and its Delete takes them too.
 */
export const OLD_MODEL_DIRS = ['nemotron-3.5-asr-1120ms-int8', 'kokoro-1.0-en', 'nabra-saudi-82m', 'nabra-saudi-7m', 'whisper-tiny-lid'] as const;

/** The phone's voice: the language to expect, and where hearing runs. */
export interface PhoneVoice {
  /** 'auto' or ISO 639-1 */
  language: string;
  /**
   * `auto`: on the phone once its model is downloaded, else through the paired computer (and it says so);
   * `phone`: on the phone only; `computer`: always through the computer.
   */
  where: 'auto' | 'phone' | 'computer';
}

export const defaultPhoneVoice = (): PhoneVoice => ({ language: 'auto', where: 'auto' });

/** What was saved, made whole. Models and voices picked in an earlier build are left out: nothing chooses them any more. */
export function parsePhoneVoice(raw: string | null, fallback: PhoneVoice): PhoneVoice {
  let d: Partial<PhoneVoice> = {};
  try { d = (raw ? (JSON.parse(raw) as Partial<PhoneVoice> | null) : null) ?? {}; } catch { d = {}; }
  return {
    language: typeof d.language === 'string' && d.language ? d.language : fallback.language,
    where: d.where === 'phone' || d.where === 'computer' || d.where === 'auto' ? d.where : fallback.where,
  };
}

/** The language a model that can't find it itself is told to expect (the desktop's rule): unpicked, Labib's own (`ui`). */
export const hearingLanguage = (v: PhoneVoice, ui?: string): string => sttLanguageFor(NANO, v.language, ui);

/** The languages TinyASR chooses from, the likeliest first: the picked one alone, else all of its own, Labib's (`ui`) first. */
export function tinyLanguages(v: PhoneVoice, ui?: string): string[] {
  const all = voiceModelInfo('tinyasr').languages;
  if (all.includes(v.language)) return [v.language];
  const first = sttLanguageFor('tinyasr', ui);
  return [first, ...all.filter((l) => l !== first)];
}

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
