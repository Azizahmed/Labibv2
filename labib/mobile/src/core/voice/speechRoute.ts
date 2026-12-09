/**
 * Where speech runs, and getting a call ready to hear. The phone hears and reads by itself once its models are
 * downloaded; until then the paired computer does it for the phone when its `voice.status` says it can (it runs the
 * models and has one downloaded). A call asks for the microphone first, so Android's prompt comes before anything
 * else can stop the call, then looks at who hears. Pure.
 */
import type { VoiceModelId, VoiceStatus } from '@appubot/protocol';
import { phoneModel, type PhoneEngine, type PhoneVoice } from './phoneModels';

export type Place = 'phone' | 'computer';
export interface Route {
  hear: Place | null;
  speak: Place | null;
  /** why the phone's own can't: no engine here, or its model isn't downloaded */
  why?: 'no-engine' | 'not-downloaded' | 'unavailable';
}

/** The computer hears for the phone: it runs the speech models and has a speech model downloaded. */
export function computerHears(computer: VoiceStatus | null): boolean {
  return !!computer?.supported && computer.models.some((m) => m.kind === 'stt' && m.phase === 'ready');
}

/**
 * The computer reads aloud for the phone: it runs a voice (or only reads, a cloud computer) and has one downloaded, or
 * it lists no voice of its own at all, which is a computer that speaks through Labib's server (nothing to download;
 * when the server can't, `voice.speak` says why and the reply is written on the call's board).
 */
export function computerSpeaks(computer: VoiceStatus | null): boolean {
  if (!computer || !(computer.supported || computer.speaks)) return false;
  const voices = computer.models.filter((m) => m.kind === 'tts');
  return !voices.length || voices.some((m) => m.phase === 'ready');
}

/** On the phone when it can and its model is there; else through the computer when that hears (or reads); else nowhere. */
export function routeFor(v: PhoneVoice, engine: PhoneEngine | null, ready: (id: VoiceModelId) => boolean, computer: VoiceStatus | null): Route {
  const can = (id: VoiceModelId) => !phoneModel(id, engine).unavailable;
  const here = (id: VoiceModelId) => v.where !== 'computer' && can(id) && ready(id);
  const away = v.where !== 'phone';
  const hear: Place | null = here(v.sttModel) ? 'phone' : away && computerHears(computer) ? 'computer' : null;
  const speak: Place | null = here(v.ttsModel) ? 'phone' : away && computerSpeaks(computer) ? 'computer' : null;
  // a half that would run here once downloaded says so first (the download is offered), even when the other half can't
  // run here at all (Nabra Saudi reads on the computer: no espeak-ng in the app)
  const whyOf = (id: VoiceModelId) => (!can(id) ? 'unavailable' as const : !ready(id) ? 'not-downloaded' as const : undefined);
  const waits = (hear !== 'phone' && whyOf(v.sttModel) === 'not-downloaded') || (speak !== 'phone' && whyOf(v.ttsModel) === 'not-downloaded');
  const why = !engine?.available ? 'no-engine' as const : waits ? 'not-downloaded' as const : whyOf(v.sttModel) ?? whyOf(v.ttsModel);
  return { hear, speak, ...(why && (hear !== 'phone' || speak !== 'phone') ? { why } : {}) };
}

export type MicPermission = 'granted' | 'denied' | 'blocked';

/** Why a call can't start: the screen words each (`voice.err.<code>`), with what to do. */
export type CallBlock = 'mic-denied' | 'mic-blocked' | 'no-engine' | 'not-ready';

/**
 * A call's first steps: the microphone (asked now, so Android's prompt shows even on a phone without its models),
 * then where speech runs, asking the computer what it can do when the phone can't do it all. Resolves with the
 * route; throws an Error whose message is a `CallBlock` when the call can't hear: the microphone is refused, or
 * neither the phone nor the computer hears (`not-ready` says to download the models; `no-engine`, a phone that has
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
  let route = d.route();
  if (route.hear !== 'phone' || route.speak !== 'phone') {
    await d.askComputer().catch(() => undefined);
    route = d.route();
  }
  if (!route.hear) throw new Error(route.why === 'no-engine' ? 'no-engine' : 'not-ready');
  return route;
}
