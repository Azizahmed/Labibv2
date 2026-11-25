import { defineConfig } from 'vitest/config';

// Only the app's logic (src/core) is tested here: it imports nothing from React Native or Expo, so plain Node runs it.
export default defineConfig({
  test: { include: ['src/core/**/*.test.ts'], environment: 'node' },
});
