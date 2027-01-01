#!/usr/bin/env node
/**
 * Packs Labib's headless core as a runnable folder the image copies to /opt/labib/headless:
 *
 *   <out>/bin/labib-headless      the command (`labib-headless --data … --bots …`), a shell script around node
 *   <out>/lib/headless.mjs        the core, the control API and the heartbeat, bundled (apps/desktop/src/main/core with them)
 *   <out>/lib/bridge.mjs          the MCP bridge the agents are started with (packages/mcp-bridge)
 *   <out>/lib/office-mcp.mjs      the office tools of Labib's own agent (labib/packages/office-mcp), and <out>/catalogue the
 *                                 teams it hires from
 *   <out>/lib/voiceHost.cjs       the process that hears voice notes (voiceHost.mjs), TinyASR's .wasm files beside it
 *   <out>/package.json            what stays outside the bundle: Cua's driver (native) and the two ACP adapters, which
 *                                 the agent runtime starts as programs of their own
 *   <out>/node_modules            with --install: those, installed (npm; Cua brings its Linux driver as an optional package)
 *   <out>/LICENSE, NOTICE         Apache-2.0: Labib is built on AppuBot
 *
 * Usage: node apps/headless/scripts/pack.mjs [--out <dir>] [--install]      (default out: apps/headless/dist/bundle)
 */
import { execFileSync } from 'node:child_process';
import { chmodSync, copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { BUNDLE } from './bundleOptions.mjs';
import { packVoiceHost } from './voiceHost.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const pkgDir = resolve(here, '..');
const root = resolve(pkgDir, '..', '..');
const args = process.argv.slice(2);
const outFlag = args.indexOf('--out');
const out = resolve(outFlag >= 0 ? args[outFlag + 1] : join(pkgDir, 'dist', 'bundle'));

/** programs the agent runtime and the core load by name at run time: left out of the bundle, installed beside it */
const EXTERNAL = ['@trycua/cua-driver', '@agentclientprotocol/claude-agent-acp', '@agentclientprotocol/codex-acp'];

const desktop = JSON.parse(readFileSync(join(root, 'apps/desktop/package.json'), 'utf8'));
const headless = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8'));

rmSync(out, { recursive: true, force: true });
mkdirSync(join(out, 'lib'), { recursive: true });
mkdirSync(join(out, 'bin'), { recursive: true });

// the bridge the agents are started with: built by its own package
execFileSync('node', ['build.mjs'], { cwd: join(root, 'packages/mcp-bridge'), stdio: 'inherit' });
copyFileSync(join(root, 'packages/mcp-bridge/dist/bridge.mjs'), join(out, 'lib/bridge.mjs'));

execFileSync('node', ['build.mjs'], { cwd: join(root, 'labib/packages/office-mcp'), stdio: 'inherit' });
copyFileSync(join(root, 'labib/packages/office-mcp/dist/office-mcp.mjs'), join(out, 'lib/office-mcp.mjs'));
cpSync(join(root, 'labib/packages/catalogue/data'), join(out, 'catalogue'), { recursive: true });

await build({
  ...BUNDLE, entryPoints: [join(pkgDir, 'src/main.ts')], outfile: join(out, 'lib/headless.mjs'),
  external: [...EXTERNAL, 'bufferutil', 'utf-8-validate'],
  logLevel: 'info',
});

await packVoiceHost(join(out, 'lib'));

const dependencies = Object.fromEntries(EXTERNAL.map((n) => {
  const v = desktop.dependencies[n];
  if (!v) throw new Error(`apps/desktop/package.json does not list ${n}`);
  return [n, v];
}));
writeFileSync(join(out, 'package.json'), `${JSON.stringify({ name: 'labib-headless-bundle', version: headless.version, private: true, type: 'module', dependencies }, null, 2)}\n`);

const launcher = join(out, 'bin/labib-headless');
writeFileSync(launcher, '#!/bin/sh\nhere="$(cd "$(dirname "$0")/.." && pwd)"\nexec node "$here/lib/headless.mjs" "$@"\n');
chmodSync(launcher, 0o755);
for (const f of ['LICENSE', 'NOTICE']) if (existsSync(join(root, f))) cpSync(join(root, f), join(out, f));

if (args.includes('--install')) {
  execFileSync('npm', ['install', '--omit=dev', '--no-audit', '--no-fund', '--loglevel=error'], { cwd: out, stdio: 'inherit' });
}
console.log(`packed ${out}${args.includes('--install') ? '' : ' (run with --install to add node_modules)'}`);
