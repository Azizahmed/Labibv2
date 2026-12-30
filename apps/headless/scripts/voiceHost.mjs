/**
 * The voice host of a cloud computer: the desktop's own (apps/desktop/src/main/voiceHost.ts), as one file beside the core
 * with TinyASR's two builds, so a voice note from Telegram or WhatsApp, an agent's audio file and the Chrome extension's
 * dictation are heard on the computer itself. No sherpa-onnx here: it hears Arabic and English.
 */
import { copyFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
/** its name beside headless.mjs (src/config.ts looks for it there) */
export const VOICE_HOST = 'voiceHost.cjs';

/** Writes the host and what it reads into `outDir`; returns the host's path. */
export async function packVoiceHost(outDir) {
  const outfile = join(outDir, VOICE_HOST);
  await build({ entryPoints: [join(root, 'apps/desktop/src/main/voiceHost.ts')], outfile, bundle: true, platform: 'node', format: 'cjs', target: 'node22', logLevel: 'error' });
  for (const name of ['tinyasr-relaxed.wasm', 'tinyasr.wasm']) copyFileSync(join(root, 'labib/packages/dictation/assets', name), join(outDir, name));
  return outfile;
}
