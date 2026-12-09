import { describe, expect, test } from 'vitest';
import { VOICE_MODELS, VOICE_MODEL_SPECS, voiceFileUrl, voiceModelMarker } from '@appubot/protocol';
import { VOICE_MODEL_SPECS as DESKTOP_SPECS, fileUrl as desktopFileUrl, markerOf as desktopMarker } from '../../../../../apps/desktop/src/main/core/services/voiceModels';
import {
  PHONE_MODELS, defaultPhoneVoice, hearingLanguage, downloadCheck, followState, modelSize, parsePhoneVoice, phoneModel, planFromComputer, sameVoice, speaksWords, type ComputerVoice, type PhoneEngine,
} from './phoneModels';
import { VOICE_OFFER_BEFORE as BEFORE } from '@appubot/protocol'; // the models people picked from before the offer (items 76, 77), still in the code

const ENGINE: PhoneEngine = { available: true, memoryBytes: 6e9, offer: BEFORE };
/** this computer's voice as the user set it up (~/.config/Labib/settings.json, 2026-11-29) */
const COMPUTER: ComputerVoice = {
  computerId: 'pc_1', name: 'Aziz’s Mac',
  voice: { sttModel: 'nemotron-3.5-asr', language: 'auto', ttsModel: 'nabra-saudi', voice: 'af_msa' },
  ready: ['nemotron-3.5-asr', 'nabra-saudi', 'supertonic-3', 'kokoro-en'],
};

describe('the manifest is shared, not copied', () => {
  test('the desktop and the phone read the same files, URLs, sha256 and folders', () => {
    expect(DESKTOP_SPECS).toBe(VOICE_MODEL_SPECS);
    const spec = VOICE_MODEL_SPECS['nemotron-3.5-asr'];
    expect(spec.dir).toBe('nemotron-3.5-asr-1120ms-int8');
    expect(spec.files.map((f) => desktopFileUrl(spec, f))).toEqual(spec.files.map((f) => voiceFileUrl(spec, f)));
    expect(desktopMarker(spec)).toBe(voiceModelMarker(spec));
  });

  test('Nabra brings its espeak-ng data in its own folder', () => {
    const nabra = VOICE_MODEL_SPECS['nabra-saudi'];
    expect(nabra.dir).toBe('nabra-saudi-82m');
    const names = nabra.files.map((f) => f.name);
    for (const n of ['phontab', 'phonindex', 'phondata', 'intonations', 'ar_dict', 'en_dict', 'lang/sem/ar']) expect(names).toContain(`piper-phonemize/espeak-ng-data/${n}`);
    for (const f of nabra.files) expect(f.sha256).toMatch(/^[0-9a-f]{64}$/);
    // the small one too, in a folder of its own, with the same voice pack and symbols
    const small = VOICE_MODEL_SPECS['nabra-saudi-7m'];
    expect(small.dir).toBe('nabra-saudi-7m');
    expect(small.files.filter((f) => f.name.startsWith('piper-phonemize/'))).toEqual(nabra.files.filter((f) => f.name.startsWith('piper-phonemize/')));
    for (const n of ['voices.bin', 'tokens.txt']) expect(small.files.find((f) => f.name === n)).toEqual(nabra.files.find((f) => f.name === n));
  });
});

describe('the phone runs the computer’s pair', () => {
  test('Nemotron hears and Kokoro reads English here; Nabra reads on the computer (no espeak-ng, #37); the rest is not on phones yet', () => {
    // before the offer (ENGINE carries it); what people get now is the next group of tests
    expect(phoneModel('nemotron-3.5-asr', ENGINE).unavailable).toBeUndefined();
    expect(phoneModel('kokoro-en', ENGINE).unavailable).toBeUndefined();
    expect(phoneModel('nabra-saudi', ENGINE).unavailable).toBe('computer-reads');
    expect(phoneModel('nabra-saudi-7m', ENGINE).unavailable).toBe('computer-reads');
    expect(phoneModel('supertonic-3', ENGINE).unavailable).toBe('not-on-phones');
    expect(phoneModel('cohere-transcribe', ENGINE).unavailable).toBe('not-on-phones');
  });

  test('without the native engine nothing runs here', () => {
    expect(phoneModel('nemotron-3.5-asr', null).unavailable).toBe('no-engine');
    expect(phoneModel('nabra-saudi', null).unavailable).toBe('no-engine');
  });

  test('sizes are the manifest’s', () => {
    expect(phoneModel('nemotron-3.5-asr', ENGINE).bytes).toBe(682_215_474);
    expect(modelSize(682_215_474)).toBe('682 MB');
    expect(modelSize(2_888_052_036)).toBe('2.9 GB');
  });
});

