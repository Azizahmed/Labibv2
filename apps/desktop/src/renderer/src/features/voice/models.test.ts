import { describe, expect, it } from 'vitest';
import { VOICE_MODELS, type Settings, type VoiceModelStatus, type VoiceStatus } from '@appubot/protocol';
import { clock, downloadProgress, heardLanguage, heardLanguages, modelSize, neededModels, readiness } from './models';

const tiny = VOICE_MODELS[0]!;
const status = (patch: Partial<VoiceModelStatus> = {}): VoiceStatus => ({
  supported: true,
  busy: { stt: false, tts: false },
  models: [{ id: tiny.id, kind: 'stt', name: tiny.name, bytes: tiny.bytes, phase: 'missing', progress: null, message: null, ...patch }],
});
const settings = { voice: { sttModel: 'tinyasr', language: 'auto', telegramVoiceReplies: true } } as Pick<Settings, 'voice'>;

describe('voice models', () => {
  it('needs only the hearing model people get', () => {
    expect(neededModels(status(), settings).map((m) => m.id)).toEqual(['tinyasr']);
    expect(neededModels(null, settings)).toEqual([]);
  });

  // LABIB: TinyASR for Arabic and English, the Nano for the languages only it takes
  it('goes by the language spoken, and offers only what that computer hears', () => {
    const both = { ...status(), models: VOICE_MODELS.map((m) => ({ id: m.id, kind: 'stt' as const, name: m.name, bytes: m.bytes, phase: 'missing' as const, progress: null, message: null })) };
    const speaking = (language: string) => ({ voice: { ...settings.voice, language } });
    expect(neededModels(both, speaking('en')).map((m) => m.id)).toEqual(['tinyasr']);
    expect(neededModels(both, speaking('fr')).map((m) => m.id)).toEqual(['cohere-transcribe-2-nano']);
    expect(heardLanguage(speaking('fr').voice, 'ar')).toBe('fr');
    expect(heardLanguage(speaking('auto').voice, 'en')).toBe('en');
    expect(heardLanguages(status())).toEqual(['ar', 'en']); // a cloud computer
    expect(heardLanguages(both)).toHaveLength(14);
  });

  // LABIB: a computer that wasn't updated yet still lists its old models, and hears with the one its settings name
  it('goes by the settings of a computer from before', () => {
    const old = { supported: true, busy: { stt: false, tts: false }, models: [
      { id: 'parakeet-tdt-0.6b-v3', kind: 'stt', name: 'Parakeet v3', bytes: 100, phase: 'ready', progress: null, message: null },
      { id: 'supertonic-3', kind: 'tts', name: 'Supertonic 3', bytes: 100, phase: 'missing', progress: null, message: null },
    ] } as unknown as VoiceStatus;
    const its = { voice: { ...settings.voice, sttModel: 'parakeet-tdt-0.6b-v3' } } as unknown as Pick<Settings, 'voice'>;
    expect(neededModels(old, its).map((m) => m.id)).toEqual(['parakeet-tdt-0.6b-v3']);
    expect(readiness(old, its)).toEqual({ state: 'ready' });
  });

  it('tells whether what voice needs is there', () => {
    expect(readiness(null, settings).state).toBe('unsupported');
    expect(readiness({ ...status(), supported: false, reason: 'No' }, settings)).toEqual({ state: 'unsupported', message: 'No' });
    expect(readiness(status(), settings).state).toBe('missing');
    expect(readiness(status({ phase: 'ready' }), settings).state).toBe('ready');
    expect(readiness(status({ phase: 'error', message: 'Offline' }), settings)).toEqual({ state: 'error', message: 'Offline' });
    expect(readiness(status({ phase: 'downloading', progress: 0.5 }), settings)).toEqual({ state: 'downloading', progress: 0.5 });
  });

  it('says how far a download is, and nothing when there is none', () => {
    expect(downloadProgress(status({ phase: 'downloading', progress: 0.25 }).models)).toBe(0.25);
    expect(downloadProgress(status().models)).toBeNull();
  });

  it('formats sizes and lengths', () => {
    expect(modelSize(145_296_838)).toBe('145 MB');
    expect(modelSize(1_036_613_791)).toBe('1.0 GB');
    expect(clock(0)).toBe('0:00');
    expect(clock(72_400)).toBe('1:12');
  });
});
