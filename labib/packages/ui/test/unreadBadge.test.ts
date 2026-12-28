/**
 * The unread count on an agent's avatar (`.lb-bot-unread`, BotAvatar) wears the chosen theme's accent and the ink that
 * reads on it (the owner, 2026-12-28); apps/desktop lib/palettes.test.ts holds that ink to 4.5:1 in every theme.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

it('the unread count follows the theme, with no colour of its own', () => {
  const css = readFileSync(join(__dirname, '..', 'src', 'ui.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const rule = /\.lb-bot-unread \{([^}]*)\}/.exec(css)![1]!;
  expect(rule).toContain('background: var(--ab-accent); color: var(--ab-on-accent);');
  expect(rule).not.toMatch(/#[0-9a-f]{3,8}\b/i);
});
