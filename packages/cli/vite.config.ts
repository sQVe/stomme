import { defineConfig } from 'vite-plus';

import { format, lint, vitest } from '../style/src/style.ts';

export default defineConfig({
  lint: {
    extends: [lint, vitest],
    ignorePatterns: ['dist/**', 'tests/fixtures/**'],
  },
  fmt: {
    ...format,
    // Local agent state is not source and must not be reformatted. Fixtures keep their exact text.
    ignorePatterns: ['pnpm-lock.yaml', '.tau/**', 'dist/**', 'tests/fixtures/**'],
  },
  test: {
    include: ['src/**/*.test.ts', 'tests/**/*.test.ts'],
    exclude: ['tests/fixtures/**'],
    // Many tests start several Git processes, which passes the default 5 seconds on a busy runner.
    testTimeout: 20_000,
  },
});
