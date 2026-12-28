import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = join(__dirname, '../..');
const read = (f: string) => readFileSync(join(SRC, f), 'utf8');

describe('the question card', () => {
  const css = read('index.css');
  const card = read('features/chat/QuestionCard.tsx');

  it("is a card rounded 20 in the theme's own ink, with rows a step more under the pointer and no fade", () => {
    expect(css).toMatch(/\.gen-q \{[^}]*border-radius: 20px/);
    // LABIB: no greys of its own, light or dark, so every theme carries into it (2026-12-28)
    const card = css.match(/[^{}]*\.gen-q[^{}]*\{[^}]*\}/g)!.join('');
    expect(card).not.toMatch(/#[0-9a-f]{3,8}\b/i);
    expect(css).toMatch(/\nbutton\.gen-q-row:enabled:hover[^{]*\{ background: color-mix\(in srgb, var\(--ab-fg\) 6%, transparent\); \}/);
    expect(css).not.toMatch(/\.gen-q[^{]*\{[^}]*transition/);
  });

  it('letters its rows with a 22px chip that turns the accent on the chosen one', () => {
    expect(css).toMatch(/\.gen-q-key \{[^}]*width: 22px; height: 22px/);
    expect(css).toMatch(/\.gen-q-key\[data-chosen\][^{]*\{ background: var\(--ab-accent\); color: var\(--ab-on-accent\);/);
    expect(card).toContain('String.fromCharCode(65 + i)');
  });

  it('folds to the chosen row over 200 ms and dims the question once answered', () => {
    expect(card).toMatch(/const FOLD = \{ duration: 0\.2,/);
    expect(card).toContain("answer ? 'text-muted' : 'text-fg'");
    expect(card).toContain('!answer || i === chosen');
  });

  it('turns the composer into an answer prompt while a question waits', () => {
    expect(read('features/chat/Composer.tsx')).toContain("asking ? t('composer.answer')");
  });
});
