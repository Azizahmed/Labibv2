/**
 * The voice call's log: timing and state, kept only in development builds. What the person says and what the bot reads
 * are personal data, so they never reach logcat: `call.ts` logs their length, and any field that could carry the words
 * is dropped here as well.
 */

/** fields that would carry the words of a call */
const SPOKEN = new Set(['text', 'said', 'heard', 'transcript', 'words']);
const KEEP = 200;

export interface VoiceLog {
  log(what: string, data?: Record<string, unknown>): void;
  lines(): readonly string[];
}

export function createVoiceLog(opts: { dev: boolean; print: (line: string) => void; now?: () => Date }): VoiceLog {
  const lines: string[] = [];
  const now = opts.now ?? (() => new Date());
  return {
    log(what, data) {
      if (!opts.dev) return;
      const safe = data ? Object.fromEntries(Object.entries(data).filter(([k]) => !SPOKEN.has(k))) : undefined;
      const line = `${now().toISOString().slice(11, 23)} ${what}${safe && Object.keys(safe).length ? ` ${JSON.stringify(safe)}` : ''}`;
      lines.push(line);
      if (lines.length > KEEP) lines.shift();
      opts.print(`[voice] ${line}`);
    },
    lines: () => lines,
  };
}
