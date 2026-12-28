import { describe, it } from '@effect/vitest';
import { Effect, Schema } from 'effect';
import { HtmlLocator } from 'effect/ui/html/testing';
import { expect } from 'vitest';

import { isEffectUiExample, viewExamplesOf } from './effectUi.ts';
import type { EffectUiExample } from './effectUi.ts';
import { builtExamplesOf } from './example.ts';

const example = viewExamplesOf('Note', Schema.String);
const heading = HtmlLocator.role('heading', { name: 'Hello' });

const problemsOf = ({ check }: EffectUiExample) => check ?? Effect.succeed(['It has no check.']);

describe('viewExamplesOf', () => {
  it.effect('has no problem when it shows what it must', () =>
    Effect.gen(function* () {
      const note = example('standard', 'Hello', 'A title.', (h, text) => h.h2(text), heading);

      expect(note.name).toBe('Note/standard');
      expect(yield* problemsOf(note)).toStrictEqual([]);
    }),
  );

  it.effect('names what it does not show', () =>
    Effect.gen(function* () {
      const note = example('standard', 'Bye', 'A title.', (h, text) => h.h2(text), heading);

      expect(yield* problemsOf(note)).toStrictEqual([
        'It must show one element with role "heading", name "Hello", but shows 0.',
      ]);
    }),
  );

  it.effect('reports a view that throws', () =>
    Effect.gen(function* () {
      const note = example('standard', 'Hello', 'A title.', () => {
        throw new Error('No data came');
      });

      const problems = yield* problemsOf(note);

      expect(problems.join('\n')).toContain('No data came');
    }),
  );

  it.effect('reads the marks in what it draws', () =>
    Effect.gen(function* () {
      const note = example('standard', 'Hello', 'A title.', (h, text) =>
        h.div.attr('data-kit', 'note').children(h.span.attr('data-panel', 'title').children(text)),
      );

      const marks = note.marks?.(['data-kit', 'data-panel']) ?? Effect.succeed([]);

      expect(yield* marks).toStrictEqual(['note', 'title']);
    }),
  );
});

describe('isEffectUiExample', () => {
  it('tells an example that runs without a browser from one that does not', () => {
    const built = builtExamplesOf('Field')('standard', 'A field.', () => ({
      element: document.createElement('input'),
    }));

    expect(isEffectUiExample(built)).toBe(false);
    expect(isEffectUiExample(example('standard', '', 'Text.', (h, text) => h.p(text)))).toBe(true);
  });
});
