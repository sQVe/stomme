import { Effect } from 'effect';

import type { Entry } from './entry.ts';

export interface Links {
  readonly uses: readonly string[];
  readonly usedIn: readonly string[];
}

export interface ListedExample extends Links {
  readonly name: string;
  readonly component: string;
  readonly group: string;
  readonly shows: string;
  readonly address: string;
  readonly file: string;
}

const isMarkOf = (component: string, mark: string) =>
  component.toLowerCase() === mark.toLowerCase();

/** Read from what the examples draw, so a component counts only if an example shows it. */
export const findLinks = Effect.fn('findLinks')(function* (
  entries: readonly Entry[],
  attributes: readonly string[],
): Effect.fn.Return<ReadonlyMap<string, Links>> {
  const components = [...new Set(entries.map(({ component }) => component))];

  const drawn = yield* Effect.forEach(entries, ({ example, component }) => {
    const marks = example.marks?.(attributes) ?? Effect.succeed([]);

    return Effect.map(marks, (found) => ({ component, marks: found }));
  });

  const isUsedIn = (piece: string, user: string) =>
    piece !== user &&
    drawn.some(
      ({ component, marks }) => component === user && marks.some((mark) => isMarkOf(piece, mark)),
    );

  return new Map(
    components.map((component): [string, Links] => [
      component,
      {
        uses: components.filter((piece) => isUsedIn(piece, component)),
        usedIn: components.filter((user) => isUsedIn(component, user)),
      },
    ]),
  );
});

/** What `list.json` holds, for tools that cannot run the page. */
export const listExamples = Effect.fn('listExamples')(function* (
  entries: readonly Entry[],
  attributes: readonly string[],
  address: string,
): Effect.fn.Return<readonly ListedExample[]> {
  const links = yield* findLinks(entries, attributes);

  return entries.map(({ example, component, group, file }) => {
    const { uses, usedIn } = links.get(component) ?? { uses: [], usedIn: [] };
    const { name, shows } = example;
    const query = new URLSearchParams({ example: name }).toString();

    return { name, component, group, shows, uses, usedIn, file, address: `${address}?${query}` };
  });
});
