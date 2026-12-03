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
 * A block inside a string or a template literal (a generated text, a prompt) is marked where that literal starts, as is
 * one inside JSX text, where a comment would become part of the text (`markerLine`).
 *
 * Exempt: JSON files and lockfiles (they can't hold a comment), plain-text files with no comment form (NOTICE), files
 * Labib adds beside AppuBot's (all Labib's), deleted files (their row says so), and pictures. A file Labib replaced
 * whole says so once at its top: `LABIB: whole file` in its first five lines.
 *
 * Usage: node labib/scripts/marker-check.mjs [--base <ref>] [--list]   (exit 1 when a block has no marker)
 *   --list prints every unmarked block (path:line and its first changed line), not only the count per file.
 */
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { registeredPaths, rebrandFile, upstreamBytes, ROOT } from './rebrand.mjs';

/** how far from a block a marker may sit */
export const NEAR = 3;
const EXEMPT = /(^NOTICE$|^LICENSE$|\.json|\.lock|pnpm-lock\.yaml|\.png|\.jpe?g|\.gif|\.webp|\.ico|\.icns|\.bmp|\.tiff|\.svg|\.woff2?|\.ttf|\.car)$/i;
const MARK = /LABIB:/;
const WHOLE = /LABIB: whole file/;
const babelParser = createRequire(join(ROOT, 'package.json'))('@babel/parser');
const CODE = /\.(ts|tsx|mts|mjs|js)$/;

/**
 * The line a marker for `line` (1-based) goes on, in a code file: `line` itself, or, when it starts inside a string, a
 * template literal or JSX text (where a comment would become part of the text), the line where that literal starts.
 * Also says whether the marker sits among JSX children (`{/* LABIB: … *\/}`) rather than code (`// LABIB: …`).
 */
export function markerLine(path, src, line) {
  if (!CODE.test(path)) return { line, jsx: false };
  const plugins = ['decorators-legacy'];
  if (path.endsWith('.ts') || path.endsWith('.tsx') || path.endsWith('.mts')) plugins.push('typescript');
  if (path.endsWith('.tsx') || path.endsWith('.jsx')) plugins.push('jsx');
  const ast = babelParser.parse(src, { sourceType: 'unambiguous', errorRecovery: true, plugins });
  const lines = src.split('\n');
  const lineStarts = [0];
  for (let i = 0; i < lines.length - 1; i++) lineStarts.push(lineStarts[i] + lines[i].length + 1);
  const lineOf = (pos) => {
    let lo = 0;
    let hi = lineStarts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (lineStarts[mid] <= pos) lo = mid;
      else hi = mid - 1;
    }
    return lo + 1;
  };
  for (let guard = 0; guard < 50; guard++) {
    const at = Math.min(Math.max(line, 1), lines.length);
    const text = lines[at - 1] ?? '';
    const off = lineStarts[at - 1] + (text.length - text.trimStart().length);
    let literal = null;
    let jsx = false;
    const visit = (n) => {
      if (!n || typeof n !== 'object') return;
      if (typeof n.start === 'number' && typeof n.end === 'number' && (off < n.start || off >= n.end)) return;
      const t = n.type;
      const isLit = t === 'StringLiteral' || t === 'DirectiveLiteral' || t === 'TemplateLiteral' || t === 'RegExpLiteral' || t === 'JSXText';
      if (isLit && n.start < off && !literal) literal = n;
      if (t === 'JSXElement') {
        if (n.closingElement) {
          const open = n.openingElement;
          const close = n.closingElement;
          // among its children: JSX; inside its opening tag's attributes: code; at its very start: its parent's say
          if (off >= open.end && off <= close.start) jsx = true;
          else if (off > open.start && off < open.end) jsx = false;
        } else if (off > n.start) {
          // a self-closing tag's attributes: code
          jsx = false;
        }
      } else if (t === 'JSXFragment') {
        const open = n.openingFragment;
        const close = n.closingFragment;
        if (off >= open.end && off <= close.start) jsx = true;
        else if (off > open.start && off < open.end) jsx = false;
      } else if (t === 'JSXExpressionContainer' || t === 'JSXSpreadChild') {
        // inside braces: code
        if (off > n.start) jsx = false;
      }
      for (const [k, v] of Object.entries(n)) {
        if (k === 'loc' || k === 'start' || k === 'end' || k === 'tokens' || k === 'comments' || k === 'extra') continue;
        if (Array.isArray(v)) {
          for (const item of v) if (item && typeof item.type === 'string') visit(item);
        } else if (v && typeof v.type === 'string') {
          visit(v);
        }
      }
    };
    visit(ast.program);
    if (!literal) return { line: at, jsx };
    const start = lineOf(literal.start);
    if (start >= at) return { line: at, jsx };
    line = start;
  }
  return { line, jsx: false };
}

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

/** Whether a block is marked: on an added line, or within NEAR lines of it (or of the line its marker goes on). */
export function marked(h, lines, anchor) {
  if (h.added.some((l) => MARK.test(l))) return true;
  if (anchor !== undefined) for (let i = Math.max(1, anchor - NEAR); i <= Math.min(lines.length, anchor + NEAR); i++) if (MARK.test(lines[i - 1] ?? '')) return true;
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
    if (lines.slice(0, 5).some((l) => WHOLE.test(l))) continue;
    for (const h of hunks(before, after)) {
      // a block whose only change is blank lines or whitespace is no change of meaning
      if (h.added.join('').trim() === h.removed.join('').trim()) continue;
      const at = h.count === 0 ? h.start + 1 : h.start;
      if (!marked(h, lines, markerLine(path, after, at).line)) out.push({ path, line: h.start, text: (h.added.find((l) => l.trim()) ?? `(removed) ${h.removed.find((l) => l.trim()) ?? ''}`).trim().slice(0, 120) });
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
