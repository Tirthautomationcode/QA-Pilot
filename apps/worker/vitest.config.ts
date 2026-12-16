import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Tests never call a real AI; ai.int.test.ts injects a fake provider instead.
    env: { AI_PROVIDER: 'none' },
  },
});
