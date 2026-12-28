import { describe, it } from '@effect/vitest';
import { Effect } from 'effect';
import { expect } from 'vitest';

import type { Entry } from './entry.ts';
import { findLinks } from './links.ts';

const entry = (component: string, marks?: readonly string[]): Entry => {
  const example = {
    name: `${component}/standard`,
    shows: 'Something',
    mount: () => Effect.void,
  };

  return {
    component,
    group: 'Pieces',
    file: 'button.cases.ts',
    example: marks === undefined ? example : { ...example, marks: () => Effect.succeed(marks) },
  };
};

describe('findLinks', () => {
  it.effect('links components by the marks they draw, whatever the case of the first letter', () =>
    Effect.gen(function* () {
      const entries = [entry('Card', ['card', 'button', 'other']), entry('Button', ['button'])];
      const links = yield* findLinks(entries, ['data-kit']);

      expect(links.get('Card')).toStrictEqual({ uses: ['Button'], usedIn: [] });
      expect(links.get('Button')).toStrictEqual({ uses: [], usedIn: ['Card'] });
    }),
  );

  it.effect('links nothing to an example that only a browser can draw', () =>
    Effect.gen(function* () {
      const links = yield* findLinks([entry('Field'), entry('Button', ['button'])], ['data-kit']);

      expect(links.get('Field')).toStrictEqual({ uses: [], usedIn: [] });
    }),
  );
});
