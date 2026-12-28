import { describe, expect, test } from 'vitest';
import { VOICE_MODEL_SPECS, voiceFileUrl, voiceModelMarker } from '@appubot/protocol';
import { VOICE_MODEL_SPECS as DESKTOP_SPECS, fileUrl as desktopFileUrl, markerOf as desktopMarker } from '../../../../../apps/desktop/src/main/core/services/voiceModels';
import { OLD_MODEL_DIRS, PHONE_HEARING, defaultPhoneVoice, downloadCheck, hearingLanguage, modelSize, parsePhoneVoice } from './phoneModels';

test('the desktop and the phone read the same files, URLs, sha256 and folders', () => {
  expect(DESKTOP_SPECS).toBe(VOICE_MODEL_SPECS);
  const spec = VOICE_MODEL_SPECS[PHONE_HEARING];
  expect(spec.dir).toBe('cohere-transcribe-2-nano-int4');
  expect(spec.files.map((f) => desktopFileUrl(spec, f))).toEqual(spec.files.map((f) => voiceFileUrl(spec, f)));
  expect(desktopMarker(spec)).toBe(voiceModelMarker(spec));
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
    expect(OLD_MODEL_DIRS as readonly string[]).not.toContain(VOICE_MODEL_SPECS[PHONE_HEARING].dir);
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
