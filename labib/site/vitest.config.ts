import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// the unit tests (test/*.test.ts); test/out.test.mjs checks the built site and runs with `pnpm check` after a build.
// The aliases are tsconfig.json's `paths`, for the tests that read a file which imports Labib's packages.
const at = (p: string): string => fileURLToPath(new URL(p, import.meta.url));
export default defineConfig({
  resolve: {
    alias: [
      { find: '@labib/brand', replacement: at('../packages/brand/src/index.ts') },
      { find: '@labib/avatar/core', replacement: at('../packages/avatar/src/core.ts') },
      { find: '@labib/ui/words/settings', replacement: at('../packages/ui/src/words/settings.ts') },
      { find: /^@appubot\/chat-core\/(.*)$/, replacement: at('../../packages/chat-core/src/') + '$1.ts' },
      { find: '@appubot/protocol', replacement: at('../../packages/protocol/src/voiceModels.ts') },
      { find: 'zod', replacement: at('lib/zod.ts') },
      { find: '@', replacement: at('.') },
    ],
  },
  test: { include: ['test/**/*.test.ts'] },
});
