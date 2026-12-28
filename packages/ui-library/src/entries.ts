import type { Entry } from './entry.ts';

const missingPlugin = (): readonly Entry[] => {
  throw new Error('Add `uiLibrary()` from `@sqve/stomme-ui-library/vite` to `plugins` in Vite.');
};

/** Every example of the project. The Vite plugin puts the real list in place of this module. */
export const entries: readonly Entry[] = missingPlugin();
