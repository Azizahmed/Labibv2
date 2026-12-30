/**
 * Hearing on the phone, downloaded after install. No speech model is in the app: the first time voice is used (a call,
 * or the mic in the composer) the phone offers to download what it needs, says how big it is, whether it is on Wi-Fi
 * and how much room is free, and goes on through the paired computer meanwhile.
 *
 * - The pack: the one speech model the phone hears the picked language with (phoneModels.ts `phoneHearing`). Replies are read by Labib's server, through the computer.
 * - Consent: asked once; "use my computer" is remembered (Settings › Voice still offers the download), closing the
 *   sheet asks again next time.
 * - Resume: once the person said download, a stopped download goes on by itself on Wi-Fi (on mobile data only when they
 *   said so), after a dropped connection with a growing wait, and when the app comes back to the front.
 *
 * Pure: the states, the network and the clock are passed in.
 */
import { VOICE_MODEL_SPECS, voiceSpecBytes, type VoiceModelId } from '@appubot/protocol';
import type { ModelState } from './modelStore';
import { phoneHearing, type PhoneEngine, type PhoneVoice } from './phoneModels';

export interface PackItem { id: VoiceModelId; bytes: number }

/** What the phone downloads to hear by itself; nothing on a phone without a speech engine. */
export function phonePack(engine: PhoneEngine | null, voice: PhoneVoice): PackItem[] {
  if (!engine?.available) return [];
  const id = phoneHearing(engine, voice);
  return [{ id, bytes: voiceSpecBytes(VOICE_MODEL_SPECS[id]) }];
}

export type PackPhase = 'none' | 'partial' | 'downloading' | 'ready' | 'error';
export interface PackState {
  phase: PackPhase;
  have: number;
  total: number;
  /** bytes still to download */
  left: number;
  /** the first model's error, when one failed */
  error?: string;
}

/** The pack as one download: how much is there, and whether it runs, stopped, failed or is done. */
export function packState(pack: readonly PackItem[], state: (id: VoiceModelId) => ModelState | undefined): PackState {
  let have = 0, total = 0;
  let downloading = false, error: string | undefined, all = true, any = false;
  for (const it of pack) {
    const s = state(it.id);
    const t = s?.total || it.bytes;
    total += t;
    const h = s?.phase === 'ready' ? t : Math.min(t, s?.have ?? 0);
    have += h;
    if (h > 0) any = true;
    if (s?.phase !== 'ready') all = false;
    if (s?.phase === 'downloading') downloading = true;
    if (s?.phase === 'error' && !error) error = s.error ?? 'unknown';
  }
  const phase: PackPhase = pack.length && all ? 'ready' : downloading ? 'downloading' : error ? 'error' : any ? 'partial' : 'none';
  return { phase, have, total, left: Math.max(0, total - have), ...(error ? { error } : {}) };
}

/* ---------- the person's answer ---------- */

/**
 * What the person said about downloading voice: `download` (go on with it, `mobile` too when they allowed mobile
 * data), `computer` (hear and read through the computer; don't ask again). None: not asked yet, or the sheet was closed.
 */
export interface VoiceConsent { choice: 'download' | 'computer'; mobile?: boolean; at: number }

export function parseConsent(raw: string | null): VoiceConsent | null {
  try {
    const d = raw ? (JSON.parse(raw) as Partial<VoiceConsent>) : null;
    if (!d || (d.choice !== 'download' && d.choice !== 'computer')) return null;
    return { choice: d.choice, at: typeof d.at === 'number' ? d.at : 0, ...(d.mobile ? { mobile: true } : {}) };
  } catch { return null; }
}

/** Whether a voice use (a call, dictation) first offers the download: the phone can run its pack, it isn't all there, and the person hasn't answered. */
export function offerSetup(o: { engine: PhoneEngine | null; where: PhoneVoice['where']; pack: PackState; consent: VoiceConsent | null }): boolean {
  if (!o.engine?.available || o.where === 'computer') return false;
  if (o.pack.phase === 'ready' || o.pack.phase === 'downloading' || o.pack.total === 0) return false;
  return !o.consent;
}

export interface Net { connected: boolean; metered: boolean; cellular: boolean; wifi: boolean }

/** What the sheet says of the network: Wi-Fi (good to go), mobile data (Wi-Fi is better for this much), or none. */
export function netHint(net: Net | null): 'wifi' | 'mobile' | 'offline' | 'unknown' {
  if (!net) return 'unknown';
  if (!net.connected) return 'offline';
  return net.metered || net.cellular ? 'mobile' : 'wifi';
}

/**
 * Whether a stopped download goes on by itself now: the person said download, something is left, it isn't running,
 * and the phone is on Wi-Fi (or on mobile data they allowed).
 */
export function shouldResume(o: { consent: VoiceConsent | null; pack: PackState; net: Net | null }): boolean {
  if (o.consent?.choice !== 'download') return false;
  if (o.pack.phase === 'ready' || o.pack.phase === 'downloading' || o.pack.left <= 0) return false;
  if (o.pack.error === 'nospace' || o.pack.error === 'checksum') return false;
  const hint = netHint(o.net);
  return hint === 'wifi' || (hint === 'mobile' && !!o.consent.mobile) || hint === 'unknown';
}

/** Waiting on Wi-Fi: the person said download (not on mobile data), and the phone is on mobile data. */
export function waitingForWifi(o: { consent: VoiceConsent | null; pack: PackState; net: Net | null }): boolean {
  return o.consent?.choice === 'download' && !o.consent.mobile && o.pack.phase !== 'ready' && o.pack.phase !== 'downloading' && netHint(o.net) === 'mobile';
}

/** the waits before a failed download (a dropped connection) is tried again: 5 s, 15 s, 45 s, then every 2 minutes */
export const RETRY_MS = [5_000, 15_000, 45_000, 120_000] as const;
/** tries in a row before it waits for the person (or the app's next return to the front) */
export const MAX_RETRIES = 6;

/** The wait before try `attempt` (1-based), or null when it stops trying by itself (an error that won't go away by waiting). */
export function retryDelay(attempt: number, error: string | undefined): number | null {
  if (attempt > MAX_RETRIES) return null;
  if (error && !['network', 'http', 'incomplete', 'unknown', 'io'].includes(error)) return null;
  return RETRY_MS[Math.min(attempt - 1, RETRY_MS.length - 1)]!;
}

/**
 * Silero VAD v5, which tells speech from silence in every call and dictation (the desktop's own
 * `silero_vad_v5.onnx`, the same bytes), from Silero's repository pinned at its v5.1 tag's commit. Not in the app
 * either: it downloads (2.3 MB, checked by sha256) the first time the microphone opens, whichever side hears.
 */
export const VAD_FILE = {
  dir: 'silero-vad-v5',
  name: 'silero_vad_v5.onnx',
  url: 'https://raw.githubusercontent.com/snakers4/silero-vad/84768cefdf5a3852400e9d8237f7315d14b64a08/src/silero_vad/data/silero_vad.onnx',
  bytes: 2_327_524,
  sha256: '2623a2953f6ff3d2c1e61740c6cdb7168133479b267dfef114a4a3cc5bdd788f',
} as const;
