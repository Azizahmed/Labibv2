import { describe, expect, it } from 'vitest';
import { SettingsSchema } from './entities';
import { VOICE_MODEL_SPECS, voiceFileUrl, voiceSpecBytes } from './voiceModelFiles';
import { DEFAULT_VOICE_STT_MODEL, findVoiceModel, sttLanguageFor, tidyVoiceSettings, VOICE_MODELS, VOICE_STT_MODEL_IDS, voiceModelInfo } from './voiceModels';

// LABIB: one hearing model, and no local voice (AppuBot's other models are gone)
describe('the voice model catalog', () => {
  it('describes every model once, in order, the first the default, each with a credit', () => {
    expect(VOICE_MODELS.map((m) => m.id)).toEqual([...VOICE_STT_MODEL_IDS]);
    expect(DEFAULT_VOICE_STT_MODEL).toBe('cohere-transcribe-2-nano');
    for (const m of VOICE_MODELS) expect(m.credit.by && m.credit.license && m.credit.url.startsWith('https://')).toBeTruthy();
    expect(findVoiceModel('whisper-turbo')).toBeUndefined();
  });

  it('says the size of the files it downloads, each from a pinned revision', () => {
    for (const spec of Object.values(VOICE_MODEL_SPECS)) {
      expect(voiceSpecBytes(spec)).toBe(voiceModelInfo(spec.id).bytes);
      for (const f of spec.files) expect(voiceFileUrl(spec, f)).toMatch(/^https:\/\/huggingface\.co\/[^ ]+\/resolve\/[0-9a-f]{40}\/[^ ]+$/);
    }
  });
});

describe('sttLanguageFor', () => {
  it('tells the model a language it takes: yours, else the app’s, else Arabic', () => {
    const nano = DEFAULT_VOICE_STT_MODEL;
    expect(sttLanguageFor(nano, 'de')).toBe('de');
    expect(sttLanguageFor(nano, 'en-US')).toBe('en');
    expect(sttLanguageFor(nano, 'auto', 'en')).toBe('en');
    expect(sttLanguageFor(nano, undefined, 'ar-SA')).toBe('ar');
    expect(sttLanguageFor(nano, 'auto')).toBe('ar');
    expect(sttLanguageFor(nano, 'hi', 'en')).toBe('en');
    expect(sttLanguageFor('some-future-model', 'de')).toBe('auto');
  });
});

describe('saved voice settings', () => {
  it('starts a new install on the default model', () => {
    expect(SettingsSchema.parse({}).voice).toEqual({ sttModel: 'cohere-transcribe-2-nano', language: 'auto', telegramVoiceReplies: true });
  });

  it('falls back quietly from a model that is gone, or one it doesn’t know, and keeps the rest', () => {
    for (const sttModel of ['indicconformer-hi', 'whisper-turbo', 'some-future-model']) {
      const old = SettingsSchema.parse({ voice: tidyVoiceSettings({ sttModel, language: 'en', ttsModel: 'kokoro-en', voice: 'af_heart', telegramVoiceReplies: false }) });
      expect(old.voice).toEqual({ sttModel: 'cohere-transcribe-2-nano', language: 'en', telegramVoiceReplies: false });
    }
  });
});
