/**
 * Claude Code's cache and context settings (`AgentTuning`), as what really sets them: environment variables of the
 * sessions Labib starts, so the person's own `~/.claude/settings.json` (and the terminal's Claude Code) is left alone.
 * Each variable is documented by Anthropic (https://code.claude.com/docs/en/env-vars.md):
 *  - `CLAUDE_CODE_PROMPT_CACHE_TTL` `5m` | `1h`: the main conversation's cache lifetime (v2.1.242+); it takes
 *    precedence over the `promptCacheTtl` setting and `ENABLE_PROMPT_CACHING_1H`, and `FORCE_PROMPT_CACHING_5M` over it.
 *  - `DISABLE_AUTO_COMPACT=1`: no automatic compaction (idle compaction neither); `/compact` still works. Overrides
 *    the `autoCompactEnabled` setting. Nothing in the environment turns it back on over a settings file's `false`.
 *  - `CLAUDE_CODE_AUTO_COMPACT_WINDOW`: how full the context gets before compaction, 100K and up (Claude Code caps it
 *    at the model's window, and reads a value above 1M as 1M). Takes precedence over `/autocompact`, `--autocompact` and
 *    the `autoCompactWindow` setting.
 * `compactBeforeExpiry` is Labib's own (`host.ts`): Claude Code's `idleCompaction` only runs in its interactive
 * terminal, its VS Code panel and its desktop app's Code tab (settings-reference.md, `idleCompaction`), never in a
 * session started over ACP the way Labib starts it.
 */
import type { AgentTuning } from '@appubot/protocol';

/** the variables a session of Claude Code gets for these settings */
export function tuningEnv(t: AgentTuning): Record<string, string> {
  const env: Record<string, string> = {};
  if (t.promptCacheTtl) env.CLAUDE_CODE_PROMPT_CACHE_TTL = t.promptCacheTtl;
  if (t.autoCompact === false) env.DISABLE_AUTO_COMPACT = '1';
  if (t.autoCompactWindow) env.CLAUDE_CODE_AUTO_COMPACT_WINDOW = String(t.autoCompactWindow);
  return env;
}

/** a patch with nulls (back to Claude Code's default) laid over the settings */
export function applyTuning(prev: AgentTuning, patch: { [K in keyof AgentTuning]?: AgentTuning[K] | null }): AgentTuning {
  const next: Record<string, unknown> = { ...prev };
  for (const [k, v] of Object.entries(patch)) {
    if (v === null) delete next[k];
    else if (v !== undefined) next[k] = v;
  }
  return next as AgentTuning;
}

/** the context size at which an idle chat is compacted before its cache expires (Claude Code's own idle threshold) */
export const IDLE_COMPACT_MIN_TOKENS = 200_000;
/** how long after a chat's last turn it is compacted: before the one-hour cache expires, with room for the request */
export const IDLE_COMPACT_AFTER_MS = 52 * 60_000;
/** past this, the cache has likely expired already (the computer slept): compacting would read it all uncached */
export const IDLE_COMPACT_LATEST_MS = 58 * 60_000;

/**
 * Whether a chat's cache is on the one-hour lifetime: set so, or left to Claude Code on a subscription within its
 * plan (a plan's windows were read and no extra usage is being billed). Usage credits and API keys get five minutes.
 */
export function oneHourCache(t: AgentTuning, limits: { status: string; windows: unknown[]; extra?: { inUse?: boolean } } | undefined): boolean {
  if (t.promptCacheTtl) return t.promptCacheTtl === '1h';
  return !!limits && (limits.status === 'ok' || limits.status === 'live') && limits.windows.length > 0 && !limits.extra?.inUse;
}
