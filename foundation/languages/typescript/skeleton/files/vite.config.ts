import { {{styleImports}} } from '@sqve/stomme-style';
import { defineConfig } from 'vite-plus';

export default defineConfig({
  lint: {
    extends: [{{lintPresets}}],
  },
  fmt: {
    ...format,
    ignorePatterns: ['pnpm-lock.yaml', 'package.json', 'AGENTS.md', 'docs/stomme/**'],
  },
  test: {
    include: [
      'src/**/*.test.ts',
      'src/**/*.test.tsx',
      'tests/**/*.test.ts',
      'tests/**/*.test.tsx',
    ],
  },
});
