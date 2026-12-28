import { uiLibrary } from '@sqve/stomme-ui-library/vite';
import { defineConfig } from 'vite-plus';

export default defineConfig({
  plugins: [
    uiLibrary({
      title: 'Faulty',
      examples: { Pieces: '*.cases.ts' },
      styles: ['faulty.css'],
      tokens: ['faulty.css'],
    }),
  ],
});
