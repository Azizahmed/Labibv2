/**
 * LABIB: the Settings › Instructions box follows its text (wave 3, #3a): Arabic runs right to left from the right edge,
 * English left to right, each line by its own first letter, and an empty box by its placeholder. Other editors (files,
 * with line numbers) keep their fixed direction.
 */
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { MarkdownEditor, editorDir } from './MarkdownEditor';

const edit = (value: string, more: Record<string, unknown> = {}) =>
  /<div class="md-edit"[^>]*>/.exec(renderToStaticMarkup(createElement(MarkdownEditor, { value, onChange() {}, label: 'Instructions', ariaLabel: 'Instructions', lineNumbers: false, ...more })))![0];

describe('the Instructions box follows its text', () => {
  it('reads the direction from the text, else the placeholder', () => {
    expect(editorDir('كن مختصرًا')).toBe('rtl');
    expect(editorDir('Be brief. كن مختصرًا')).toBe('ltr');
    expect(editorDir('', 'اكتب تعليماتك')).toBe('rtl');
    expect(editorDir('  ', '')).toBeUndefined();
  });

  it('sets dir on the box only when asked to follow its text', () => {
    expect(edit('كن مختصرًا', { followText: true })).toMatch(/dir="rtl"/);
    expect(edit('Be brief', { followText: true })).toMatch(/dir="ltr"/);
    expect(edit('كن مختصرًا', { followText: true })).toContain('data-follow');
    expect(edit('كن مختصرًا')).not.toMatch(/dir=|data-follow/);
    expect(edit('كن مختصرًا', { followText: true, lineNumbers: true })).not.toMatch(/dir=|data-follow/);
  });

  it('lets each line take its own direction, aligned to its own start', () => {
    const css = readFileSync(new URL('./markdownEditor.css', import.meta.url), 'utf8');
    expect(css).toMatch(/\.md-edit\[data-follow\] textarea,\s*[^{]*\.md-edit\[data-follow\] pre \.line \{ unicode-bidi: plaintext; text-align: start; \}/);
  });

  it('is what Settings › Instructions uses', () => {
    const src = readFileSync(new URL('../../features/settings/sections/Instructions.tsx', import.meta.url), 'utf8');
    expect(src).toMatch(/<MarkdownEditor[\s\S]*?followText/);
  });
});
