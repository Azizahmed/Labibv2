/**
 * Which agent engines the countdown can hold a terminal command for, and so where Full access needs a warning.
 *
 * The core holds a command only when the engine asks about it first (command.ts). Claude Code asks about outward commands
 * on Full access too (its ask rules are bypass-immune), and OpenCode does (its inline `permission.bash` rules), so
 * their commands wait with Undo. Every other engine on Full access runs commands without asking: Codex, Cursor, Grok,
 * GitHub Copilot, and any agent a person adds themselves, whose behaviour Labib can't know. So the rule is a short list
 * of engines that are held, never a list of ones that aren't: a new engine warns until it is shown to be held.
 */

/** The engines whose terminal commands wait the countdown on Full access (a profile `claude-code@work` is Claude Code). */
export const HELD_ENGINES: readonly string[] = ['claude-code', 'opencode'];

/** The built-in engines' names, for a warning where the window has no list of agents (the phone's bot settings). */
export const ENGINE_NAMES: Readonly<Record<string, string>> = {
  'claude-code': 'Claude Code', opencode: 'OpenCode', codex: 'Codex', cursor: 'Cursor', grok: 'Grok', copilot: 'GitHub Copilot',
};

// the protocol's `providerBase`, here so this package keeps no dependencies (the phone and both windows read it)
const base = (providerId: string): string => {
  const at = providerId.indexOf('@');
  return at > 0 ? providerId.slice(0, at) : providerId;
};

/** Whether `providerId`'s terminal commands that send, post, pay or delete wait the countdown on Full access. */
export const commandsHeld = (providerId: string | undefined): boolean => !!providerId && HELD_ENGINES.includes(base(providerId));

/** A built-in engine's name, or undefined for one a person added (its own name is in the window's list of agents). */
export const engineName = (providerId: string | undefined): string | undefined => (providerId ? ENGINE_NAMES[base(providerId)] : undefined);

/**
 * Whether choosing Full access for `providerId` should show the warning. No engine known yet (none installed, or the list
 * still loading) shows nothing: the warning names what it is about, and a wrong one is worse than none for a moment.
 */
export const fullAccessWarns = (providerId: string | undefined, full: boolean): boolean => full && !!providerId && !commandsHeld(providerId);
