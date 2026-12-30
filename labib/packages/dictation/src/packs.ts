/**
 * (`VOICE_MODEL_SPECS.tinyasr` in @appubot/protocol has the same files for the computer and the phone; a test compares them.)
 * The files live dictation downloads, once: TinyASR's Arabic and English models and the voice detector it needs
 * (Apache 2.0 and MIT). Each comes from one fixed commit of TinyASR's repository and is checked by its sha256.
 * raw.githubusercontent.com is the one outside address both the desktop window and the web version may already read.
 */
export interface PackFile { name: string; url: string; /** as downloaded (gzip) */ bytes: number; sha256: string }
export interface Pack { file: PackFile; /** the code the model is given */ code: string }

const COMMIT = 'c2e03f26442ab2e4b9e14c3919a85eede2f86d84';
const at = (name: string): string => `https://raw.githubusercontent.com/dkaraush/tinyasr/${COMMIT}/models/${name}`;

export const VAD_FILE: PackFile = { name: 'silero_vad.onnx', url: at('silero_vad.onnx.gz'), bytes: 1_936_861, sha256: '4f4fd094f7d05a852d037c5c190c91fd2c0b87047f4f788da63ad7322e7fbc13' };

/** LABIB: language detector for auto Arabic/English meeting transcription (same sha256 as VOICE_MODEL_SPECS.tinyasr). */
export const LID_FILE: PackFile = { name: 'tinylid.bin', url: at('tinylid.bin.gz'), bytes: 3_878_012, sha256: '3c5a84e8ef21c8245f07a9fe1f3ea2c0bf1366b2a2db7ecc26668d491ecf8e79' };

const PACKS: Record<string, Pack> = {
  ar: { code: 'ar', file: { name: 'ar.tzf', url: at('ar.tzf.gz'), bytes: 31_288_207, sha256: '5fe1ead077de58c3ad899b9ca8f25bf64797872ca8f8a380d41a8ed927e8cbb4' } },
  // of the two models with English, the one that heard it better here (2026-12-30: 6.7% of words wrong, the other 8.8%)
  en: { code: 'en', file: { name: 'en-ru-uk.tzf', url: at('en-ru-uk.tzf.gz'), bytes: 33_400_935, sha256: '5215d4e6c90b9c119f1267862d83833ba5b6ea9c28c5df4ebefe4265e26f2f53' } },
};

/** The languages heard live (ISO 639-1). The others are heard as before, once the person is done. */
export const LIVE_LANGUAGES: readonly string[] = Object.keys(PACKS);

export const packFor = (language: string): Pack | undefined => (Object.hasOwn(PACKS, language) ? PACKS[language] : undefined);

/** what a language downloads the first time */
export const packBytes = (language: string): number => { const p = packFor(language); return p ? p.file.bytes + VAD_FILE.bytes : 0; };
