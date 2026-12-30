// What voice needs downloaded (LABIB: the model that hears the language spoken; Labib's server speaks, so no voice is
// downloaded), and how far its download is. Pure, shared by the voice panel, dictation, the chat's notice and Settings.
import { HEARD_LANGUAGES, findVoiceModel, hearingModel, sttLanguageFor, type Settings, type VoiceModelStatus, type VoiceStatus } from '@appubot/protocol';

/** LABIB: the language people speak here: the one picked, else Labib's own (`ui`). */
export const heardLanguage = (voice: Pick<Settings['voice'], 'language'> | undefined, ui: string): string => sttLanguageFor(hearingModel(voice?.language), voice?.language, ui);

/** LABIB: the languages that computer can hear: a cloud computer hears Arabic and English only. */
export function heardLanguages(status: VoiceStatus | null): readonly string[] {
  const here = [...new Set((status?.models ?? []).flatMap((m) => findVoiceModel(m.id)?.languages ?? []))];
  return here.length ? here : HEARD_LANGUAGES;
}

/** The hearing model as this computer has it. LABIB: a computer from before it lists others, and goes by its settings. */
export function neededModels(status: VoiceStatus | null, settings: Pick<Settings, 'voice'> | null): VoiceModelStatus[] {
  if (!status) return [];
  const id = [hearingModel(settings?.voice.language), settings?.voice.sttModel, status.models.find((m) => m.kind === 'stt')?.id].find((x) => status.models.some((m) => m.id === x));
  return status.models.filter((m) => m.id === id);
}

/** Byte-weighted progress (0..1) of models being downloaded; null when none is. */
export function downloadProgress(models: VoiceModelStatus[]): number | null {
  const down = models.filter((m) => m.phase === 'downloading');
  if (!down.length) return null;
  const total = down.reduce((n, m) => n + m.bytes, 0) || 1;
  return down.reduce((n, m) => n + m.bytes * (m.progress ?? 0), 0) / total;
}

export type Readiness = { state: 'ready' } | { state: 'downloading'; progress: number } | { state: 'missing' } | { state: 'error'; message: string } | { state: 'unsupported'; message: string };

/** Whether what voice needs is there. */
export function readiness(status: VoiceStatus | null, settings: Pick<Settings, 'voice'> | null): Readiness {
  if (!status) return { state: 'unsupported', message: 'Voice needs a newer Labib.' };
  if (!status.supported) return { state: 'unsupported', message: status.reason ?? 'Voice doesn’t run on this computer.' };
  const models = neededModels(status, settings);
  const failed = models.find((m) => m.phase === 'error');
  if (failed) return { state: 'error', message: failed.message ?? `${failed.name} couldn’t be downloaded.` };
  if (models.every((m) => m.phase === 'ready')) return { state: 'ready' };
  return models.some((m) => m.phase === 'downloading') ? { state: 'downloading', progress: weighted(models) } : { state: 'missing' };
}

/** Progress over everything voice needs (ready models count as done), so the bar never jumps back. */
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
