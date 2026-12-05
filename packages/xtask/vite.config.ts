import { defineConfig } from 'vite-plus';

import { format, lint, vitest } from '../style/src/index.ts';

export default defineConfig({
  lint: {
    extends: [lint, vitest],
  },
  fmt: {
    ...format,
    // Local agent state is not source and must not be reformatted.
    ignorePatterns: ['pnpm-lock.yaml', '.tau/**'],
  },
  test: {
    include: ['src/**/*.test.ts', 'tests/**/*.test.ts'],
  },
});
