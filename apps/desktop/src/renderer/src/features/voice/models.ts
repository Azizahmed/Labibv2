// What voice needs downloaded with the current settings (the speech-to-text model picked in Settings › Voice and the
// voice), and how far their downloads are. Pure, shared by the voice panel, dictation, the chat's notice and Settings.
import { DEFAULT_VOICE_STT_MODEL, DEFAULT_VOICE_TTS_MODEL, VOICE_OFFER, sttLanguageFor, type Settings, type VoiceModelId, type VoiceModelStatus, type VoiceStatus } from '@appubot/protocol';

export type VoiceUse = 'converse' | 'dictate';

/** The models a use needs: dictation only hears, a conversation also speaks (the voice model Settings picks). */
export function neededModelIds(settings: Pick<Settings, 'voice'> | null, use: VoiceUse = 'converse'): VoiceModelId[] {
  const stt = settings?.voice.sttModel ?? DEFAULT_VOICE_STT_MODEL;
  // a computer from before voice models had no `ttsModel`: Supertonic
  return use === 'dictate' ? [stt] : [stt, settings?.voice.ttsModel ?? DEFAULT_VOICE_TTS_MODEL];
}

/**
 * LABIB: what people get (`VOICE_OFFER`): the one hearing model, whatever older settings name, and a voice on the
 * device only once one is offered (Labib's server speaks, so a conversation needs no voice downloaded).
 */
export function offeredModelIds(use: VoiceUse = 'converse'): VoiceModelId[] {
  return [...VOICE_OFFER.stt.slice(0, 1), ...(use === 'dictate' ? [] : VOICE_OFFER.tts.slice(0, 1))];
}

/**
 * LABIB: what hears, as the computer hears it: the model people get (not the one older settings name) and the language
 * it is told (a model that can't find the language itself takes Labib's, `ui`, until one is picked).
 */
export function heardWith(voice: Pick<Settings['voice'], 'sttModel' | 'language'> | undefined, ui: string): Pick<Settings['voice'], 'sttModel' | 'language'> {
  const sttModel = VOICE_OFFER.stt[0] ?? voice?.sttModel ?? DEFAULT_VOICE_STT_MODEL;
  return { sttModel, language: sttLanguageFor(sttModel, voice?.language, ui) };
}

export function neededModels(status: VoiceStatus | null, settings: Pick<Settings, 'voice'> | null, use: VoiceUse = 'converse'): VoiceModelStatus[] {
  if (!status) return [];
  // LABIB: a computer lists only what it offers; one from before the offer lists every model and still goes by its settings
  const offered = offeredModelIds(use);
  const ids = status.models.some((m) => offered.includes(m.id)) ? offered : neededModelIds(settings, use);
  return status.models.filter((m) => ids.includes(m.id));
}

/** Byte-weighted progress (0..1) of models being downloaded; null when none is. */
export function downloadProgress(models: VoiceModelStatus[]): number | null {
  const down = models.filter((m) => m.phase === 'downloading');
  if (!down.length) return null;
  const total = down.reduce((n, m) => n + m.bytes, 0) || 1;
  return down.reduce((n, m) => n + m.bytes * (m.progress ?? 0), 0) / total;
}

export type Readiness = { state: 'ready' } | { state: 'downloading'; progress: number } | { state: 'missing' } | { state: 'error'; message: string } | { state: 'unsupported'; message: string };

/** Whether what a use needs is there. */
export function readiness(status: VoiceStatus | null, settings: Pick<Settings, 'voice'> | null, use: VoiceUse = 'converse'): Readiness {
  if (!status) return { state: 'unsupported', message: 'Voice needs a newer Labib.' };
  if (!status.supported) return { state: 'unsupported', message: status.reason ?? 'Voice doesn’t run on this computer.' };
  const models = neededModels(status, settings, use);
  const failed = models.find((m) => m.phase === 'error');
  if (failed) return { state: 'error', message: failed.message ?? `${failed.name} couldn’t be downloaded.` };
  if (models.every((m) => m.phase === 'ready')) return { state: 'ready' };
  return models.some((m) => m.phase === 'downloading') ? { state: 'downloading', progress: weighted(models) } : { state: 'missing' };
}

/**
 * A computer's voice (the one its Settings › Voice picks) is downloaded: what one that only reads aloud needs before
 * it reads (your AppuBot computer, `VoiceStatus.speaks`; voiceRoute.ts).
 */
export function voiceModelReady(status: VoiceStatus | null | undefined, settings: Pick<Settings, 'voice'> | null | undefined): boolean {
  // LABIB: a computer that lists no voice of its own speaks through Labib's server: nothing to download
  if (status && VOICE_OFFER.server && !status.models.some((m) => m.kind === 'tts')) return true;
  const id = settings?.voice.ttsModel ?? DEFAULT_VOICE_TTS_MODEL;
  return status?.models.find((m) => m.id === id)?.phase === 'ready';
}

/** Progress over everything a use needs (ready models count as done), so the bar never jumps back. */
function weighted(models: VoiceModelStatus[]): number {
  const total = models.reduce((n, m) => n + m.bytes, 0) || 1;
  return models.reduce((n, m) => n + m.bytes * (m.phase === 'ready' ? 1 : m.phase === 'downloading' ? (m.progress ?? 0) : 0), 0) / total;
}

export const percent = (x: number): string => `${Math.floor(x * 100)}%`;

/** A size for people: 145 MB, 1.0 GB. */
export function modelSize(bytes: number): string {
  return bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.round(bytes / 1e6)} MB`;
}

/** m:ss */
export function clock(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
