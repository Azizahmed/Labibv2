#!/usr/bin/env node
/**
 * Every changed block in an AppuBot file Labib changed by hand carries a `LABIB:` marker (Rasikh's SOUL #1, the
 * upstream-edit skill's step 3), so a merge from upstream meets nothing unexplained.
 *
 * For each path registered in docs/UPSTREAM.md that upstream also has, the file is compared with what the rebrand makes
 * of upstream's version (rebrand.mjs: those changes are mechanical and need no marker). Each changed block (a diff hunk)
 * must have `LABIB:` on one of its added lines, or within `NEAR` lines above or below it in the current file (a
 * marker on the line before a block, or a deletion marked where it was). The marker's comment form is the file's own:
 * `// LABIB:`, `{/* LABIB: … *\/}`, `# LABIB:` or `<!-- LABIB: -->`.
 *
 * Exempt: JSON files and lockfiles (they can't hold a comment), files Labib adds beside AppuBot's (all Labib's), deleted
 * files (their row says so), and pictures.
 *
 * Usage: node labib/scripts/marker-check.mjs [--base <ref>] [--list]   (exit 1 when a block has no marker)
 *   --list prints every unmarked block (path:line and its first changed line), not only the count per file.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { registeredPaths, rebrandFile, upstreamBytes, ROOT } from './rebrand.mjs';

/** how far from a block a marker may sit */
export const NEAR = 3;
const EXEMPT = /(\.json|\.lock|pnpm-lock\.yaml|\.png|\.jpe?g|\.gif|\.webp|\.ico|\.icns|\.bmp|\.tiff|\.svg|\.woff2?|\.ttf|\.car)$/i;
const MARK = /LABIB:/;

/** The changed blocks of `after` against `before`, as `{ start, count, added }` in `after`'s lines (1-based). */
export function hunks(before, after) {
  const dir = mkdtempSync(join(tmpdir(), 'labib-marker-'));
  try {
    const a = join(dir, 'a');
    const b = join(dir, 'b');
    writeFileSync(a, before);
    writeFileSync(b, after);
    let out = '';
    try {
      out = execFileSync('git', ['diff', '--no-index', '--no-color', '-U0', a, b], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    } catch (e) {
      out = e.stdout?.toString() ?? ''; // exit 1: they differ
    }
    const found = [];
    let cur = null;
    for (const line of out.split('\n')) {
      const m = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/.exec(line);
      if (m) {
        cur = { start: Number(m[1]), count: m[2] === undefined ? 1 : Number(m[2]), added: [], removed: [] };
        found.push(cur);
      } else if (cur && line.startsWith('+') && !line.startsWith('+++')) cur.added.push(line.slice(1));
      else if (cur && line.startsWith('-') && !line.startsWith('---')) cur.removed.push(line.slice(1));
    }
    return found;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Whether a block is marked: on an added line, or within NEAR lines of it in the current file. */
export function marked(h, lines) {
  if (h.added.some((l) => MARK.test(l))) return true;
  // a pure deletion's `start` is the line before it; an addition's block is start..start+count-1
  const first = h.count === 0 ? h.start : h.start;
  const last = h.count === 0 ? h.start + 1 : h.start + h.count - 1;
  for (let i = Math.max(1, first - NEAR); i <= Math.min(lines.length, last + NEAR); i++) if (MARK.test(lines[i - 1] ?? '')) return true;
  return false;
}

/** Every unmarked block in the registered files: `[{ path, line, text }]`. */
export function unmarkedBlocks(base = 'refs/heads/upstream') {
  const out = [];
  for (const path of [...registeredPaths()].sort()) {
    if (EXEMPT.test(path)) continue;
    const full = join(ROOT, path);
    if (!existsSync(full)) continue; // deleted: its row says so
    const up = upstreamBytes(path, base);
    if (!up) continue; // added beside AppuBot's: Labib's own
    const before = (rebrandFile(path, up) ?? up).toString('utf8');
    const after = readFileSync(full, 'utf8');
    if (before === after) continue;
    const lines = after.split('\n');
    for (const h of hunks(before, after)) {
      // a block whose only change is blank lines or whitespace is no change of meaning
      if (h.added.join('').trim() === h.removed.join('').trim()) continue;
      if (!marked(h, lines)) out.push({ path, line: h.start, text: (h.added.find((l) => l.trim()) ?? `(removed) ${h.removed.find((l) => l.trim()) ?? ''}`).trim().slice(0, 120) });
    }
  }
  return out;
}

function main() {
  const args = process.argv.slice(2);
  const i = args.indexOf('--base');
  const base = i >= 0 ? args[i + 1] : process.env.LABIB_UPSTREAM_REF || 'refs/heads/upstream';
  const blocks = unmarkedBlocks(base);
  if (!blocks.length) {
    console.log('marker-check: ok (every changed block in a registered AppuBot file has a LABIB: marker)');
    return;
  }
  const byFile = new Map();
  for (const b of blocks) byFile.set(b.path, [...(byFile.get(b.path) ?? []), b]);
  console.error(`marker-check: ${blocks.length} changed block(s) in ${byFile.size} AppuBot file(s) have no LABIB: marker:`);
  for (const [path, bs] of byFile) {
    if (args.includes('--list')) for (const b of bs) console.error(`  ${path}:${b.line}  ${b.text}`);
    else console.error(`  ${path} (${bs.length}: line ${bs.map((b) => b.line).join(', ')})`);
  }
  process.exit(1);
}

if (process.argv[1] && process.argv[1].endsWith('marker-check.mjs')) main();
