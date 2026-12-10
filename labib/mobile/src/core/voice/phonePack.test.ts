import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { VOICE_MODEL_SPECS, voiceFileUrl, voiceSpecBytes, type VoiceModelId } from '@appubot/protocol';
import type { ModelState } from './modelStore';
import { defaultPhoneVoice, type PhoneEngine, type PhoneVoice } from './phoneModels';
import {
  MAX_RETRIES, VAD_FILE, netHint, offerSetup, packState, parseConsent, phonePack, readerFor, retryDelay, shouldResume, waitingForWifi,
  type Net, type PackState,
} from './phonePack';
import { VOICE_OFFER_BEFORE as BEFORE } from '@appubot/protocol'; // the models people picked from before the offer (items 76, 77), still in the code

const ENGINE: PhoneEngine = { available: true, memoryBytes: 6e9, offer: BEFORE };
const WIFI: Net = { connected: true, metered: false, cellular: false, wifi: true };
const MOBILE: Net = { connected: true, metered: true, cellular: true, wifi: false };
const V = defaultPhoneVoice(BEFORE);
const st = (phase: ModelState['phase'], have: number, total: number, error?: string): ModelState => ({ phase, have, total, used: have, partial: phase !== 'ready' && have > 0, ...(error ? { error } : {}) });

/** Kokoro as the phone's own voice (English): the voice the phone itself can read with */
const K: PhoneVoice = { ...V, ttsModel: 'kokoro-en', voice: 'af_heart' };

describe('what the phone downloads after install', () => {
  test('the default pack only hears (Nemotron): Nabra Saudi reads on the computer, Arabic and English, so no Kokoro either', () => {
    const pack = phonePack(V, ENGINE);
    expect(pack.map((x) => [x.id, x.role])).toEqual([['nemotron-3.5-asr', 'hearing']]);
    expect(pack.reduce((n, x) => n + x.bytes, 0)).toBe(voiceSpecBytes(VOICE_MODEL_SPECS['nemotron-3.5-asr']));
  });

  test('every file comes from a pinned Hugging Face revision (or a pinned npm version) and is checked by sha256', () => {
    for (const it of phonePack(K, ENGINE)) {
      const spec = VOICE_MODEL_SPECS[it.id];
      for (const f of spec.files) {
        expect(voiceFileUrl(spec, f)).toMatch(/^https:\/\/(huggingface\.co\/[^/]+\/[^/]+\/resolve\/[0-9a-f]{40}\/|cdn\.jsdelivr\.net\/npm\/[^/]+@\d)/);
        expect(f.sha256).toMatch(/^[0-9a-f]{64}$/);
      }
    }
  });

  test('no Nabra model, and so no espeak-ng data, is ever downloaded to the phone (#37)', () => {
    for (const ttsModel of ['nabra-saudi', 'nabra-saudi-7m', 'kokoro-en'] as const) {
      const ids = phonePack({ ...V, ttsModel, voice: ttsModel === 'kokoro-en' ? 'af_heart' : 'af_msa' }, ENGINE).map((x) => x.id);
      expect(ids.some((id) => id.startsWith('nabra'))).toBe(false);
    }
  });

  test('Kokoro as the voice reads English on the phone; there is no Arabic reader to add', () => {
    expect(phonePack(K, ENGINE).map((x) => [x.id, x.role])).toEqual([['nemotron-3.5-asr', 'hearing'], ['kokoro-en', 'voice']]);
  });

  test('a model the phone can\'t run is left out; no engine, nothing', () => {
    expect(phonePack(V, null)).toEqual([]);
    // Supertonic (not on phones yet) as the computer's voice: the computer reads
    expect(phonePack({ ...V, ttsModel: 'supertonic-3', voice: 'F1' }, ENGINE).map((x) => x.id)).toEqual(['nemotron-3.5-asr']);
  });

  test('a model the person deleted is not downloaded again by itself', () => {
    expect(phonePack(K, ENGINE, ['kokoro-en']).map((x) => x.id)).toEqual(['nemotron-3.5-asr']);
  });
});

describe('each piece is read in a voice for its language', () => {
  const ready = (ids: VoiceModelId[]) => (id: VoiceModelId) => ids.includes(id);
  test('English goes to Kokoro once it is downloaded, Arabic stays with Nabra', () => {
    expect(readerFor(V, 'en', ENGINE, ready(['nabra-saudi', 'kokoro-en']))).toEqual({ model: 'kokoro-en', voice: 'af_heart' });
    expect(readerFor(V, 'ar', ENGINE, ready(['nabra-saudi', 'kokoro-en']))).toEqual({ model: 'nabra-saudi', voice: 'af_msa' });
  });
  test('without Kokoro, Nabra reads the English too (as the desktop does)', () => {
    expect(readerFor(V, 'en', ENGINE, ready(['nabra-saudi']))).toEqual({ model: 'nabra-saudi', voice: 'af_msa' });
  });
  test('a language neither reader is for stays with the main voice', () => {
    expect(readerFor(V, 'fr', ENGINE, ready(['nabra-saudi', 'kokoro-en']))).toEqual({ model: 'nabra-saudi', voice: 'af_msa' });
  });
});

