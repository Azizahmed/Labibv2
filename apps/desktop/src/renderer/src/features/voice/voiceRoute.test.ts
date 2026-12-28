import { describe, expect, it } from 'vitest';
import { DEFAULT_VOICE_STT_MODEL, type VoiceModelStatus, type VoiceStatus } from '@appubot/protocol';
import { HERE, macReadiness, readsFromAfar, voiceRouteFor } from './voiceRoute';

const model = (id: string, kind: 'stt' | 'tts', phase: VoiceModelStatus['phase']): VoiceModelStatus =>
  ({ id, kind, name: id, bytes: 100, phase }) as VoiceModelStatus;
const mac = (stt: VoiceModelStatus['phase'] = 'ready', tts: VoiceModelStatus['phase'] = 'ready'): VoiceStatus =>
  ({ supported: true, models: [model(DEFAULT_VOICE_STT_MODEL, 'stt', stt), model('supertonic-3', 'tts', tts)] }) as VoiceStatus;
/** an AppuBot computer: it hears nothing, and reads aloud once its voice is downloaded */
const cloud = (tts: VoiceModelStatus['phase'] | null): VoiceStatus =>
  ({ supported: false, ...(tts ? { speaks: true, models: [model('supertonic-3', 'tts', tts)] } : { models: [] }) }) as VoiceStatus;

describe('where voice runs', () => {
  it('this Mac’s own bots: both halves here, as always', () => {
    expect(voiceRouteFor({ remote: false, screen: mac(), mac: null })).toEqual(HERE);
    // a computer that can't run speech offers no voice
    expect(voiceRouteFor({ remote: false, screen: { supported: false, models: [] } as unknown as VoiceStatus, mac: null }).hear).toBeNull();
    expect(voiceRouteFor({ remote: false, screen: null, mac: null }).hear).toBeNull();
  });

  it('a Labib computer on screen: this Mac hears, and that computer reads where it says it can', () => {
    expect(voiceRouteFor({ remote: true, screen: cloud('ready'), mac: mac() })).toEqual({ hear: 'mac', speak: 'screen' });
    // a computer that doesn't say so: this Mac reads too
    expect(voiceRouteFor({ remote: true, screen: cloud(null), mac: mac() })).toEqual({ hear: 'mac', speak: 'mac' });
  });

  it('no voice there until this Mac’s own is known, or when this Mac has none', () => {
    expect(voiceRouteFor({ remote: true, screen: cloud('ready'), mac: null }).hear).toBeNull();
    expect(voiceRouteFor({ remote: true, screen: cloud('ready'), mac: { supported: false, models: [] } as unknown as VoiceStatus }).hear).toBeNull();
  });

  it('a remote computer that hears does both itself', () => {
    expect(voiceRouteFor({ remote: true, screen: mac(), mac: mac() })).toEqual(HERE);
  });

  it('knows a reply read by the other computer from one read here', () => {
    expect(readsFromAfar(HERE)).toBe(false);
    expect(readsFromAfar({ hear: 'mac', speak: 'mac' })).toBe(false);
    expect(readsFromAfar({ hear: 'mac', speak: 'screen' })).toBe(true);
  });

  it('this Mac needs its speech model, and never a voice', () => {
    expect(macReadiness(HERE, mac(), null)).toBeNull();
    // LABIB: Labib's server speaks, so there is no voice to download
    expect(macReadiness({ hear: 'mac', speak: 'screen' }, mac('ready', 'missing'), null)).toEqual({ state: 'ready' });
    expect(macReadiness({ hear: 'mac', speak: 'mac' }, mac('ready', 'missing'), null)).toEqual({ state: 'ready' });
    expect(macReadiness({ hear: 'mac', speak: 'screen' }, mac('missing'), null)).toEqual({ state: 'missing' });
  });
});
