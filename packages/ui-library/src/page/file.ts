import { Effect } from 'effect';

import type { Entry } from '../entry.ts';
import { button } from './elements.ts';

/** Only a secure address may copy, so not one of another machine without HTTPS. */
const copy = (path: string) =>
  Effect.tryPromise(() => navigator.clipboard.writeText(path)).pipe(
    Effect.as(true),
    Effect.orElseSucceed(() => false),
  );

/** One button for each file that holds the shown examples. */
export const fileButtons = (entries: readonly Entry[], folder: string): readonly HTMLElement[] =>
  [...new Set(entries.map(({ file }) => file))].map((file) => {
    const path = `${folder}/${file}`;
    const text = `Copy path: ${file}`;

    const showResult = Effect.gen(function* () {
      const isCopied = yield* copy(path);

      // The whole path can still be read when it cannot be copied.
      element.textContent = isCopied ? `Copied: ${file}` : path;

      if (isCopied) {
        yield* Effect.sleep('2 seconds');

        element.textContent = text;
      }
    });

    const element = button('library-file', text, () => {
      Effect.runFork(showResult);
    });

    element.title = 'Copy the path of the file with these examples';

    return element;
  });
