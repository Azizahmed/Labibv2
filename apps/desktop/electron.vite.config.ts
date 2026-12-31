import { defineConfig, externalizeDepsPlugin } from 'electron-vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { resolve } from 'node:path';
import { noticesPlugin } from './scripts/notices.mjs';
import { voiceHostPlugin } from './scripts/voiceHost.mjs';

// Everything we ship is minified and has no source maps (a map carries the whole original source, and electron-builder.yml's
// `!**/*.map` didn't keep main's out of the installer): the app's own code isn't readable in it, like other production
// Electron apps.
// That also drops the license comments, so each build notes the packages it bundled and the renderer's, built last,
// writes THIRD_PARTY_NOTICES.txt (scripts/notices.mjs), which electron-builder.yml ships as a plain file.
export default defineConfig({
  main: {
    // LABIB: '@labib/wiring', '@labib/ui' (strings imported by @labib/accounts), '@labib/tasks' (bots.ts's TASKS_INSTRUCTION), '@labib/dictation' (voiceHostCore.ts's RecordingEar) and '@labib/bridge' (Labib in Chrome) are TypeScript source in the workspace, so they are bundled like the other workspace packages
    plugins: [externalizeDepsPlugin({ exclude: ['@appubot/protocol', '@appubot/agent-runtime', '@appubot/client', '@appubot/theme', '@appubot/chat-core', '@labib/avatar', '@labib/genui', '@labib/ui', '@labib/wiring', '@labib/tasks', '@labib/doc-output', '@labib/notes', '@labib/meetings', '@labib/knowledge', '@labib/outward', '@labib/jadawel', '@labib/bridge', '@labib/file-access', '@labib/dictation', '@modelcontextprotocol/sdk'] /* LABIB: its TypeScript source is bundled, as the protocol that imports it */ }), noticesPlugin('main'), voiceHostPlugin()],
    resolve: { alias: { '@main': resolve('src/main') } },
    // voiceHost, the process that runs the speech models (core/services/voiceEngine.ts forks out/main/voiceHost.js), is
    // not an input here: it runs from app.asar.unpacked, so voiceHostPlugin builds it on its own as one self-contained
    // file and fails the build if it requires anything else (scripts/voiceHost.mjs)
    build: { rollupOptions: { input: { index: resolve('src/main/index.ts') }, external: ['@1password/sdk', '@appubot/whatsapp'] }, minify: true },
  },
  preload: {
    plugins: [externalizeDepsPlugin(), noticesPlugin('preload')],
    build: { rollupOptions: { input: { index: resolve('src/preload/index.ts') } }, minify: true },
  },
  renderer: {
    plugins: [react(), tailwindcss(), noticesPlugin('renderer', { write: true })],
    resolve: { alias: { '@': resolve('src/renderer/src') } },
    build: { rollupOptions: { input: { index: resolve('src/renderer/index.html') } }, minify: true },
  },
});
