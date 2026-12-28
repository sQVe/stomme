import { uiLibrary } from '@sqve/stomme-ui-library/vite';
import { defineConfig } from 'vite-plus';

export default defineConfig({
  plugins: [
    uiLibrary({
      title: 'Demo',
      examples: { Pieces: 'kit/*.cases.ts', Charts: ['charts/*.cases.ts'] },
      styles: ['kit/kit.css'],
      tokens: ['kit/tokens.css'],
      setup: 'setUp.ts',
      marks: ['data-kit'],
      skippedAxeRules: ['label-content-name-mismatch'],
    }),
  ],
});
