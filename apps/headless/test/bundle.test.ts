import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { afterAll, describe, expect, it } from 'vitest';
// @ts-expect-error a plain .mjs module beside pack.mjs
import { BUNDLE } from '../scripts/bundleOptions.mjs';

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
});