// items 76 and 77: one hearing model nobody picks; Labib's server speaks, asked through the computer
describe('what people get on the phone', () => {
  const NOW: PhoneEngine = { available: true, memoryBytes: 6e9 };

  test('the phone runs the one hearing model, and no voice of its own', () => {
    expect(PHONE_MODELS).toEqual(['cohere-transcribe-2-nano']);
    expect(phoneModel('cohere-transcribe-2-nano', NOW).unavailable).toBeUndefined();
    for (const voice of ['kokoro-en', 'nabra-saudi', 'nabra-saudi-7m', 'supertonic-3'] as const) expect(phoneModel(voice, NOW).unavailable).toBe('computer-reads');
    for (const older of ['nemotron-3.5-asr', 'cohere-transcribe', 'whisper-turbo'] as const) expect(phoneModel(older, NOW).unavailable).toBe('not-on-phones');
  });

  test('it hears with that model whatever was saved or the computer names, and keeps the computer’s language', () => {
    expect(defaultPhoneVoice().sttModel).toBe('cohere-transcribe-2-nano');
    expect(parsePhoneVoice('{"sttModel":"nemotron-3.5-asr","language":"en"}', defaultPhoneVoice())).toMatchObject({ sttModel: 'cohere-transcribe-2-nano', language: 'en' });
    const plan = planFromComputer({ ...COMPUTER, voice: { ...COMPUTER.voice, sttModel: 'parakeet-unified-en', language: 'ar' } }, defaultPhoneVoice(), NOW);
    expect(plan.voice).toMatchObject({ sttModel: 'cohere-transcribe-2-nano', language: 'ar' });
    expect(plan.install).toEqual(['cohere-transcribe-2-nano']);
  });

  test('unpicked, hearing is told Labib’s own language; picked, that one', () => {
    expect(hearingLanguage(defaultPhoneVoice(), 'ar')).toBe('ar');
    expect(hearingLanguage(defaultPhoneVoice(), 'en')).toBe('en');
    expect(hearingLanguage({ ...defaultPhoneVoice(), language: 'fr' }, 'ar')).toBe('fr');
  });
});

describe('same as my computer', () => {
  test('the phone takes the computer’s models, language and voice, and installs only its pair', () => {
    const plan = planFromComputer(COMPUTER, defaultPhoneVoice(BEFORE), ENGINE);
    expect(plan.voice).toMatchObject({ sttModel: 'nemotron-3.5-asr', language: 'auto', ttsModel: 'nabra-saudi', voice: 'af_msa', follows: { computerId: 'pc_1' } });
    // Nabra Saudi is the computer's part: it reads for the phone
    expect(plan.install).toEqual(['nemotron-3.5-asr']);
    expect(plan.unsupported).toEqual(['nabra-saudi']);
  });

  test('Nabra Saudi small and fast picked on the computer comes to the phone too', () => {
    const plan = planFromComputer({ ...COMPUTER, voice: { ...COMPUTER.voice, ttsModel: 'nabra-saudi-7m' } }, defaultPhoneVoice(BEFORE), ENGINE);
    expect(plan.voice).toMatchObject({ ttsModel: 'nabra-saudi-7m', voice: 'af_msa' });
    expect(plan.install).toEqual(['nemotron-3.5-asr']);
    expect(plan.unsupported).toEqual(['nabra-saudi-7m']);
  });

  test('a pair picked later on the computer is followed, and one the phone can’t run is named', () => {
    const plan = planFromComputer({ ...COMPUTER, voice: { sttModel: 'parakeet-unified-en', language: 'en', ttsModel: 'nabra-saudi', voice: 'af_msa' } }, defaultPhoneVoice(BEFORE), ENGINE);
    expect(plan.voice.sttModel).toBe('parakeet-unified-en');
    expect(plan.install).toEqual([]);
    expect(plan.unsupported).toEqual(['parakeet-unified-en', 'nabra-saudi']);
  });

  test('a model this build doesn’t know keeps the phone’s', () => {
    const plan = planFromComputer({ ...COMPUTER, voice: { ...COMPUTER.voice, sttModel: 'future-asr' } }, defaultPhoneVoice(BEFORE), ENGINE);
    expect(plan.voice.sttModel).toBe('nemotron-3.5-asr');
  });

  test('the phone notices when the computer’s picks change', () => {
    const phone = planFromComputer(COMPUTER, defaultPhoneVoice(BEFORE), ENGINE).voice;
    expect(followState(phone, COMPUTER)).toBe('same');
    expect(followState(phone, { ...COMPUTER, voice: { ...COMPUTER.voice, language: 'ar' } })).toBe('changed');
    expect(followState(defaultPhoneVoice(BEFORE), COMPUTER)).toBe('unfollowed');
    expect(followState(phone, { ...COMPUTER, computerId: 'pc_2' })).toBe('unfollowed');
    expect(followState(phone, null)).toBe('none');
  });

  test('what was saved comes back whole', () => {
    const phone = planFromComputer(COMPUTER, defaultPhoneVoice(BEFORE), ENGINE).voice;
    expect(parsePhoneVoice(JSON.stringify(phone), defaultPhoneVoice(BEFORE), BEFORE)).toEqual(phone);
    expect(parsePhoneVoice('{"sttModel":"nope","voice":"zz"}', defaultPhoneVoice(BEFORE), BEFORE)).toEqual(defaultPhoneVoice(BEFORE));
    expect(parsePhoneVoice('not json', defaultPhoneVoice(BEFORE), BEFORE)).toEqual(defaultPhoneVoice(BEFORE));
  });
});

