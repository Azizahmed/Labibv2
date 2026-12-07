/**
 * LABIB (owner, 2026-12-07, 5.png): with the window in English, a "Not sent" message still read «لم تُرسل · حاول مجددًا ·
 * عدّل · احذف», and a file card «فتح · تنزيل». Those rows are `memo`: after a switch of language their props hadn't
 * changed, so React kept the words they were drawn with. Every memo'd component in the renderer now follows the
 * language itself (`useLocale`, `useT` or `useWordsKey` in its body), so nothing on screen keeps the other language.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = join(__dirname, '..');

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return name === 'dev' ? [] : sources(p);
    return /\.tsx$/.test(name) && !/\.test\./.test(name) ? [p] : [];
  });
}

/** each `memo(function Name(...) {` in a file that draws words, and whether its first lines follow the language */
function memoBodies(src: string): { name: string; follows: boolean }[] {
  const out: { name: string; follows: boolean }[] = [];
  for (const m of src.matchAll(/memo\(function (\w+)\(/g)) {
    const rest = src.slice(m.index);
    const open = rest.search(/\)\s*\{\s*\n/);
    const body = rest.slice(open, open + 400);
    out.push({ name: m[1]!, follows: /use(Locale|T|WordsKey)\(\)/.test(body) });
  }
  return out;
}

describe('memo’d components follow the interface language', () => {
  it('each one that draws words subscribes to the language', () => {
    const missing: string[] = [];
    for (const file of sources(ROOT)) {
      const src = readFileSync(file, 'utf8');
      if (!/from '(\.\.\/)+lib\/i18n'|from '\.\/i18n'/.test(src)) continue;
      for (const b of memoBodies(src)) if (!b.follows) missing.push(`${file.slice(ROOT.length + 1)}: ${b.name}`);
    }
    expect(missing).toEqual([]);
  });
});
