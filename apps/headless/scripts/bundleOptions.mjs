/**
 * How the headless core is bundled (`pack.mjs`), shared with the test that checks the bundle still works.
 *
 * keepNames: esbuild renames a class whose name clashes with a global (abort-controller's `AbortSignal` becomes
 * `AbortSignal2`), and node-fetch, which Telegram's grammy uses in Node, accepts a signal only when its class is named
 * `AbortSignal`: without it every Telegram call failed with "Expected signal to be an instanceof AbortSignal".
 */
export const BUNDLE = {
  bundle: true, platform: 'node', format: 'esm', target: 'node22', keepNames: true,
  // some dependencies are CommonJS and still `require` Node's own modules
  banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
};
