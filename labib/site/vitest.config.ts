import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// the unit tests (test/*.test.ts); test/out.test.mjs checks the built site and runs with `pnpm check` after a build.
// The aliases are tsconfig.json's `paths`, for the tests that read a file which imports Labib's packages.
const at = (p: string): string => fileURLToPath(new URL(p, import.meta.url));
export default defineConfig({
  resolve: { alias: { '@labib/brand': at('../packages/brand/src/index.ts'), '@labib/avatar/core': at('../packages/avatar/src/core.ts'), '@': at('.') } },
  test: { include: ['test/**/*.test.ts'] },
});
