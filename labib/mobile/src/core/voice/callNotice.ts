/**
 * What the call screen says above its canvas (app/voice/[id].tsx): that the computer hears for this phone while its
 * voice downloads (both hearing and reading, or only the half whose model isn't here yet), that the call waits for that
 * download, or what went wrong, each with what can be done about it.
 * Pure: the screen draws it.
 *
 * The download's progress (`progress`) is a line of its own, never one of the small buttons in `actions`: in that row
 * of buttons it got no width, its words stood one letter to a line and the notice grew past the bottom of the screen,
 * pushing the canvas and the call's buttons off it. A call through the computer while the phone's voice downloaded (a
 * phone that just got the app) showed no card at all.
 */

/** the call's errors that have words of their own (`voice.err.<error>`); any other is `voice.err.generic` */
export const CALL_ERRORS = ['no-engine', 'not-ready', 'mic-denied', 'mic-blocked', 'speak', 'vad', 'signed_out', 'allowance', 'unreachable', 'off'] as const;

/** what a notice's button does */
export type CallNoticeAction = 'open-settings' | 'download' | 'download-them' | 'retry';

export interface CallNotice {
  key: 'away' | 'cloud.hear' | 'cloud.speak' | 'error';
  /** a key of the app's words, and its values */
  words: { key: string; params?: Record<string, string> };
  /** the computer's own line under the words, as it said it (in the computer's language) */
  detail?: string;
  tone: 'muted' | 'danger';
  /** the download's progress, a whole line under the words */
  progress: boolean;
  /** small buttons in a row under it */
  actions: CallNoticeAction[];
}

export interface CallNoticeInput {
  error: string | null;
  phase: string;
  /** where the call hears and speaks, and why (`not-downloaded`: the phone's voice isn't there yet) */
  where: { hear: string | null; speak: string | null; why?: string };
  /** the phone's voice is downloading (or about to: the person chose to download it) */
  downloading: boolean;
  /** how far, as the words show it ("18%") */
  percent: string;
  /**
   * the computer's cloud voice provider failed and its own model heard or read instead: the computer's line for each
   * half (`voice.transcribe` / `voice.speak`'s `notice`), null when that half went as picked
   */
  fallback?: { hear: string | null; speak: string | null };
}

/** Waiting for the phone's voice, not failing: the call starts by itself once it's here. */
export const callWaiting = (i: Pick<CallNoticeInput, 'error' | 'downloading'>): boolean => i.error === 'not-ready' && i.downloading;

/** The notices above the canvas, in order (none while the call simply runs). */
export function callNotices(i: CallNoticeInput): CallNotice[] {
  const out: CallNotice[] = [];
  const percent = { percent: i.percent };
  // through the computer only because the phone's models aren't there yet (not when the person chose the computer)
  const hear = i.where.hear === 'computer';
  const speak = i.where.speak === 'computer';
  if ((hear || speak) && i.where.why === 'not-downloaded') {
    // what the computer does for the phone: only hearing while the phone reads, only reading while the phone hears,
    // else both (the words for both)
    const half = hear && i.where.speak === 'phone' ? '.hear' : speak && i.where.hear === 'phone' ? '.speak' : '';
    out.push(i.downloading
      ? { key: 'away', words: { key: `voice.fallback.downloading${half}`, params: percent }, tone: 'muted', progress: true, actions: [] }
      : { key: 'away', words: { key: `voice.fallback${half}` }, tone: 'muted', progress: false, actions: ['download-them'] });
  }
  // the computer's cloud voice failed, so its own model stood in: the phone's words, with the computer's line under them
  for (const half of ['hear', 'speak'] as const) {
    const line = i.fallback?.[half];
    if (line) out.push({ key: `cloud.${half}`, words: { key: `voice.cloudFallback.${half}` }, detail: line, tone: 'muted', progress: false, actions: [] });
  }
  if (i.error) {
    const waiting = callWaiting(i);
    const known = (CALL_ERRORS as readonly string[]).includes(i.error);
    const actions: CallNoticeAction[] = [];
    if (i.error === 'mic-blocked') actions.push('open-settings');
    if (i.error === 'not-ready' && !i.downloading) actions.push('download');
    if (i.phase === 'error' && !waiting) actions.push('retry');
    out.push({
      key: 'error',
      words: waiting ? { key: 'voice.err.waiting', params: percent } : { key: known ? `voice.err.${i.error}` : 'voice.err.generic' },
      tone: waiting ? 'muted' : 'danger',
      progress: waiting,
      actions,
    });
  }
  return out;
}
