import { fork } from 'node:child_process';
import { existsSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { runInNewContext } from 'node:vm';
import { build } from 'esbuild';
import { afterAll, describe, expect, it } from 'vitest';
// @ts-expect-error a plain .mjs module beside pack.mjs
import { BUNDLE } from '../scripts/bundleOptions.mjs';
// @ts-expect-error a plain .mjs module beside pack.mjs
import { VOICE_HOST, packVoiceHost } from '../scripts/voiceHost.mjs';
import { parseConfig } from '../src/config';

/** grammy as the desktop app installs it: its own abort-controller and node-fetch resolve from there */
const grammy = realpathSync(resolve(__dirname, '../../desktop/node_modules/grammy'));

describe('the headless bundle', () => {
  const dir = mkdtempSync(join(tmpdir(), 'labib-bundle-'));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it('keeps class names, so Telegram\'s fetch (node-fetch) still takes grammy\'s abort signal', async () => {
    const outfile = join(dir, 'probe.mjs');
    await build({
      ...BUNDLE, outfile, logLevel: 'error',
      stdin: {
        resolveDir: grammy, sourcefile: 'probe.ts', loader: 'ts',
        // the global name in this file makes esbuild rename the polyfill's class, as the whole core does
        contents: `import { AbortController, fetch } from './out/shim.node.js';
          const native = AbortSignal;
          export const signalName = new AbortController().signal.constructor.name;
          export const nativeName = native.name;
          export function request() { return new (fetch as any).Request('http://127.0.0.1/', { signal: new AbortController().signal }); }`,
      },
    });
    const m = await import(pathToFileURL(outfile).href);
    expect(m.nativeName).toBe('AbortSignal');
    expect(m.signalName).toBe('AbortSignal');
    expect(() => m.request()).not.toThrow();
  });

  it('carries the voice host with TinyASR beside it, where the core looks for it', async () => {
    await packVoiceHost(dir);
    for (const f of [VOICE_HOST, 'tinyasr-relaxed.wasm', 'tinyasr.wasm']) expect(existsSync(join(dir, f)), f).toBe(true);
    const env = { LABIB_CLOUD_CONTROL_TOKEN: 'x'.repeat(16) };
    const args = ['--data', join(dir, 'data'), '--bots', join(dir, 'bots')];
    const { voiceHostPath } = parseConfig(args, env, dir);
    expect(voiceHostPath).toBe(join(dir, VOICE_HOST));
    expect(parseConfig(args, env, join(dir, 'elsewhere')).voiceHostPath).toBeUndefined();
    const child = fork(voiceHostPath!, [], { serialization: 'advanced', stdio: ['ignore', 'ignore', 'ignore', 'ipc'] });
    try {
      const answer = await new Promise((ok, no) => { child.once('message', ok); child.once('exit', (code) => no(new Error(`exited (${code})`))); child.send({ id: 1, type: 'tiny.warm', modelDir: join(dir, 'no-model'), languages: ['ar', 'en'] }); });
      // it runs; only the model isn't downloaded here
      expect(answer).toMatchObject({ id: 1, error: 'model-load-failed' });
    } finally { child.kill(); }
  });

  it('leaves the page reader able to run in a page, which has none of the bundle\'s helpers', async () => {
    // `keepNames` wraps every function in the bundle's own `__name(…)`, also inside `pageTools`, whose text the page
    // tools send to the page (@labib/webmcp outline.ts): on a cloud computer every web_read failed with "__name is not
    // defined" until the text brought its own
    const outfile = join(dir, 'reader.mjs');
    await build({
      ...BUNDLE, outfile, logLevel: 'error',
      stdin: { resolveDir: __dirname, sourcefile: 'reader.ts', loader: 'ts', contents: `export { pageToolsCode } from '../../../labib/packages/webmcp/src/outline';` },
    });
    const m = await import(pathToFileURL(outfile).href) as { pageToolsCode: (op: unknown) => string };
    const code = m.pageToolsCode({ op: 'read', maxChars: 100, maxItems: 5 });
    expect(code).toContain('__name('); // the bundle did wrap the reader's functions: the case under test
    // a page's world: a document, and nothing of the bundle's
    let failure = '';
    try { runInNewContext(code, {}); } catch (e) { failure = String(e); }
    expect(failure).not.toContain('__name'); // what is left to fail on is the page itself, which this bare world lacks
  });
});
