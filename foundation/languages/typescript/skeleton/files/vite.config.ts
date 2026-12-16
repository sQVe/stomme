import { {{styleImports}} } from '@sqve/stomme-style';
import { defineConfig } from 'vite-plus';

export default defineConfig({
  lint: {
    extends: [{{lintPresets}}],
    ignorePatterns: ['mods/**/main.js', 'mods/**/gpui-kit.d.ts'],
  },
  fmt: {
    ...format,
    ignorePatterns: [
      'pnpm-lock.yaml',
      'package.json',
      'AGENTS.md',
      'docs/stomme/**',
      'mods/**/main.js',
      'mods/**/gpui-kit.d.ts',
    ],
  },
  test: {
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx', 'mods/**/*.test.ts'],
  },
});