describe('nothing left to do', () => {
  const both = (id: string) => id === 'nemotron-3.5-asr' || id === 'nabra-saudi';
  const onlyStt = (id: string) => id === 'nemotron-3.5-asr';

  test('the computer’s picks with both models downloaded: done, even when they were downloaded one by one', () => {
    // the phone's own defaults are the computer's pair; it never pressed "Use the same voice"
    expect(defaultPhoneVoice(BEFORE).follows).toBeUndefined();
    expect(sameVoice(defaultPhoneVoice(BEFORE), COMPUTER, ENGINE, both)).toBe('done');
    expect(sameVoice(planFromComputer(COMPUTER, defaultPhoneVoice(BEFORE), ENGINE).voice, COMPUTER, ENGINE, both)).toBe('done');
  });

  test('a model still to download: the button; Nabra is never one (the computer reads it)', () => {
    expect(sameVoice(defaultPhoneVoice(BEFORE), COMPUTER, ENGINE, onlyStt)).toBe('done');
    expect(sameVoice(defaultPhoneVoice(BEFORE), COMPUTER, ENGINE, () => false)).toBe('offer');
    expect(sameVoice(planFromComputer(COMPUTER, defaultPhoneVoice(BEFORE), ENGINE).voice, COMPUTER, ENGINE, () => false)).toBe('offer');
  });

  test('another language or voice on the phone: the button', () => {
    expect(sameVoice({ ...defaultPhoneVoice(BEFORE), language: 'en' }, COMPUTER, ENGINE, both)).toBe('offer');
    expect(sameVoice(defaultPhoneVoice(BEFORE), { ...COMPUTER, voice: { ...COMPUTER.voice, language: 'ar' } }, ENGINE, both)).toBe('offer');
  });

  test('the computer’s picks change after the phone followed them: the update, then done again', () => {
    const followed = planFromComputer(COMPUTER, defaultPhoneVoice(BEFORE), ENGINE).voice;
    const changed: ComputerVoice = { ...COMPUTER, voice: { ...COMPUTER.voice, language: 'ar' } };
    expect(sameVoice(followed, changed, ENGINE, both)).toBe('changed');
    expect(sameVoice(planFromComputer(changed, followed, ENGINE).voice, changed, ENGINE, both)).toBe('done');
  });

  test('a phone that can’t run the pair is never done; before the computer is known, nothing shows', () => {
    expect(sameVoice(defaultPhoneVoice(BEFORE), COMPUTER, null, both)).toBe('offer');
    expect(sameVoice(defaultPhoneVoice(BEFORE), null, ENGINE, both)).toBe('none');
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

describe('which languages a model speaks, on Settings › Voice', () => {
  test('reads in Arabic in an Arabic phone, with its plurals and Latin digits', () => {
    expect(speaksWords('English', 'ar')).toBe('الإنجليزية');
    expect(speaksWords('Arabic (Saudi)', 'ar')).toBe('العربية (السعودية)');
    expect(speaksWords('28 languages', 'ar')).toBe('28 لغة');
    expect(speaksWords('5 languages', 'ar')).toBe('5 لغات');
    expect(speaksWords('About 100 languages', 'ar')).toBe('نحو 100 لغة');
    for (const m of VOICE_MODELS) expect(speaksWords(m.speaks, 'ar'), m.id).toMatch(/[\u0600-\u06FF]/);
  });
  test('stays as protocol says it in English, and a language Labib doesn\u2019t know yet stays as it came', () => {
    expect(speaksWords('28 languages', 'en')).toBe('28 languages');
    expect(speaksWords('Klingon', 'ar')).toBe('Klingon');
  });
});
