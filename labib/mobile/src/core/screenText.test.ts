import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, test } from 'vitest';

const ROOT = join(__dirname, '..', '..');
/** the developer-only voice test screen, never in a release build */
const DEV_ONLY = new Set(['app/voice-test.tsx']);

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(n) && !/\.test\./.test(n) ? [p] : [];
  });
}

const sources = [...files(join(ROOT, 'app')), ...files(join(ROOT, 'src', 'ui')), ...files(join(ROOT, 'src', 'platform'))]
  .map((p) => ({ path: relative(ROOT, p).replace(/\\/g, '/'), text: readFileSync(p, 'utf8') }))
  .filter((f) => !DEV_ONLY.has(f.path));

/** words a person would read: a capitalised word, or two words */
const wordy = (s: string) => /^[A-Z][a-z]+$|[A-Za-z]{2,}\s+[A-Za-z]/.test(s);

describe('the phone’s screens: their text and their direction', () => {
  test('no screen reader label, hint, title or placeholder is written in English in the code', () => {
    const bad = sources.flatMap((f) => [...f.text.matchAll(/(accessibilityLabel|accessibilityHint|placeholder|title)="([^"]+)"/g)]
      .filter((m) => wordy(m[2]!)).map((m) => `${f.path}: ${m[0]}`));
    expect(bad).toEqual([]);
  });

  test('no error thrown on the phone carries an English sentence a screen could show', () => {
    const bad = sources.flatMap((f) => [...f.text.matchAll(/throw new Error\('([^']+)'\)/g)]
      .filter((m) => /^[A-Z][a-z]+ [a-z]+ /.test(m[1]!)).map((m) => `${f.path}: ${m[0]}`));
    expect(bad).toEqual([]);
  });

  test('no screen flips a row by the app’s language: `Screen` already set the direction, so it would flip twice', () => {
    const bad = sources.filter((f) => /rtl\s*\?\s*'row-reverse'\s*:\s*'row'/.test(f.text)).map((f) => f.path);
    expect(bad).toEqual([]);
  });
});
