import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { VOICE_MODEL_SPECS, voiceFileUrl, voiceSpecBytes } from '@appubot/protocol';
import type { ModelState } from './modelStore';
import { defaultPhoneVoice, type PhoneEngine } from './phoneModels';
import {
  MAX_RETRIES, VAD_FILE, netHint, offerSetup, packState, parseConsent, phonePack, retryDelay, shouldResume, waitingForWifi,
  type Net, type PackState,
} from './phonePack';

const ENGINE: PhoneEngine = { available: true, memoryBytes: 6e9, tiny: true };
const V = defaultPhoneVoice();
const WIFI: Net = { connected: true, metered: false, cellular: false, wifi: true };
const MOBILE: Net = { connected: true, metered: true, cellular: true, wifi: false };
const st = (phase: ModelState['phase'], have: number, total: number, error?: string): ModelState => ({ phase, have, total, used: have, partial: phase !== 'ready' && have > 0, ...(error ? { error } : {}) });

describe('what the phone downloads after install', () => {
  test('the one model of the picked language, and nothing on a phone without an engine', () => {
    expect(phonePack(ENGINE, V)).toEqual([{ id: 'tinyasr', bytes: voiceSpecBytes(VOICE_MODEL_SPECS.tinyasr) }]);
    expect(phonePack(ENGINE, { ...V, language: 'fr' })).toEqual([{ id: 'cohere-transcribe-2-nano', bytes: voiceSpecBytes(VOICE_MODEL_SPECS['cohere-transcribe-2-nano']) }]);
    expect(phonePack(null, V)).toEqual([]);
  });

  test('every file comes from a pinned revision and is checked by sha256', () => {
    for (const it of [...phonePack(ENGINE, V), ...phonePack(ENGINE, { ...V, language: 'fr' })]) {
      const spec = VOICE_MODEL_SPECS[it.id];
      for (const f of spec.files) {
        expect(voiceFileUrl(spec, f)).toMatch(/^https:\/\/(huggingface\.co\/[^/]+\/[^/]+\/resolve|raw\.githubusercontent\.com\/[^/]+\/[^/]+)\/[0-9a-f]{40}\//);
        expect(f.sha256).toMatch(/^[0-9a-f]{64}$/);
      }
    }
  });
});

describe('the pack as one download', () => {
  const pack = phonePack(ENGINE, V);
  const all = pack[0]!.bytes;
  test('nothing there, part of it, running, failed, done', () => {
    expect(packState(pack, () => undefined)).toMatchObject({ phase: 'none', have: 0, left: all });
    expect(packState(pack, () => st('missing', 1000, all))).toMatchObject({ phase: 'partial', have: 1000, left: all - 1000 });
    expect(packState(pack, () => st('downloading', 5, all)).phase).toBe('downloading');
    expect(packState(pack, () => st('error', 0, all, 'network'))).toMatchObject({ phase: 'error', error: 'network' });
    expect(packState(pack, () => st('ready', 1, 1))).toMatchObject({ phase: 'ready', left: 0 });
  });
});

const NONE: PackState = { phase: 'none', have: 0, total: 1.4e9, left: 1.4e9 };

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
    expect(parseConsent(JSON.stringify({ choice: 'download', at: 5, mobile: true, skip: ['kokoro-en'] }))).toEqual({ choice: 'download', at: 5, mobile: true });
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
