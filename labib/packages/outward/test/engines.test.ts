/**
 * Which engines' terminal commands wait the countdown on Full access (Claude Code's bypass-immune ask rules, OpenCode's
 * bash ask rules), and so where Full access warns: every other engine, built in or added by the person.
 */
import { describe, expect, it } from 'vitest';
import { commandsHeld, engineName, fullAccessWarns } from '../src';

describe('engines the countdown holds', () => {
  it('holds Claude Code and OpenCode, their profiles too', () => {
    for (const id of ['claude-code', 'claude-code@work', 'claude-code@appubot-ai', 'opencode', 'opencode@mine']) expect(commandsHeld(id)).toBe(true);
  });

  it('holds no other engine: Codex, Cursor, Grok, Copilot, and one a person added', () => {
    for (const id of ['codex', 'codex@work', 'cursor', 'grok', 'copilot', 'antigravity-acp', 'my-agent']) expect(commandsHeld(id)).toBe(false);
    // a name that only starts like a held one is another engine
    expect(commandsHeld('claude-code-fork')).toBe(false);
  });

  it('warns on Full access only, and only for an engine that is known and not held', () => {
    expect(fullAccessWarns('codex', true)).toBe(true);
    expect(fullAccessWarns('my-agent', true)).toBe(true);
    expect(fullAccessWarns('codex', false)).toBe(false);
    expect(fullAccessWarns('claude-code', true)).toBe(false);
    expect(fullAccessWarns('opencode@x', true)).toBe(false);
    expect(fullAccessWarns(undefined, true)).toBe(false);
    expect(fullAccessWarns('', true)).toBe(false);
  });

  it('names the built-in engines, a profile by its engine, and none for an added one', () => {
    expect(engineName('codex@work')).toBe('Codex');
    expect(engineName('copilot')).toBe('GitHub Copilot');
    expect(engineName('my-agent')).toBeUndefined();
  });
});
