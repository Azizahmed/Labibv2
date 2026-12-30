import { describe, expect, test } from 'vitest';
import type { VoiceStatus } from '@appubot/protocol';
import { defaultPhoneVoice, type PhoneEngine } from './phoneModels';
import { computerHears, computerSpeaks, computerTells, readyToHear, routeFor, type MicPermission, type Route } from './speechRoute';

const ENGINE: PhoneEngine = { available: true, memoryBytes: 6e9, tiny: true };
const V = defaultPhoneVoice();
const none = () => false;
const here = () => true;

const model = (id: string, kind: 'stt' | 'tts', phase: 'ready' | 'missing') => ({ id, kind, name: id, bytes: 1, phase, progress: null, message: null }) as VoiceStatus['models'][number];
/** a computer that hears once its model is there, and speaks through Labib's server (it lists no voice of its own) */
const computer = (stt: 'ready' | 'missing' = 'ready'): VoiceStatus => ({ supported: true, models: [model('cohere-transcribe-2-nano', 'stt', stt)], busy: { stt: false, tts: false } });

describe('what the computer does for the phone', () => {
  test('it hears once its speech model is downloaded', () => {
    expect(computerHears(computer())).toBe(true);
    expect(computerHears(computer('missing'))).toBe(false);
    expect(computerHears({ ...computer(), supported: false })).toBe(false);
    expect(computerHears(null)).toBe(false);
  });

  test('one with the default model hears before it is downloaded: it comes by itself, and it tells the language', () => {
    const now = (phase: string): VoiceStatus => ({ ...computer('missing'), models: [{ ...model('tinyasr', 'stt', 'missing'), phase } as VoiceStatus['models'][number], ...computer('missing').models] });
    expect(['missing', 'downloading', 'ready', 'error'].map((p) => computerHears(now(p)))).toEqual([true, true, true, false]);
    expect(computerHears({ ...now('missing'), supported: false })).toBe(false);
    expect([computerTells(now('missing')), computerTells(computer()), computerTells(null)]).toEqual([true, false, false]);
  });

  test('it speaks through Labib’s server: nothing to download', () => {
    expect(computerSpeaks(computer())).toBe(true);
    expect(computerSpeaks(computer('missing'))).toBe(true);
    expect(computerSpeaks({ ...computer(), supported: false })).toBe(false);
    expect(computerSpeaks({ ...computer(), supported: false, speaks: true })).toBe(true);
    expect(computerSpeaks(null)).toBe(false);
  });

  test('one that wasn’t updated yet speaks once the voice it still lists is downloaded', () => {
    const old = (tts: 'ready' | 'missing'): VoiceStatus => ({ ...computer(), models: [model('nabra-saudi', 'tts', tts)] });
    expect(computerSpeaks(old('ready'))).toBe(true);
    expect(computerSpeaks(old('missing'))).toBe(false);
  });
});

describe('where speech runs', () => {
  test('the phone hears once its hearing is downloaded, and the computer always reads', () => {
    expect(routeFor(V, ENGINE, here, computer())).toEqual({ hear: 'phone', speak: 'computer' });
    // no computer in reach: the phone still hears, and replies are read on the screen
    expect(routeFor(V, ENGINE, here, null)).toEqual({ hear: 'phone', speak: null });
  });

  test('until then the computer hears too, when it can, and the download is offered', () => {
    expect(routeFor(V, ENGINE, none, computer())).toEqual({ hear: 'computer', speak: 'computer', why: 'not-downloaded' });
    expect(routeFor(V, ENGINE, none, computer('missing'))).toEqual({ hear: null, speak: 'computer', why: 'not-downloaded' });
  });

  test('nowhere when neither hears; a phone without an engine says so', () => {
    expect(routeFor(V, ENGINE, none, null)).toEqual({ hear: null, speak: null, why: 'not-downloaded' });
    expect(routeFor(V, null, none, null)).toEqual({ hear: null, speak: null, why: 'no-engine' });
  });

  test('the person’s choice: only the phone, or always the computer', () => {
    expect(routeFor({ ...V, where: 'phone' }, ENGINE, none, computer())).toMatchObject({ hear: null, speak: null });
    expect(routeFor({ ...V, where: 'computer' }, ENGINE, here, computer())).toEqual({ hear: 'computer', speak: 'computer' });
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
    const denied = steps({ mic: 'denied', route: () => ({ hear: 'phone', speak: 'computer' }) });
    await expect(readyToHear(denied.deps)).rejects.toThrow('mic-denied');
    expect(denied.did).toEqual(['mic']);
    await expect(readyToHear(steps({ mic: 'blocked', route: () => ({ hear: 'phone', speak: 'computer' }) }).deps)).rejects.toThrow('mic-blocked');
  });

  test('without the phone’s models the call runs through a computer that hears', async () => {
    const s = steps({
      route: () => ({ hear: null, speak: null, why: 'not-downloaded' }),
      afterComputer: () => routeFor(V, ENGINE, none, computer()),
    });
    await expect(readyToHear(s.deps)).resolves.toEqual({ hear: 'computer', speak: 'computer', why: 'not-downloaded' });
    expect(s.did).toEqual(['mic', 'route', 'computer', 'route']);
  });

  test('a phone that hears by itself still calls when the computer doesn’t answer', async () => {
    const s = steps({ route: () => routeFor(V, ENGINE, here, null) });
    s.deps.askComputer = async () => { throw new Error('timeout'); };
    await expect(readyToHear(s.deps)).resolves.toEqual({ hear: 'phone', speak: null });
  });

  test('when neither hears it says what to do: download the models, or (no engine) that this phone can’t', async () => {
    const away = steps({ route: () => routeFor(V, ENGINE, none, null), afterComputer: () => routeFor(V, ENGINE, none, computer('missing')) });
    await expect(readyToHear(away.deps)).rejects.toThrow('not-ready');
    await expect(readyToHear(steps({ route: () => routeFor(V, null, none, null) }).deps)).rejects.toThrow('no-engine');
  });

  test('a computer that doesn’t answer is one that doesn’t hear', async () => {
    const s = steps({ route: () => routeFor(V, ENGINE, none, null) });
    s.deps.askComputer = async () => { throw new Error('timeout'); };
    await expect(readyToHear(s.deps)).rejects.toThrow('not-ready');
  });
});
