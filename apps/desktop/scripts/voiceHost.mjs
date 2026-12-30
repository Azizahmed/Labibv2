// The voice host (src/main/voiceHost.ts) is built on its own, as one self-contained file: out/main/voiceHost.js.
//
// It runs as an Electron-as-Node child from app.asar.unpacked (electron-builder.yml `asarUnpack`), so it can see only the
// files unpacked beside it, never main's out/main/index.js, which stays inside app.asar. Built as a second input of
// main's own build, it shared that build's chunks: under Rollup that was the chunks/ folder, unpacked too, but Rolldown
// (Vite 8, from 061c4c6) keeps its runtime helpers in the first entry, index.js, and starts the host with
// `require("./index.js")`, so every packaged host since 2026.1203.4 died with MODULE_NOT_FOUND (and in development it
// would have run the whole app's main code under plain Node). Built alone, it shares nothing with main, and
// `checkVoiceHost` fails the build when the file reaches for anything but Node's own modules.
import { builtinModules } from 'node:module';
import { copyFileSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

/** LABIB: TinyASR's builds, which the host reads from its own folder (voiceHostCore.ts `TINY_BUILDS`) */
const TINY_BUILDS = ['tinyasr-relaxed.wasm', 'tinyasr.wasm'];
const TINY_ASSETS = fileURLToPath(new URL('../../../labib/packages/dictation/assets/', import.meta.url));

/** What the built host requires that it couldn't load from app.asar.unpacked: every specifier but Node's own modules. */
export function voiceHostProblems(code) {
  const builtins = new Set(builtinModules);
  const problems = [];
  for (const m of code.matchAll(/\brequire\(\s*(["'`])([^"'`]+)\1\s*\)|\bimport\(\s*(["'`])([^"'`]+)\3\s*\)|\bfrom\s*(["'`])([^"'`]+)\5/g)) {
    const spec = m[2] ?? m[4] ?? m[6];
    const bare = spec.startsWith('node:') ? spec.slice(5) : spec;
    if (!builtins.has(bare)) problems.push(spec);
  }
  return [...new Set(problems)];
}

/** Throws when the built host at `file` requires anything it couldn't load beside itself in app.asar.unpacked. */
export function checkVoiceHost(file) {
  const problems = voiceHostProblems(readFileSync(file, 'utf8'));
  if (problems.length) {
    throw new Error(`${file} must be self-contained (it runs from app.asar.unpacked, where only it is), but it requires: ${problems.join(', ')}`);
  }
}

/** Builds src/main/voiceHost.ts into `<outDir>/voiceHost.js`, one CommonJS file with no chunks, and checks it. LABIB: with TinyASR beside it. */
export async function buildVoiceHost({ root, outDir, minify = true, logLevel = 'warn' }) {
  await build({
    configFile: false,
    root,
    logLevel,
    mode: 'production',
    build: {
      ssr: resolve(root, 'src/main/voiceHost.ts'),
      outDir,
      emptyOutDir: false,
      copyPublicDir: false,
      reportCompressedSize: false,
      minify,
      target: 'node22',
      rollupOptions: { output: { format: 'cjs', entryFileNames: 'voiceHost.js', codeSplitting: false } },
    },
  });
  const file = join(outDir, 'voiceHost.js');
  checkVoiceHost(file);
  for (const name of TINY_BUILDS) copyFileSync(join(TINY_ASSETS, name), join(outDir, name));
  return file;
}

/** For main's build in electron.vite.config.ts: builds the voice host beside main's output once main is written. */
export function voiceHostPlugin() {
  let root;
  let outDir;
  let minify;
  return {
    name: 'labib:voice-host',
    apply: 'build',
    configResolved(config) {
      root = config.root;
      outDir = resolve(config.root, config.build.outDir);
      minify = Boolean(config.build.minify);
    },
    // writeBundle runs after every build, also each rebuild of `electron-vite dev`
    async writeBundle() {
      await buildVoiceHost({ root, outDir, minify });
    },
  };
}
