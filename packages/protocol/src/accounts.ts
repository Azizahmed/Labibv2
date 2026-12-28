import { z } from 'zod';
import { Id, Timestamp } from './entities';
import { ProviderLimitsSchema } from './limits';

/**
 * LABIB: shared agent accounts, the account pool (contract 4, labib/packages/accounts). An account is a sign-in of a
 * built-in agent: the agent's own default sign-in is account 1, and each of its profiles (`Provider.profile`, a config
 * folder of its own) is another. With the pool on, a bot on the agent runs each new turn on the account the live plan
 * limits pick (below 90% of every window, then the earliest reset), and its chat carries over to the new session.
 */

/** the agents with an accounts page: several sign-ins side by side, each in a folder of its own */
export const ACCOUNT_AGENTS = ['claude-code', 'codex', 'opencode'] as const;
export const isAccountAgent = (id: string): boolean => (ACCOUNT_AGENTS as readonly string[]).includes(id);
/** the agents whose accounts can also be pooled: the two whose plan limits Labib reads well (OpenCode's are known for its Go plan only) */
export const POOL_AGENTS = ['claude-code', 'codex'] as const;
export const isPoolAgent = (id: string): boolean => (POOL_AGENTS as readonly string[]).includes(id);
/** accounts per agent in each workspace, the default sign-in included */
export const ACCOUNTS_MAX = 20;
/** an account at or above this much of any window is passed over while another is below it */
export const POOL_THRESHOLD_PERCENT = 90;

export const AgentAccountSchema = z.object({
  /** the provider id the account runs as: the agent's own id for its default sign-in, `<agent>@<slug>` for a profile */
  id: z.string(),
  /** the agent it is an account of (`claude-code`, `codex`, `opencode`) */
  providerId: Id,
  /** the name the person gave it, else its email when the agent reports one and the caller may see it, else "Account N" */
  label: z.string(),
  /** the signed-in email as the agent reports it (masked); only for the owner, a full device and a team's admin */
  email: z.string().optional(),
  /** OpenCode: the plans the account is signed in to, by name (one account holds several) */
  plans: z.array(z.string()).optional(),
  isDefault: z.boolean(),
  signedIn: z.boolean(),
  /** bots on it: those pinned to it, and pooled bots whose last turn ran on it */
  usedBy: z.array(Id),
  /** its plan limits as last read (`providers.limits`), when known */
  limit: ProviderLimitsSchema.optional(),
  /** its place in the list, from 1 (the default sign-in) */
  n: z.number().int().min(1),
  /** `label` is the automatic "Account N" (in English): a window shows its own words for it */
  autoLabel: z.boolean(),
  /** the pool passes it over until then: its last turn failed on a usage limit */
  skippedUntil: Timestamp.optional(),
});
export type AgentAccount = z.infer<typeof AgentAccountSchema>;

/**
 * On a team's computer every account is one member's own (the owner's decision, 2026-12-01): a member's bots run only
 * on that member's sign-ins, and the pool rotates only among them. What a team's admin sees of the other members: whether
 * each has signed in, and how many accounts they have; never a login's email or name.
 */
export const AccountsMemberSchema = z.object({
  /** the team member (`Bot.memberId`) */
  memberId: Id,
  /** the member's own Labib email, as the computer knows them from their paired devices (not the agent's login) */
  email: z.string(),
  /** at least one of their accounts of this agent is signed in */
  signedIn: z.boolean(),
  /** how many accounts of this agent they have, the default sign-in included */
  accounts: z.number().int().min(0),
});
export type AccountsMember = z.infer<typeof AccountsMemberSchema>;

/**
 * A one-time note for a team's admin: `movedToOwn`, the computer was on the retired shared logins (`logins: shared`)
 * and now runs every member's bots on that member's own sign-ins. Shown until an admin dismisses it.
 */
export const AccountsNoticeSchema = z.enum(['movedToOwn']);
export type AccountsNotice = z.infer<typeof AccountsNoticeSchema>;

/**
 * Claude Code's cache and context settings Labib can really set, each as an environment variable of the sessions it
 * starts (so the person's own `~/.claude/settings.json` is never touched). Absent: Claude Code's own default. Sources:
 * https://code.claude.com/docs/en/prompt-caching.md (Cache lifetime), https://code.claude.com/docs/en/env-vars.md,
 * https://code.claude.com/docs/en/settings-reference.md, https://code.claude.com/docs/en/model-config.md.
 */
export const AgentTuningSchema = z.object({
  /**
   * The prompt cache's lifetime for the main conversation: `CLAUDE_CODE_PROMPT_CACHE_TTL` (`5m` or `1h`, Claude Code
   * v2.1.242+). Unset: one hour on a subscription within its plan, five minutes on usage credits or an API key.
   */
  promptCacheTtl: z.enum(['5m', '1h']).optional(),
  /** false: no automatic compaction (`DISABLE_AUTO_COMPACT=1`; `/compact` still works). A `true` can't override a settings file's false */
  autoCompact: z.boolean().optional(),
  /** compact chats at this many tokens: `CLAUDE_CODE_AUTO_COMPACT_WINDOW` (100K to 1M; capped at the model's window) */
  autoCompactWindow: z.number().int().min(100_000).max(1_000_000).optional(),
  /**
   * Labib's own, off by default: a chat of 200K tokens or more left idle on the one-hour cache is compacted (`/compact`,
   * which Claude Code's ACP adapter accepts) shortly before the cache expires. Claude Code's own `idleCompaction` runs
   * only in its terminal, VS Code and desktop sessions, never in an ACP one.
   */
  compactBeforeExpiry: z.boolean().optional(),
});
export type AgentTuning = z.infer<typeof AgentTuningSchema>;
