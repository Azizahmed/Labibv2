/**
 * Why a reply wasn't spoken, in one line, and the allowance as numbers people read. Plain TypeScript with no window:
 * the main process words `voice_unavailable` with it in the computer's language, the window and the phone in theirs.
 */
import { VOICE_SPEECH_AR, VOICE_SPEECH_EN } from './strings';

/** `signed_out`: no Labib account on this computer; `allowance`: the minutes are used up; `unreachable`: no way to Labib's server; `off`: speech isn't set up there; `failed`: anything else */
export type VoiceSpeechWhy = 'signed_out' | 'allowance' | 'unreachable' | 'off' | 'failed';
export const VOICE_SPEECH_WHYS: readonly VoiceSpeechWhy[] = ['signed_out', 'allowance', 'unreachable', 'off', 'failed'];

const table = (lang: string): Record<string, string> => (lang === 'ar' ? VOICE_SPEECH_AR : VOICE_SPEECH_EN);

/** "Your voice minutes are used up." */
export function voiceSpeechWhy(lang: string, why: VoiceSpeechWhy): string {
  const t = table(lang);
  return t[`labib.speech.why.${why}`] ?? t['labib.speech.why.failed']!;
}

/** the call board's short notice: why, and that the reply is written there */
export function voiceSpeechNotice(lang: string, why: VoiceSpeechWhy): string {
  return table(lang)['labib.speech.board.notice']!.replace('{why}', voiceSpeechWhy(lang, why));
}

/** what a `voice_unavailable` error carries (`data.why`), read safely from whatever came over the wire */
export function speechWhyOf(data: unknown): VoiceSpeechWhy {
  const why = (data as { why?: unknown } | null | undefined)?.why;
  return VOICE_SPEECH_WHYS.includes(why as VoiceSpeechWhy) ? (why as VoiceSpeechWhy) : 'failed';
}

/** minutes for people: whole ones rounded down ("14"), the last one by its seconds ("0:40") */
export function speechMinutes(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return s >= 60 || s === 0 ? String(Math.floor(s / 60)) : `0:${String(s).padStart(2, '0')}`;
}

/** a price for people: "SAR 10", «10 ر.س» (halalas in; another currency as its code) */
export function speechPrice(lang: string, price: { amount: number; currency: string }): string {
  const n = price.amount / 100;
  const shown = Number.isInteger(n) ? String(n) : n.toFixed(2);
  return price.currency === 'SAR' ? table(lang)['labib.speech.price.sar']!.replace('{n}', shown) : `${price.currency} ${shown}`;
}

/** Settings › Voice's titles in English: the page says them in the interface's language, and its search lands on them */
export const HEARING_TITLE = 'Hearing';
export const SPOKEN_LANGUAGE_TITLE = 'The language you speak';
export const SPOKEN_REPLIES_TITLE = 'Spoken replies';
