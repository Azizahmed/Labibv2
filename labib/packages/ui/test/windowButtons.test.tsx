/**
 * The window's own buttons on Windows and Linux (owner, 2026-12-07): minimise, maximise and close at the top strip's
 * inline end, so the right in English and the left in Arabic, named in the interface's language.
 */
import { createElement as h } from 'react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { TRANSLATIONS, addTranslations, setLocale, t } from '@appubot/chat-core';
import { WINDOW_BUTTONS, WindowButtons } from '../src/windowButtons';
import { installTranslations } from '../src/i18n';

beforeAll(() => {
  installTranslations();
  addTranslations(TRANSLATIONS);
});

describe('the window buttons', () => {
  it('reads minimise, maximise, close, so close is the outer button on either side', () => {
    expect(WINDOW_BUTTONS.map((b) => b.action)).toEqual(['minimize', 'maximize', 'close']);
    setLocale('en');
    const out = renderToStaticMarkup(h(WindowButtons, { onAction: () => undefined }));
    const at = (s: string) => out.indexOf(s);
    expect(at('aria-label="Minimise"')).toBeGreaterThan(-1);
    expect(at('aria-label="Minimise"')).toBeLessThan(at('aria-label="Maximise"'));
    expect(at('aria-label="Maximise"')).toBeLessThan(at('aria-label="Close"'));
  });

  it('names them in Arabic', async () => {
    setLocale('ar');
    await vi.waitFor(() => expect(t('labib.window.minimise')).toBe('تصغير'));
    const out = renderToStaticMarkup(h(WindowButtons, { onAction: () => undefined }));
    expect(out).toContain('aria-label="تصغير"');
    expect(out).toContain('aria-label="تكبير"');
    expect(out).toContain('aria-label="إغلاق"');
    setLocale('en');
  });

  it('sits at the inline end, with no physical side, so Arabic puts it on the left', () => {
    const css = readFileSync(join(__dirname, '../src/windowButtons/windowButtons.css'), 'utf8');
    expect(css).toMatch(/\.lb-window-buttons \{[^}]*inset-inline-end: 0/);
    expect(css).not.toMatch(/(^|[\s;{])(left|right)\s*:/m);
  });

  it('says their hover labels in the new language the moment it changes, without a restart (wave 3 #3b)', () => {
    // App.tsx, which holds them, doesn't draw again on a switch of language: the buttons listen for it themselves
    const src = readFileSync(join(__dirname, '../src/windowButtons/WindowButtons.tsx'), 'utf8');
    const body = src.slice(src.indexOf('export function WindowButtons'));
    expect(body).toMatch(/^\s*useLang\(\);/m);
    expect(body.indexOf('useLang()')).toBeLessThan(body.indexOf('return ('));
  });
});
