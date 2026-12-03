import { describe, expect, test } from 'vitest';
import type { VoiceModelId, VoiceStatus } from '@appubot/protocol';
import { defaultPhoneVoice, type PhoneEngine } from './phoneModels';
import { computerHears, computerSpeaks, readyToHear, routeFor, type MicPermission, type Route } from './speechRoute';

const ENGINE: PhoneEngine = { available: true, memoryBytes: 6e9 };
/** a voice the phone reads with itself (Kokoro, English): Nabra Saudi, the default, reads on the computer (#37) */
const PHONE = { ...defaultPhoneVoice(), ttsModel: 'kokoro-en' as const, voice: 'af_heart' };
const NABRA = defaultPhoneVoice();
const none = () => false;
const both = (id: VoiceModelId) => id === 'nemotron-3.5-asr' || id === 'kokoro-en';

const model = (id: string, kind: 'stt' | 'tts', phase: 'ready' | 'missing') => ({ id, kind, name: id, bytes: 1, phase, progress: null, message: null }) as VoiceStatus['models'][number];
/** a computer that runs the models, with these downloaded */
const computer = (o: { supported?: boolean; speaks?: boolean; stt?: boolean; tts?: boolean } = {}): VoiceStatus => ({
  supported: o.supported ?? true,
  ...(o.speaks ? { speaks: true } : {}),
  models: [model('nemotron-3.5-asr', 'stt', o.stt === false ? 'missing' : 'ready'), model('nabra-saudi', 'tts', o.tts === false ? 'missing' : 'ready')],
  busy: { stt: false, tts: false },
});

describe('where speech runs', () => {
  test('on the phone once both its models are there', () => {
    expect(routeFor(PHONE, ENGINE, both, computer())).toEqual({ hear: 'phone', speak: 'phone' });
  });

  test('Nabra Saudi (no espeak-ng in the app) reads on the computer while the phone hears; no download is asked for', () => {
    const heard = (id: VoiceModelId) => id === 'nemotron-3.5-asr';
    expect(routeFor(NABRA, ENGINE, heard, computer())).toEqual({ hear: 'phone', speak: 'computer', why: 'unavailable' });
    // before the hearing model is here, its download is still offered
    expect(routeFor(NABRA, ENGINE, none, computer())).toEqual({ hear: 'computer', speak: 'computer', why: 'not-downloaded' });
    // a computer that can't read: the call hears, and nothing reads
    expect(routeFor(NABRA, ENGINE, heard, computer({ tts: false }))).toMatchObject({ hear: 'phone', speak: null });
  });

  test('through the computer while the phone’s models aren’t downloaded, when it hears', () => {
    expect(routeFor(PHONE, ENGINE, none, computer())).toEqual({ hear: 'computer', speak: 'computer', why: 'not-downloaded' });
  });

  test('a computer that runs voice but has no speech model downloaded doesn’t hear', () => {
    expect(computerHears(computer({ stt: false }))).toBe(false);
    expect(routeFor(PHONE, ENGINE, none, computer({ stt: false }))).toMatchObject({ hear: null, speak: 'computer', why: 'not-downloaded' });
  });

  test('a computer that only reads aloud reads but doesn’t hear', () => {
    const appubot = computer({ supported: false, speaks: true });
    expect(computerHears(appubot)).toBe(false);
    expect(computerSpeaks(appubot)).toBe(true);
    expect(computerSpeaks(computer({ supported: false }))).toBe(false);
  });

  test('nowhere when neither hears; a phone without an engine says so', () => {
    expect(routeFor(PHONE, ENGINE, none, null)).toEqual({ hear: null, speak: null, why: 'not-downloaded' });
    expect(routeFor(PHONE, null, none, null)).toEqual({ hear: null, speak: null, why: 'no-engine' });
  });

  test('the person’s choice: only the phone, or always the computer', () => {
    expect(routeFor({ ...PHONE, where: 'phone' }, ENGINE, none, computer())).toMatchObject({ hear: null, speak: null });
    expect(routeFor({ ...PHONE, where: 'computer' }, ENGINE, both, computer())).toMatchObject({ hear: 'computer', speak: 'computer' });
  });
});

describe('a call gets ready to hear', () => {
  /** the steps as a call takes them, with what each one finds */
  function steps(o: { mic?: MicPermission; route: () => Route; afterComputer?: () => Route }) {
    const did: string[] = [];
    let asked = false;
    return {
      did,
      deps: {
        askMic: async () => { did.push('mic'); return o.mic ?? 'granted'; },
        route: () => { did.push('route'); return asked && o.afterComputer ? o.afterComputer() : o.route(); },
        askComputer: async () => { did.push('computer'); asked = true; },
      },
    };
  }

  test('the microphone is asked for first, even on a phone without its models', async () => {
    const s = steps({ route: () => ({ hear: null, speak: null, why: 'not-downloaded' }) });
    await expect(readyToHear(s.deps)).rejects.toThrow('not-ready');
    expect(s.did[0]).toBe('mic');
  });

  test('a refused microphone stops the call before anything else', async () => {
    const denied = steps({ mic: 'denied', route: () => ({ hear: 'phone', speak: 'phone' }) });
    await expect(readyToHear(denied.deps)).rejects.toThrow('mic-denied');
    expect(denied.did).toEqual(['mic']);
    await expect(readyToHear(steps({ mic: 'blocked', route: () => ({ hear: 'phone', speak: 'phone' }) }).deps)).rejects.toThrow('mic-blocked');
  });

  test('without the phone’s models the call runs through a computer that hears', async () => {
    const s = steps({
      route: () => ({ hear: null, speak: null, why: 'not-downloaded' }),
      afterComputer: () => routeFor(PHONE, ENGINE, none, computer()),
    });
    await expect(readyToHear(s.deps)).resolves.toEqual({ hear: 'computer', speak: 'computer', why: 'not-downloaded' });
    expect(s.did).toEqual(['mic', 'route', 'computer', 'route']);
  });

  test('with its models the phone doesn’t ask the computer', async () => {
    const s = steps({ route: () => routeFor(PHONE, ENGINE, both, null) });
    await expect(readyToHear(s.deps)).resolves.toEqual({ hear: 'phone', speak: 'phone' });
    expect(s.did).toEqual(['mic', 'route']);
  });

  test('when neither hears it says what to do: download the models, or (no engine) that this phone can’t', async () => {
    const away = steps({ route: () => routeFor(PHONE, ENGINE, none, null), afterComputer: () => routeFor(PHONE, ENGINE, none, computer({ stt: false })) });
    await expect(readyToHear(away.deps)).rejects.toThrow('not-ready');
    await expect(readyToHear(steps({ route: () => routeFor(PHONE, null, none, null) }).deps)).rejects.toThrow('no-engine');
  });

  test('a computer that doesn’t answer is one that doesn’t hear', async () => {
    const s = steps({ route: () => routeFor(PHONE, ENGINE, none, null) });
    s.deps.askComputer = async () => { throw new Error('timeout'); };
    await expect(readyToHear(s.deps)).rejects.toThrow('not-ready');
  });
});
