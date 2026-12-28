import { uiLibrary } from '@sqve/stomme-ui-library/vite';
import { defineConfig } from 'vite-plus';

export default defineConfig({
  root: 'app',
  base: '/demo/',
  plugins: [
    uiLibrary({
      title: 'Rooted',
      examples: { Parts: '*.cases.ts' },
      tokens: ['tokens.css'],
      marks: ['data-part'],
    }),
  ],
});
