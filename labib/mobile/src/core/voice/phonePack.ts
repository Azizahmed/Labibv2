/**
 * The phone's own voice, in Arabic and in English, downloaded after install. No speech model is in the app: the
 * first time voice is used (a call, or the mic in the composer) the phone offers to download what it needs, says how
 * big it is, whether it is on Wi-Fi and how much room is free, and goes on through the paired computer meanwhile.
 *
 * - The pack: the speech model the phone hears with, the voice it reads with, and a reader for whichever of Arabic and
 *   English that voice doesn't read (`READERS`: Nabra Saudi for Arabic, Kokoro for English), each once, of those the
 *   phone runs. Nabra Saudi isn't one (no espeak-ng in the app): with it picked, the computer reads.
 * - Reading: a reply's piece in Arabic or English goes to a voice that reads that language when one is downloaded,
 *   else to the main voice (which then reads it as best it can, as the desktop does).
 * - Consent: asked once; "use my computer" is remembered (Settings › Voice still offers the download), closing the
 *   sheet asks again next time.
 * - Resume: once the person said download, a stopped download goes on by itself on Wi-Fi (on mobile data only when they
 *   said so), after a dropped connection with a growing wait, and when the app comes back to the front.
 *
 * Pure: the states, the network and the clock are passed in.
 */
import { findVoiceModel, voiceFor, type VoiceModelId, type VoiceTtsModelId } from '@appubot/protocol';
import type { ModelState } from './modelStore';
import { phoneModel, type PhoneEngine, type PhoneVoice } from './phoneModels';

/** the voice that reads a language the main voice doesn't */
export const READERS = { ar: 'nabra-saudi', en: 'kokoro-en' } as const satisfies Record<string, VoiceTtsModelId>;
export type PackLanguage = keyof typeof READERS;
const PACK_LANGUAGES = Object.keys(READERS) as PackLanguage[];

const reads = (id: VoiceTtsModelId, language: string): boolean => (findVoiceModel(id)?.reads ?? ['en']).includes(language as never);

export type PackRole = 'hearing' | 'voice' | `reader-${PackLanguage}`;
export interface PackItem { id: VoiceModelId; role: PackRole; bytes: number }

/**
 * What the phone downloads to hear and read Arabic and English by itself: the speech model, the voice, and a reader
 * for each of the two languages the voice doesn't read. Only models this phone can run, and not those the person
 * deleted (`skip`: a deleted model isn't downloaded again by itself).
 */
export function phonePack(v: PhoneVoice, engine: PhoneEngine | null, skip: readonly VoiceModelId[] = []): PackItem[] {
  const out: PackItem[] = [];
  const add = (id: VoiceModelId, role: PackRole) => {
    const m = phoneModel(id, engine);
    if (m.unavailable || skip.includes(id) || out.some((x) => x.id === id)) return;
    out.push({ id, role, bytes: m.bytes });
  };
  add(v.sttModel, 'hearing');
  add(v.ttsModel, 'voice');
  // readers only beside a voice the phone reads with: when the computer reads (Nabra), it reads both languages
  if (!phoneModel(v.ttsModel, engine).unavailable) for (const l of PACK_LANGUAGES) if (!reads(v.ttsModel, l)) add(READERS[l], `reader-${l}`);
  return out;
}

/** The voice model and voice a piece in `language` is read with on the phone: one that reads it when it's downloaded, else the main voice. */
export function readerFor(v: PhoneVoice, language: string, engine: PhoneEngine | null, ready: (id: VoiceModelId) => boolean): { model: VoiceTtsModelId; voice: string } {
  if (reads(v.ttsModel, language) || !(language in READERS)) return { model: v.ttsModel, voice: v.voice };
  const r = READERS[language as PackLanguage];
  if (r !== v.ttsModel && !phoneModel(r, engine).unavailable && ready(r)) return { model: r, voice: voiceFor(r, undefined) };
  return { model: v.ttsModel, voice: v.voice };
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
  /** the main pair (hearing and the voice) is there: the phone hears and reads by itself */
  core: boolean;
}

/** The pack as one download: how much is there, and whether it runs, stopped, failed or is done. */
export function packState(pack: readonly PackItem[], state: (id: VoiceModelId) => ModelState | undefined): PackState {
  let have = 0, total = 0;
  let downloading = false, error: string | undefined, all = true, core = true, any = false;
  for (const it of pack) {
    const s = state(it.id);
    const t = s?.total || it.bytes;
    total += t;
    const h = s?.phase === 'ready' ? t : Math.min(t, s?.have ?? 0);
    have += h;
    if (h > 0) any = true;
    if (s?.phase !== 'ready') { all = false; if (it.role === 'hearing' || it.role === 'voice') core = false; }
    if (s?.phase === 'downloading') downloading = true;
    if (s?.phase === 'error' && !error) error = s.error ?? 'unknown';
  }
  const phase: PackPhase = pack.length && all ? 'ready' : downloading ? 'downloading' : error ? 'error' : any ? 'partial' : 'none';
  return { phase, have, total, left: Math.max(0, total - have), core: pack.length > 0 && core, ...(error ? { error } : {}) };
}

/* ---------- the person's answer ---------- */

/**
 * What the person said about downloading voice: `download` (go on with it, `mobile` too when they allowed mobile
 * data), `computer` (hear and read through the computer; don't ask again). None: not asked yet, or the sheet was closed.
 * `skip`: models they deleted, left out of the pack until they download one again.
 */
export interface VoiceConsent { choice: 'download' | 'computer'; mobile?: boolean; at: number; skip?: VoiceModelId[] }

export function parseConsent(raw: string | null): VoiceConsent | null {
  try {
    const d = raw ? (JSON.parse(raw) as Partial<VoiceConsent>) : null;
    if (!d || (d.choice !== 'download' && d.choice !== 'computer')) return null;
    const skip = Array.isArray(d.skip) ? d.skip.filter((x): x is VoiceModelId => typeof x === 'string' && !!findVoiceModel(x)) : [];
    return { choice: d.choice, at: typeof d.at === 'number' ? d.at : 0, ...(d.mobile ? { mobile: true } : {}), ...(skip.length ? { skip } : {}) };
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
