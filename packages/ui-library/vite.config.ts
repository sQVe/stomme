import { defineConfig } from 'vite-plus';

import { effectUi, format, lint, vitest } from '../style/src/style.ts';

export default defineConfig({
  lint: {
    extends: [lint, effectUi, vitest],
    // The projects need the packed package, so the tests compile them once it is installed.
    ignorePatterns: ['dist/**', 'tests/project/**'],
  },
  fmt: {
    ...format,
    ignorePatterns: ['dist/**'],
  },
  test: {
    include: ['src/**/*.test.ts', 'tests/**/*.test.ts'],
    globalSetup: ['tests/packedConsumer.ts'],
    // The browser tests start servers and browsers, which takes seconds on a busy runner.
    testTimeout: 120_000,
  },
});
