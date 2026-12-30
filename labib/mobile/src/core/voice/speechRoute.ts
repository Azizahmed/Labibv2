/**
 * Where speech runs, and getting a call ready to hear. The phone hears by itself once its model is downloaded; until
 * then the paired computer does it for the phone when its `voice.status` says it can (it runs the model and has it
 * downloaded). Replies are always read through the computer, by Labib's server. A call asks for the microphone first, so Android's prompt comes before anything
 * else can stop the call, then looks at who hears. Pure.
 */
import { DEFAULT_VOICE_STT_MODEL, type VoiceModelId, type VoiceStatus } from '@appubot/protocol';
import { hearsWith, type PhoneEngine, type PhoneVoice } from './phoneModels';

export type Place = 'phone' | 'computer';
export interface Route {
  hear: Place | null;
  speak: 'computer' | null;
  /** why the phone doesn't hear by itself: no engine here, or its model isn't downloaded */
  why?: 'no-engine' | 'not-downloaded';
}

/** The computer hears for the phone: it runs the speech models, and has one downloaded or knows the default one, which it downloads by itself when it is first needed. */
export function computerHears(computer: VoiceStatus | null): boolean {
  return !!computer?.supported && computer.models.some((m) => m.kind === 'stt' && (m.phase === 'ready' || (m.id === DEFAULT_VOICE_STT_MODEL && m.phase !== 'error')));
}

/** The computer tells Arabic and English apart by itself: it knows the default model (one that wasn't updated yet doesn't, and is told a language). */
export const computerTells = (computer: VoiceStatus | null): boolean => !!computer?.models.some((m) => m.id === DEFAULT_VOICE_STT_MODEL);

/**
 * The computer reads aloud for the phone: it runs a voice (or only reads, a cloud computer) and has one downloaded, or
 * it lists no voice of its own at all, which is a computer that speaks through Labib's server (nothing to download;
 * when the server can't, `voice.speak` says why and the reply is written on the call's board).
 */
export function computerSpeaks(computer: VoiceStatus | null): boolean {
  if (!computer || !(computer.supported || computer.speaks)) return false;
  const voices = computer.models.filter((m) => m.kind === 'tts');
  // a computer that wasn't updated yet may still list a voice of its own
  return !voices.length || voices.some((m) => m.phase === 'ready');
}

/** Hearing: on the phone when its model is there; else through the computer when that hears; else nowhere. */
export function routeFor(v: PhoneVoice, engine: PhoneEngine | null, ready: (id: VoiceModelId) => boolean, computer: VoiceStatus | null): Route {
  const here = !!hearsWith(engine, v, ready);
  const away = v.where !== 'phone';
  const hear: Place | null = here && v.where !== 'computer' ? 'phone' : away && computerHears(computer) ? 'computer' : null;
  const speak = away && computerSpeaks(computer) ? 'computer' : null;
  const why = !engine?.available ? 'no-engine' : !here ? 'not-downloaded' : undefined;
  return { hear, speak, ...(why && hear !== 'phone' ? { why } : {}) };
}

export type MicPermission = 'granted' | 'denied' | 'blocked';

/** Why a call can't start: the screen words each (`voice.err.<code>`), with what to do. */
export type CallBlock = 'mic-denied' | 'mic-blocked' | 'no-engine' | 'not-ready';

/**
 * A call's first steps: the microphone (asked now, so Android's prompt shows even on a phone without its model),
 * then what the computer can do (it reads the replies), then where speech runs. Resolves with the
 * route; throws an Error whose message is a `CallBlock` when the call can't hear: the microphone is refused, or
 * neither the phone nor the computer hears (`not-ready` says to download hearing; `no-engine`, a phone that has
 * no speech engine at all).
 */
export async function readyToHear(d: {
  /** the microphone's permission, asking for it where Android still may */
  askMic(): Promise<MicPermission>;
  /** where speech runs with what is known now */
  route(): Route;
  /** asks the computer for its `voice.status` (the route reads it after) */
  askComputer(): Promise<unknown>;
}): Promise<Route> {
  const perm = await d.askMic();
  if (perm !== 'granted') throw new Error(perm === 'blocked' ? 'mic-blocked' : 'mic-denied');
  // the screen says where voice runs while the computer is asked
  d.route();
  await d.askComputer().catch(() => undefined);
  const route = d.route();
  if (!route.hear) throw new Error(route.why === 'no-engine' ? 'no-engine' : 'not-ready');
  return route;
}
