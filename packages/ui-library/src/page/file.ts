import type { Entry } from '../entry.ts';
import { button } from './elements.ts';

/** Vite opens the file in the editor that runs on this machine. */
const openInEditor = (folder: string, base: string, file: string) => {
  const query = new URLSearchParams({ file: `${folder}/${file}` });

  navigator.sendBeacon(`${base}__open-in-editor?${query.toString()}`);
};

/** One button for each file that holds the shown examples. */
export const fileButtons = (
  entries: readonly Entry[],
  folder: string,
  base: string,
): readonly HTMLElement[] =>
  [...new Set(entries.map(({ file }) => file))].map((file) => {
    const open = button('library-file', `Edit ${file}`, () => {
      openInEditor(folder, base, file);
    });

    open.title = 'Open the file with these examples in your editor';

    return open;
  });
