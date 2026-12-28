import { cp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { describe, it } from '@effect/vitest';
import { Effect } from 'effect';
import { expect, inject } from 'vitest';

import { runProgram } from './runProgram.ts';

/** A PNG keeps its width in the four bytes from the sixteenth. */
const widthsIn = (html: string) =>
  [...html.matchAll(/base64,([^"]+)/gu)].map(([, data = '']) =>
    Buffer.from(data, 'base64').readUInt32BE(16),
  );

describe('pictures', () => {
  it.effect('reports the examples that look different, and does not fail', () =>
    Effect.gen(function* () {
      const consumer = inject('consumer');
      const before = join(consumer, 'before');
      const buttonCases = join(before, 'kit/button.cases.ts');
      const dialogCases = join(before, 'kit/dialog.cases.ts');
      const menuCases = join(before, 'kit/menu.cases.ts');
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

        const changed = dialog
          .replace('All changes', 'Some changes')
          .replace('Press the button to open', 'This caption is not part of');

        await writeFile(dialogCases, changed);

        const menu = await readFile(menuCases, 'utf8');

        await writeFile(menuCases, menu.replace("{ click: 'button' }", "{ click: 'nav' }"));
      });

      const { exitCode, output } = yield* runProgram(
        'stomme-ui-library',
        ['pictures', '../before', report],
        'good',
      );

      expect(exitCode).toBe(0);
      expect(output).toContain('Examples that look different: 8.');
      expect(output).toContain('- Button/commit: changed');
      expect(output).toContain('- Button/commit, dark: changed');
      expect(output).toContain('- NoPart/standard: new');
      expect(output).toContain('- Dialog/standard, opened: changed');
      expect(output).toContain('- Dialog/standard, opened, dark: changed');
      expect(output).not.toContain('Dialog/standard: changed');
      expect(output).not.toContain('Card/standard');
      expect(output).toContain('- Menu/standard, opened: new');
      expect(output).toContain('In the other checkout, Menu/standard, opened: no picture.');
      expect(output).not.toContain('Tip/');

      const html = yield* Effect.promise(() => readFile(report, 'utf8'));

      expect(html.match(/<img /gu)).toHaveLength(12);
      // An opened dialog is smaller, so each picture holds its example too.
      expect(Math.min(...widthsIn(html))).toBe(560);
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

  it.effect('says which opened part has no picture, and why', () =>
    Effect.gen(function* () {
      const report = join(inject('consumer'), 'report/faulty.html');
      const words = ['pictures', '../without', report];
      const { exitCode, output } = yield* runProgram('stomme-ui-library', words, 'faulty');

      expect(exitCode).toBe(0);
      expect(output).toContain('Opening/nothing, opened: no picture. Nothing opened. ');
      expect(output).toContain('- Opening/pale, opened: new');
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
