/**
 * The side panel's tone (the owner's item 7, 2026-12-07): the agent's and the team's panel wear the agents list's tone,
 * the window's coat (`--ab-coat`), not the chat's `--ab-content`, in light and dark and in every theme. The coat is
 * <body>'s own background, so the panel's card lets it through instead of naming a colour of its own.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = join(__dirname, '..', '..', '..', '..');
const read = (p: string) => readFileSync(join(root, p), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
/** every declaration a selector gets in a stylesheet, in order */
const rules = (css: string, selector: string) =>
  [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)].filter((m) => m[1]!.split(',').map((s) => s.trim()).includes(selector)).map((m) => m[2]!.trim());

describe('the side panel\'s tone', () => {
  const ui = read('labib/packages/ui/src/ui.css');
  const app = read('apps/desktop/src/renderer/src/index.css');

  it('lets the window\'s coat, the agents list\'s tone, through the panel\'s card', () => {
    expect(rules(ui, '.app-panel > .content-card')).toContain('background: transparent;');
    // the coat is what <body> paints, and the agents list sits straight on it
    expect(app).toMatch(/body \{[^}]*background: var\(--ab-coat\)/);
    // the chat keeps the page's tone: only the panel changed
    expect(rules(app, '.content-card').join(' ')).toContain('var(--ab-content)');
  });

  it('keeps its hairline on the side facing the chat in Arabic', () => {
    expect(rules(ui, "html[dir='rtl'] .app-panel > .content-card")).toEqual(['box-shadow: inset -.5px 0 0 var(--ab-hairline);']);
  });

  it('follows every theme, the Labib theme too: each one sets the coat from its own sidebar tone', () => {
    const tokens = read('packages/theme/src/tokens.css');
    const labib = read('labib/packages/brand/src/labib-theme.css');
    expect(tokens).toMatch(/--ab-coat: color-mix\(in srgb, var\(--ab-tone-side\)/);
    expect(tokens).toContain('html[data-glass="off"] { --ab-coat: var(--ab-tone-side); }');
    expect(labib).toContain('--ab-tone-side:');
    expect(labib).toContain('html[data-labib-theme="labib"][data-glass="off"] { --ab-coat: var(--ab-tone-side); }');
  });
});
