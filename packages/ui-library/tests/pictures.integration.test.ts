import { cp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { describe, it } from '@effect/vitest';
import { Effect } from 'effect';
import { expect, inject } from 'vitest';

import { runProgram } from './runProgram.ts';

describe('pictures', () => {
  it.effect('reports the examples that look different, and does not fail', () =>
    Effect.gen(function* () {
      const consumer = inject('consumer');
      const before = join(consumer, 'before');
      const buttonCases = join(before, 'kit/button.cases.ts');
      const dialogCases = join(before, 'kit/dialog.cases.ts');
      const report = join(consumer, 'report/pictures.html');

      yield* Effect.promise(async () => {
        await cp(join(consumer, 'good'), before, {
          recursive: true,
          filter: (path) => !path.includes('node_modules'),
        });

        await rm(join(before, 'charts/noPart.cases.ts'));

        const text = await readFile(buttonCases, 'utf8');

        await writeFile(buttonCases, text.replaceAll('Save', 'Keep'));

        const dialog = await readFile(dialogCases, 'utf8');

        await writeFile(dialogCases, dialog.replace('All changes', 'Some changes'));
      });

      const { exitCode, output } = yield* runProgram(
        'stomme-ui-library',
        ['pictures', '../before', report],
        'good',
      );

      expect(exitCode).toBe(0);
      expect(output).toContain('Examples that look different: 6.');
      expect(output).toContain('- Button/commit: changed');
      expect(output).toContain('- Button/commit, dark: changed');
      expect(output).toContain('- NoPart/standard: new');
      expect(output).toContain('- Dialog/standard, opened: changed');
      expect(output).toContain('- Dialog/standard, opened, dark: changed');
      expect(output).not.toContain('Dialog/standard: changed');
      expect(output).not.toContain('Card/standard');
      expect(output).not.toContain('Tip/');

      const html = yield* Effect.promise(() => readFile(report, 'utf8'));

      expect(html.match(/<img /gu)).toHaveLength(10);
    }),
  );

  it.effect('shows every example as new when the other checkout has no library', () =>
    Effect.gen(function* () {
      const report = join(inject('consumer'), 'report/new.html');
      const words = ['pictures', '../without', report];
      const { exitCode, output } = yield* runProgram('stomme-ui-library', words, 'good');

      expect(exitCode).toBe(0);
      expect(output).toContain('The other checkout has no library yet. So every example is new.');
      expect(output).toContain('Examples that look different: 27.');
      expect(output).toContain('- Card/standard, 240 pixels wide: new');
      expect(output).toContain('- Tip/hovered, opened: new');
    }),
  );

  it.effect('names the theme when a page of this checkout cannot start', () =>
    Effect.gen(function* () {
      const report = join(inject('consumer'), 'report/dark.html');
      const words = ['pictures', '../without', report];
      const { exitCode, problems } = yield* runProgram('stomme-ui-library', words, 'dark');

      expect(exitCode).toBe(1);
      expect(problems).toContain('The page of Note, dark, did not get ready');
    }),
  );
});
