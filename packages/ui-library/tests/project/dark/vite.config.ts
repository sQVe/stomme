import { uiLibrary } from '@sqve/stomme-ui-library/vite';
import { defineConfig } from 'vite-plus';

export default defineConfig({
  plugins: [uiLibrary({ title: 'Dark', examples: { Parts: '*.cases.ts' }, styles: ['dark.css'] })],
});
