/**
 * Hosts (`ab-within`) are marked while a control inside them is expanded or shows keyboard focus, and the renderer
 * never goes back to Tailwind's has-* variants, which made every change to the page a full style pass.
 *
 * LABIB: the desktop tests run without a DOM (no happy-dom here), so only the source scans are kept.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = join(__dirname, '..');

/** the variant's name, built so Tailwind's scan of this file never finds it and writes its rules */
const HAS_VARIANT = new RegExp(`(^|[\\s'"\`:])(group-|peer-)?${'ha'}s-\\[`);

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    if (e.isDirectory()) return sources(p);
    return /\.(tsx?|css)$/.test(e.name) ? [p] : [];
  });
}

describe('no has-* variants', () => {
  it('the renderer uses ab-within marks instead of Tailwind has-* variants', () => {
    const hits = sources(SRC).flatMap((f) => readFileSync(f, 'utf8').split('\n').flatMap((line, i) => (HAS_VARIANT.test(line) ? [`${relative(SRC, f)}:${i + 1}`] : [])));
    expect(hits).toEqual([]);
  });

  it('CSS never matches :has() on bare focus or an expanded control (one keyed to a class, like .x:has(.y:focus-visible), stays cheap)', () => {
    const css = sources(SRC).filter((f) => f.endsWith('.css'));
    const hits = css.flatMap((f) => readFileSync(f, 'utf8').split('\n').flatMap((line, i) => (/:has\(\s*(:focus|\[aria-expanded)/.test(line) ? [`${relative(SRC, f)}:${i + 1}`] : [])));
    expect(hits).toEqual([]);
  });
});
