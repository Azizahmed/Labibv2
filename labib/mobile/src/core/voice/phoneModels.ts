/**
 * The speech model on the phone: the one model people hear with (`VOICE_MODELS`, Cohere Transcribe 2 Nano; nobody picks
 * it or sees it named), from the desktop's own pinned files (`VOICE_MODEL_SPECS`, both in @appubot/protocol). The phone
 * has no voice of its own: Labib's server speaks, asked through the paired computer (`voice.speak`). Pure.
 */
import { DEFAULT_VOICE_STT_MODEL, sttLanguageFor, type VoiceModelId } from '@appubot/protocol';

/** What the phone itself knows of its speech engine (the native module's `info()`), or null where it has none. */
export interface PhoneEngine {
  /** the native module is in this build */
  available: boolean;
  memoryBytes: number;
}

/** the model the phone hears with */
export const PHONE_HEARING: VoiceModelId = DEFAULT_VOICE_STT_MODEL;

/**
 * Folders of the models earlier builds downloaded and Labib no longer has. They are never deleted by themselves: their
 * size counts in Settings › Voice, and its Delete takes them too.
 */
export const OLD_MODEL_DIRS = ['nemotron-3.5-asr-1120ms-int8', 'kokoro-1.0-en', 'nabra-saudi-82m', 'nabra-saudi-7m'] as const;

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

/** The language the speech model is told to expect (the desktop's rule): unpicked, it takes Labib's (`ui`), as it can't find it itself. */
export const hearingLanguage = (v: PhoneVoice, ui?: string): string => sttLanguageFor(PHONE_HEARING, v.language, ui);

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
