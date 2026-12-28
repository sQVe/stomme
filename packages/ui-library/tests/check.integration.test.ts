import { describe, it } from '@effect/vitest';
import { Effect } from 'effect';
import { expect } from 'vitest';

import { runProgram } from './runProgram.ts';

const faults = [
  'Text/cut: "A line that is cut" is cut without dots',
  'Text/outside: "Far away" is outside the box',
  'Text/runsOut: "Far too long',
  'Text/escapes: "Escaped" is outside the box',
  'Text/shape: ',
  'Text/noBox: "Without a box',
  'Text/suffix: "Word" is cut without dots',
  'Text/fadesIn: "A late line that is cut" is cut without dots',
  'Text/shows: ',
  'Text, light: 200 pixels wide: This example failed. Error: Too narrow to draw',
  'Text, light: 200 pixels wide: Text/wide: "Wide" is outside the box',
  'Text/blank: shows nothing',
  'Text/odd: "Odd font" has no text style of the project',
  'Elements must meet minimum color contrast ratio thresholds: <p class="pale">',
  'Elements must meet minimum color contrast ratio thresholds: <div role="menuitem" class="pale">',
  'Opening/nothing: its `opens` opened no dialog, menu, listbox, tooltip or popover',
  'Opening/hover: its `opens` opened no dialog',
  'This example failed. Error: No data came',
  'It must show one element with role "button", name "Go", but shows 0.',
];

describe('the installed package', () => {
  it.effect('has types that a strict project can use', () =>
    Effect.gen(function* () {
      expect(yield* runProgram('tsc', ['-p', '.'])).toStrictEqual({
        exitCode: 0,
        output: '',
        problems: '',
      });
    }),
  );
});

describe('check', () => {
  it.effect(
    'passes examples without faults in both themes, and leaves text styles to the project',
    () =>
      Effect.gen(function* () {
        const result = yield* runProgram('stomme-ui-library', ['check'], 'good');

        expect(result).toStrictEqual({
          exitCode: 0,
          output: 'No faults in the examples of 7 components, in light and dark.\n',
          problems: '',
        });
      }),
  );

  it.effect('finds each kind of fault', () =>
    Effect.gen(function* () {
      const words = ['check', '--text-styles'];
      const { exitCode, problems } = yield* runProgram('stomme-ui-library', words, 'faulty');

      expect(exitCode).toBe(1);

      for (const fault of faults) {
        expect(problems).toContain(fault);
      }

      expect(problems).not.toContain('Text/dots');
      expect(problems).not.toContain('Text/small');
      expect(problems).not.toContain('Text/scrolls');
      expect(problems).not.toContain('Text/waits');
      expect(problems).not.toContain('300 pixels wide');
      expect(problems).not.toContain('Too narrow for me');
    }),
  );

  it.effect('reads the root, the base and the tokens that the config of a project names', () =>
    Effect.gen(function* () {
      const words = ['check', '--text-styles'];

      expect(yield* runProgram('stomme-ui-library', words, 'rooted')).toStrictEqual({
        exitCode: 0,
        output: 'No faults in the examples of 2 components, in light.\n',
        problems: '',
      });
    }),
  );

  it.effect('names the component and the theme when a page cannot start', () =>
    Effect.gen(function* () {
      const result = yield* runProgram('stomme-ui-library', ['check'], 'dark');

      expect(result.exitCode).toBe(1);
      expect(result.problems).toMatch(/^Note, dark: .*No dark colors yet/u);
    }),
  );

  it.effect('says that a project has no library', () =>
    Effect.gen(function* () {
      const result = yield* runProgram('stomme-ui-library', ['check'], 'without');

      expect(result.exitCode).toBe(1);
      expect(result.problems).toContain('has no `uiLibrary()` plugin');
    }),
  );
});
