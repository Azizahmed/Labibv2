#!/usr/bin/env node
/**
 * The edit budget (docs/PLAN.md, section 8.5, rule 1): every file of AppuBot's that Labib changes, adds beside or
 * deletes must be listed in docs/UPSTREAM.md, so a merge from upstream never meets a change nobody knew about.
 *
 * Compares the working tree (commits and uncommitted changes alike) with the pristine upstream branch:
 *  - a path under Labib's own folders that upstream does not have is Labib's: free;
 *  - a file that is exactly the rebrand of its upstream version (rebrand.mjs) is mechanical: free;
 *  - any other changed, added or deleted path must be a row of UPSTREAM.md's register (`| \`path\` | ... |`).
 *
 * It then runs marker-check.mjs: every changed block in a registered file carries a `LABIB:` marker (`--no-markers`
 * skips that part).
 *
 * Usage: node labib/scripts/upstream-guard.mjs [--base <ref>] [--no-markers]   (default ref: `refs/heads/upstream`, or LABIB_UPSTREAM_REF)
 * Exit 0 when every change is accounted for, 1 when one is not, 2 when git fails.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { rebrandFile } from './rebrand.mjs';
import { unmarkedBlocks } from './marker-check.mjs';

const OWN_PREFIXES = ['labib/', 'apps/headless/', 'docs/'];
const REGISTER = 'docs/UPSTREAM.md';

const args = process.argv.slice(2);
const baseIdx = args.indexOf('--base');
const base = baseIdx >= 0 ? args[baseIdx + 1] : process.env.LABIB_UPSTREAM_REF || 'refs/heads/upstream';

function git(...a) {
  try {
    return execFileSync('git', a, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  } catch (e) {
    console.error(`upstream-guard: git ${a.join(' ')} failed: ${e.message}`);
    process.exit(2);
  }
}

const root = git('rev-parse', '--show-toplevel').trim();
process.chdir(root);

const inBase = new Set(git('ls-tree', '-r', '--name-only', '-z', base).split('\0').filter(Boolean));

const changed = new Map(); // path -> status letter
for (const line of git('diff', '--no-renames', '--name-status', '-z', base).split('\0').reduce((acc, part, i, all) => {
  if (i % 2 === 0 && part) acc.push([part, all[i + 1]]);
  return acc;
}, [])) {
  const [status, path] = line;
  if (path) changed.set(path, status);
}
for (const path of git('ls-files', '--others', '--exclude-standard', '-z').split('\0').filter(Boolean)) changed.set(path, 'A');

const registered = new Set();
if (existsSync(join(root, REGISTER))) {
  for (const m of readFileSync(join(root, REGISTER), 'utf8').matchAll(/^\|\s*`([^`]+)`\s*\|/gm)) registered.add(m[1]);
}

const isOwn = (p) => OWN_PREFIXES.some((pre) => p.startsWith(pre)) && !inBase.has(p);
const isRebrand = (p) => {
  if (!inBase.has(p) || !existsSync(join(root, p))) return false;
  const made = rebrandFile(p, execFileSync('git', ['show', `${base}:${p}`], { maxBuffer: 256 * 1024 * 1024 }));
  return !!made && made.equals(readFileSync(join(root, p)));
};
const rebranded = [...changed.keys()].filter((p) => !isOwn(p) && !registered.has(p) && isRebrand(p));
const mechanical = new Set(rebranded);
const unregistered = [...changed].filter(([p]) => !isOwn(p) && !registered.has(p) && !mechanical.has(p));
const stale = [...registered].filter((p) => !changed.has(p));

const own = [...changed.keys()].filter(isOwn).length;
console.log(`upstream-guard: base ${base}, ${changed.size} changed paths (${own} Labib's own, ${mechanical.size} rebranded, ${changed.size - own - mechanical.size - unregistered.length} registered)`);
for (const p of stale) console.log(`  note: ${p} is registered but no longer differs from upstream; remove its row`);
if (unregistered.length) {
  console.error(`upstream-guard: ${unregistered.length} change(s) to AppuBot's files are not in ${REGISTER}:`);
  for (const [p, s] of unregistered) console.error(`  ${s} ${p}`);
  process.exit(1);
}
if (!args.includes('--no-markers')) {
  const blocks = unmarkedBlocks(base);
  if (blocks.length) {
    console.error(`upstream-guard: ${blocks.length} changed block(s) in registered AppuBot files have no LABIB: marker (node labib/scripts/marker-check.mjs --list):`);
    for (const b of blocks.slice(0, 40)) console.error(`  ${b.path}:${b.line}  ${b.text}`);
    if (blocks.length > 40) console.error(`  … and ${blocks.length - 40} more`);
    process.exit(1);
  }
  console.log('upstream-guard: every changed block is marked LABIB:');
}
console.log('upstream-guard: ok');
