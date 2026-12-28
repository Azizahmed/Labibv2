import { z } from 'zod';

/*
 * LABIB: the speech model that hears you, on the computer and on the phone: Cohere Transcribe 2 Nano, alone (the owner,
 * 2026-12-09). Nobody sees or picks it by name. It runs with sherpa-onnx (CPU only), downloaded once on first use into
 * `<dataDir>/voice-models`; its files are `VOICE_MODEL_SPECS` (`voiceModelFiles.ts`). AppuBot's other models, the ones
 * that heard and the ones that read aloud, are gone (2026-12-28): Labib's server reads replies aloud
 * (`voice.allowance`). A second hearing model would be a second id here, with its files there.
 */

export const VOICE_STT_MODEL_IDS = ['cohere-transcribe-2-nano'] as const;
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
  // Measured 2026-12-09 on a Ryzen AI 9 HX 370 (4 threads, sherpa-onnx 2.0.3): it loads in 2 s and hears 100 FLEURS
  // Arabic sentences (18 minutes) at 0.054x real time, 10.2% of words wrong before any spelling is evened out (1.7% of
  // letters). Its 14 languages, Arabic first: Arabic is what it is here for
  { id: 'cohere-transcribe-2-nano', name: 'Cohere Transcribe 2 Nano', bytes: 687_670_229, languages: ['ar', 'en', 'de', 'el', 'es', 'fr', 'it', 'ja', 'ko', 'nl', 'pl', 'pt', 'vi', 'zh'], credit: { by: 'Cohere Labs', license: 'Apache 2.0', url: 'https://huggingface.co/CohereLabs/cohere-transcribe-2.0-nano', note: 'Converted to ONNX (int4) by whisperian, laid out for sherpa-onnx by Sporer and choppli' } },
];
export const voiceModelInfo = (id: VoiceModelId): VoiceModelInfo => VOICE_MODELS.find((m) => m.id === id)!;
/** a model this build knows, or undefined (another version's) */
export const findVoiceModel = (id: string): VoiceModelInfo | undefined => VOICE_MODELS.find((m) => m.id === id);

/** The language a speech model is told to expect: one it takes, else the app's own (`ui`), else its first ('auto' for a model this build doesn't know). */
export function sttLanguageFor(model: VoiceModelId | string, language: string | undefined, ui?: string): string {
  const m = findVoiceModel(model);
  if (!m) return 'auto';
  const code = (l: string | undefined) => (l ?? '').trim().toLowerCase().split(/[-_]/)[0]!;
  return [code(language), code(ui)].find((c) => m.languages.includes(c)) ?? m.languages[0]!;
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
