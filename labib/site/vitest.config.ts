import { defineConfig } from 'vitest/config';

// the unit tests (test/*.test.ts); test/out.test.mjs checks the built site and runs with `pnpm check` after a build
export default defineConfig({ test: { include: ['test/**/*.test.ts'] } });
