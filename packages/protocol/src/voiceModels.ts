import { z } from 'zod';

/*
 * LABIB: the speech models that hear you. TinyASR is the one people get (the owner, 2026-12-30): Arabic and English, 70 MB
 * together, and it tells the two apart by itself. It runs anywhere Node does (WebAssembly, `@labib/dictation`), so a cloud
 * computer hears too. Cohere Transcribe 2 Nano, the only one before, is for the other languages someone picks in
 * Settings › Voice (sherpa-onnx, CPU only). Nobody sees or picks a model by name: the language decides (`hearingModel`).
 * Their files are `VOICE_MODEL_SPECS` (`voiceModelFiles.ts`), kept in `<dataDir>/voice-models`. AppuBot's other models are
 * gone (2026-12-28): Labib's server reads replies aloud (`voice.allowance`).
 */

export const VOICE_STT_MODEL_IDS = ['tinyasr', 'cohere-transcribe-2-nano'] as const;
export const VoiceSttModelId = z.enum(VOICE_STT_MODEL_IDS);
export type VoiceSttModelId = z.infer<typeof VoiceSttModelId>;
export const VoiceModelId = VoiceSttModelId;
export type VoiceModelId = VoiceSttModelId;
export const DEFAULT_VOICE_STT_MODEL: VoiceSttModelId = VOICE_STT_MODEL_IDS[0];

/** LABIB: what of voice is offered. `providers`: a person's own speech providers by API key hear and speak (off: Labib's server speaks). */
export interface VoiceOffer { providers: boolean }
export const VOICE_OFFER: VoiceOffer = { providers: false };
export const isSttModel = (id: string): id is VoiceSttModelId => (VOICE_STT_MODEL_IDS as readonly string[]).includes(id);

/** The languages a reply is read in (ISO 639-1); what `voice.speak` takes as a reading's language. */
export const SPEECH_LANGUAGES = ['ar', 'bg', 'cs', 'da', 'de', 'el', 'en', 'es', 'et', 'fi', 'fr', 'hi', 'hr', 'hu', 'id', 'it', 'ja', 'ko', 'lt', 'lv', 'nl', 'pl', 'pt', 'ro', 'ru', 'sk', 'sl', 'sv', 'tr', 'uk', 'vi'] as const;
export const SpeechLanguage = z.enum(SPEECH_LANGUAGES);
export type SpeechLanguage = z.infer<typeof SpeechLanguage>;

/** A voice by its name, a plain string on the wire: whoever reads (Labib's server, a provider) knows its own. */
export const SpeechVoice = z.string().min(1).max(40);
export type SpeechVoice = z.infer<typeof SpeechVoice>;

export interface VoiceModelInfo {
  id: VoiceModelId;
  /** the product name, not translated */
  name: string;
  /** the download size of all its files */
  bytes: number;
  /** the languages it hears (ISO 639-1), its first the one for anybody whose language it doesn't take: it must be told which */
  languages: readonly string[];
  /** who made it and its license, credited in the list of credits; `url`: its model card */
  credit: { by: string; license: string; url: string; note?: string };
}

export const VOICE_MODELS: readonly VoiceModelInfo[] = [
  // Measured 2026-12-30 on the same computer as the one below, on one thread: formal Arabic 4.7% of words wrong, Saudi
  // television 26.3%, English 6.7% (Nano: 3.8, 30.9 and 3.5), in about a quarter of Nano's memory
  { id: 'tinyasr', name: 'TinyASR', bytes: 70_504_015, languages: ['ar', 'en'], credit: { by: 'Telegram Messenger', license: 'Apache 2.0', url: 'https://huggingface.co/TelegramMessenger/TinyASR', note: 'With Silero VAD (MIT)' } },
  // Measured 2026-12-09 on a Ryzen AI 9 HX 370 (4 threads, sherpa-onnx 2.0.3): it loads in 2 s and hears 100 FLEURS
  // Arabic sentences (18 minutes) at 0.054x real time, 10.2% of words wrong before any spelling is evened out (1.7% of
  // letters). Its 14 languages, Arabic first: Arabic is what it is here for
  { id: 'cohere-transcribe-2-nano', name: 'Cohere Transcribe 2 Nano', bytes: 687_670_229, languages: ['ar', 'en', 'de', 'el', 'es', 'fr', 'it', 'ja', 'ko', 'nl', 'pl', 'pt', 'vi', 'zh'], credit: { by: 'Cohere Labs', license: 'Apache 2.0', url: 'https://huggingface.co/CohereLabs/cohere-transcribe-2.0-nano', note: 'Converted to ONNX (int4) by whisperian, laid out for sherpa-onnx by Sporer and choppli' } },
];
/** LABIB: every language some model here hears (ISO 639-1), Arabic first */
export const HEARD_LANGUAGES: readonly string[] = [...new Set(VOICE_MODELS.flatMap((m) => m.languages))];
export const voiceModelInfo = (id: VoiceModelId): VoiceModelInfo => VOICE_MODELS.find((m) => m.id === id)!;
/** a model this build knows, or undefined (another version's) */
export const findVoiceModel = (id: string): VoiceModelInfo | undefined => VOICE_MODELS.find((m) => m.id === id);

const languageCode = (l: string | undefined): string => (l ?? '').trim().toLowerCase().split(/[-_]/)[0]!;

/** LABIB: the model that hears the language picked in Settings › Voice: the default one, unless only another takes it. */
export function hearingModel(language: string | undefined): VoiceSttModelId {
  const code = languageCode(language);
  return VOICE_MODELS.find((m) => m.languages.includes(code))?.id ?? DEFAULT_VOICE_STT_MODEL;
}

/** LABIB: whether that model takes that language ('ar-SA' is 'ar'; nothing picked is none) */
export const hearsLanguage = (model: VoiceModelId, language: string | undefined): boolean => voiceModelInfo(model).languages.includes(languageCode(language));

/** The language a speech model is told to expect: one it takes, else the app's own (`ui`), else its first ('auto' for a model this build doesn't know). */
export function sttLanguageFor(model: VoiceModelId | string, language: string | undefined, ui?: string): string {
  const m = findVoiceModel(model);
  if (!m) return 'auto';
  return [languageCode(language), languageCode(ui)].find((c) => m.languages.includes(c)) ?? m.languages[0]!;
}

/**
 * Settings saved by an older version, or by one that knew models this one doesn't: a hearing model it doesn't know is
 * the default one. LABIB: the voice model and its voice (`ttsModel`, `voice`) went with the local voices; the settings'
 * own shape leaves them out.
 */
export function tidyVoiceSettings(raw: unknown): unknown {
  if (!raw || typeof raw !== 'object') return raw;
  const v = { ...(raw as Record<string, unknown>) };
  if (typeof v.sttModel === 'string' && !isSttModel(v.sttModel)) delete v.sttModel;
  return v;
}