describe('the pack as one download', () => {
  const pack = phonePack(K, ENGINE);
  const [a, b] = pack.map((x) => x.bytes) as [number, number];
  test('nothing there, part of it, running, failed, done', () => {
    expect(packState(pack, () => undefined)).toMatchObject({ phase: 'none', have: 0, left: a + b, core: false });
    const partial = packState(pack, (id) => (id === 'nemotron-3.5-asr' ? st('ready', a, a) : id === 'kokoro-en' ? st('missing', 1000, b) : undefined));
    expect(partial).toMatchObject({ phase: 'partial', have: a + 1000, left: b - 1000, core: false });
    expect(packState(pack, (id) => (id === 'kokoro-en' ? st('downloading', 5, b) : undefined)).phase).toBe('downloading');
    expect(packState(pack, (id) => (id === 'kokoro-en' ? st('error', 0, b, 'network') : undefined))).toMatchObject({ phase: 'error', error: 'network' });
    expect(packState(pack, (id) => st('ready', 1, 1))).toMatchObject({ phase: 'ready', left: 0, core: true });
  });
});

const NONE: PackState = { phase: 'none', have: 0, total: 1.4e9, left: 1.4e9, core: false };

describe('asking first', () => {
  test('the first voice use asks; an answer is remembered', () => {
    expect(offerSetup({ engine: ENGINE, where: 'auto', pack: NONE, consent: null })).toBe(true);
    expect(offerSetup({ engine: ENGINE, where: 'auto', pack: NONE, consent: { choice: 'computer', at: 1 } })).toBe(false);
    expect(offerSetup({ engine: ENGINE, where: 'auto', pack: NONE, consent: { choice: 'download', at: 1 } })).toBe(false);
  });
  test('not when there is nothing to download, no engine, or speech always runs on the computer', () => {
    expect(offerSetup({ engine: ENGINE, where: 'auto', pack: { ...NONE, phase: 'ready', left: 0 }, consent: null })).toBe(false);
    expect(offerSetup({ engine: null, where: 'auto', pack: NONE, consent: null })).toBe(false);
    expect(offerSetup({ engine: ENGINE, where: 'computer', pack: NONE, consent: null })).toBe(false);
  });
  test('what was saved is read back whole, and junk is no answer', () => {
    expect(parseConsent(JSON.stringify({ choice: 'download', at: 5, mobile: true, skip: ['kokoro-en', 'nope'] }))).toEqual({ choice: 'download', at: 5, mobile: true, skip: ['kokoro-en'] });
    expect(parseConsent('{"choice":"maybe"}')).toBeNull();
    expect(parseConsent('not json')).toBeNull();
    expect(parseConsent(null)).toBeNull();
  });
  test('the network in words', () => {
    expect(netHint(WIFI)).toBe('wifi');
    expect(netHint(MOBILE)).toBe('mobile');
    expect(netHint({ ...WIFI, connected: false })).toBe('offline');
    expect(netHint(null)).toBe('unknown');
  });
});

describe('going on by itself', () => {
  const yes = { choice: 'download' as const, at: 1 };
  const partial: PackState = { ...NONE, phase: 'partial', have: 1e8, left: 1.3e9 };
  test('on Wi-Fi once the person said download; on mobile data only when they allowed it', () => {
    expect(shouldResume({ consent: yes, pack: partial, net: WIFI })).toBe(true);
    expect(shouldResume({ consent: yes, pack: partial, net: MOBILE })).toBe(false);
    expect(waitingForWifi({ consent: yes, pack: partial, net: MOBILE })).toBe(true);
    expect(shouldResume({ consent: { ...yes, mobile: true }, pack: partial, net: MOBILE })).toBe(true);
    expect(waitingForWifi({ consent: { ...yes, mobile: true }, pack: partial, net: MOBILE })).toBe(false);
  });
  test('never without the person\'s word, offline, while it runs, once done, or after an error waiting won\'t fix', () => {
    expect(shouldResume({ consent: null, pack: partial, net: WIFI })).toBe(false);
    expect(shouldResume({ consent: { choice: 'computer', at: 1 }, pack: partial, net: WIFI })).toBe(false);
    expect(shouldResume({ consent: yes, pack: partial, net: { ...WIFI, connected: false } })).toBe(false);
    expect(shouldResume({ consent: yes, pack: { ...partial, phase: 'downloading' }, net: WIFI })).toBe(false);
    expect(shouldResume({ consent: yes, pack: { ...partial, phase: 'ready', left: 0 }, net: WIFI })).toBe(false);
    expect(shouldResume({ consent: yes, pack: { ...partial, phase: 'error', error: 'nospace' }, net: WIFI })).toBe(false);
    expect(shouldResume({ consent: yes, pack: { ...partial, phase: 'error', error: 'network' }, net: WIFI })).toBe(true);
  });
  test('a dropped connection is tried again, a little later each time, then it waits for the person', () => {
    expect([1, 2, 3, 4, 5].map((n) => retryDelay(n, 'network'))).toEqual([5_000, 15_000, 45_000, 120_000, 120_000]);
    expect(retryDelay(MAX_RETRIES + 1, 'network')).toBeNull();
    expect(retryDelay(1, 'checksum')).toBeNull();
    expect(retryDelay(1, 'nospace')).toBeNull();
  });
});

describe('Silero VAD downloads too', () => {
  test('the pinned file is the desktop\'s own silero_vad_v5.onnx, byte for byte', () => {
    const desktop = readFileSync(join(__dirname, '../../../../../apps/desktop/src/renderer/src/features/voice/silero_vad_v5.onnx'));
    expect(desktop.length).toBe(VAD_FILE.bytes);
    expect(createHash('sha256').update(desktop).digest('hex')).toBe(VAD_FILE.sha256);
    expect(VAD_FILE.url).toMatch(/^https:\/\/raw\.githubusercontent\.com\/snakers4\/silero-vad\/[0-9a-f]{40}\//);
  });
});
