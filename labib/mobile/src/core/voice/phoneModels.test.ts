import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { VOICE_MODEL_SPECS, VOICE_STT_MODEL_IDS, voiceFileUrl, voiceModelMarker } from '@appubot/protocol';
import { VOICE_MODEL_SPECS as DESKTOP_SPECS, fileUrl as desktopFileUrl, markerOf as desktopMarker } from '../../../../../apps/desktop/src/main/core/services/voiceModels';
import { OLD_MODEL_DIRS, defaultPhoneVoice, downloadCheck, hearingLanguage, hearsWith, modelSize, parsePhoneVoice, phoneHearing, tinyLanguages, type PhoneEngine } from './phoneModels';

test('the desktop and the phone read the same files, URLs, sha256 and folders', () => {
  expect(DESKTOP_SPECS).toBe(VOICE_MODEL_SPECS);
  expect(VOICE_STT_MODEL_IDS.map((id) => VOICE_MODEL_SPECS[id].dir)).toEqual(['tinyasr-ar-en', 'cohere-transcribe-2-nano-int4']);
  for (const id of VOICE_STT_MODEL_IDS) {
    const spec = VOICE_MODEL_SPECS[id];
    expect(spec.files.map((f) => desktopFileUrl(spec, f))).toEqual(spec.files.map((f) => voiceFileUrl(spec, f)));
    expect(desktopMarker(spec)).toBe(voiceModelMarker(spec));
  }
});

test('Android reads the model’s files by the names they are downloaded under', () => {
  const kotlin = readFileSync(join(__dirname, '../../../modules/labib-voice/android/src/main/java/sa/labib/voice/Tiny.kt'), 'utf8');
  const named = [...kotlin.matchAll(/"([\w-]+\.(?:tzf|onnx|bin))"/g)].map((m) => `${m[1]}.gz`);
  expect(named.sort()).toEqual(VOICE_MODEL_SPECS.tinyasr.files.map((f) => f.name).sort());
});

describe('which model hears', () => {
  const ANDROID: PhoneEngine = { available: true, memoryBytes: 6e9, tiny: true };
  const v = (language: string) => ({ ...defaultPhoneVoice(), language });
  const has = (...ids: string[]) => (id: string) => ids.includes(id);

  test('the language decides: TinyASR for Arabic and English, the other model for the rest, and for all on an iPhone', () => {
    expect(['auto', 'ar', 'en', 'fr'].map((l) => phoneHearing(ANDROID, v(l)))).toEqual(['tinyasr', 'tinyasr', 'tinyasr', 'cohere-transcribe-2-nano']);
    expect(['auto', 'ar', 'fr'].map((l) => phoneHearing({ ...ANDROID, tiny: false }, v(l)))).toEqual(Array(3).fill('cohere-transcribe-2-nano'));
  });

  test('the model an earlier build downloaded hears until the new one is here', () => {
    expect(hearsWith(ANDROID, v('auto'), has('cohere-transcribe-2-nano'))).toBe('cohere-transcribe-2-nano');
    expect(hearsWith(ANDROID, v('auto'), has('cohere-transcribe-2-nano', 'tinyasr'))).toBe('tinyasr');
    expect(hearsWith(ANDROID, v('fr'), has('tinyasr'))).toBeNull();
    expect(hearsWith(ANDROID, v('auto'), has())).toBeNull();
    expect(hearsWith(null, v('auto'), has('tinyasr'))).toBeNull();
  });

  test('TinyASR tells Arabic and English apart, Labib’s own language first; a picked one is the only one', () => {
    expect(tinyLanguages(v('auto'), 'ar')).toEqual(['ar', 'en']);
    expect(tinyLanguages(v('auto'), 'en')).toEqual(['en', 'ar']);
    expect(tinyLanguages(v('en'), 'ar')).toEqual(['en']);
  });
});

describe('the phone’s voice', () => {
  test('what was saved comes back whole, and junk is the default', () => {
    expect(parsePhoneVoice('{"language":"en","where":"phone"}', defaultPhoneVoice())).toEqual({ language: 'en', where: 'phone' });
    for (const junk of ['not json', 'null', '{"language":5,"where":"moon"}', null]) expect(parsePhoneVoice(junk, defaultPhoneVoice())).toEqual(defaultPhoneVoice());
  });

  test('models and voices picked in an earlier build are left out, the rest is kept', () => {
    const old = '{"sttModel":"nemotron-3.5-asr","language":"ar","ttsModel":"kokoro-en","voice":"af_heart","where":"computer","follows":{"computerId":"pc_1","picks":"[]"}}';
    expect(parsePhoneVoice(old, defaultPhoneVoice())).toEqual({ language: 'ar', where: 'computer' });
  });

  test('unpicked, hearing is told Labib’s own language; picked, that one', () => {
    expect(hearingLanguage(defaultPhoneVoice(), 'ar')).toBe('ar');
    expect(hearingLanguage(defaultPhoneVoice(), 'en')).toBe('en');
    expect(hearingLanguage({ ...defaultPhoneVoice(), language: 'fr' }, 'ar')).toBe('fr');
  });

  test('the folders of earlier builds’ models never name the one in use', () => {
    for (const id of VOICE_STT_MODEL_IDS) expect(OLD_MODEL_DIRS as readonly string[]).not.toContain(VOICE_MODEL_SPECS[id].dir);
  });

  test('sizes for people', () => {
    expect(modelSize(682_215_474)).toBe('682 MB');
    expect(modelSize(2_888_052_036)).toBe('2.9 GB');
  });
});

describe('before a download', () => {
  test('it has to fit, with room to spare', () => {
    expect(downloadCheck({ bytesLeft: 682e6, free: 1e9, metered: false, cellular: false }).fits).toBe(false);
    expect(downloadCheck({ bytesLeft: 682e6, free: 2e9, metered: false, cellular: false }).fits).toBe(true);
  });

  test('a big one on mobile data asks first; a small one doesn’t', () => {
    expect(downloadCheck({ bytesLeft: 682e6, free: 9e9, metered: true, cellular: true }).askFirst).toBe(true);
    expect(downloadCheck({ bytesLeft: 5e6, free: 9e9, metered: true, cellular: true }).askFirst).toBe(false);
    expect(downloadCheck({ bytesLeft: 682e6, free: 9e9, metered: false, cellular: false }).askFirst).toBe(false);
  });
});
