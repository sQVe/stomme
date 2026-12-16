import { chmod } from 'node:fs/promises';
import { join } from 'node:path';

import { NodeServices } from '@effect/platform-node';
import { expect, it } from '@effect/vitest';
import { Effect } from 'effect';

import { writeProject } from '../../tests/writeProject.ts';
import { checkFileNames, readSourceFiles } from './fileName.ts';

const caseProblemPaths = Effect.fn('caseProblemPaths')(function* (
  root: string,
  layers: readonly string[],
) {
  const files = yield* readSourceFiles(root);
  const problems = yield* checkFileNames(root, files, layers);

  return problems.filter(({ rule }) => rule === 'typescript-file-case').map(({ path }) => path);
});

it.effect('checkFileNames accepts a PascalCase file only when its text exports its class', () =>
  Effect.gen(function* () {
    const root = yield* writeProject({
      'src/Report.ts': 'export class Report {}\n',
      'src/Ledger.ts': 'export const Ledger = {};\n',
    });

    const paths = yield* caseProblemPaths(root, []);

    expect(paths).toEqual(['src/Ledger.ts']);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('checkFileNames leaves .tsx files to the react layer when it is selected', () =>
  Effect.gen(function* () {
    const root = yield* writeProject({ 'src/List.tsx': 'export const List = () => null;\n' });

    const withReact = yield* caseProblemPaths(root, ['react']);
    const withoutReact = yield* caseProblemPaths(root, ['effect']);

    expect({ withReact, withoutReact }).toEqual({ withReact: [], withoutReact: ['src/List.tsx'] });
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect(
  'checkFileNames reports invalid .tsx names and accepts PascalCase components and camelCase files when react is selected',
  () =>
    Effect.gen(function* () {
      const root = yield* writeProject({
        'src/Button.tsx': 'export const Button = () => null;\n',
        'src/Button.test.tsx': 'export {};\n',
        'src/ButtonHover.test.tsx': 'export {};\n',
        'src/renderHelper.tsx': 'export const renderHelper = () => null;\n',
        'src/bad_file-name.tsx': 'export {};\n',
        'src/Missing.test.tsx': 'export {};\n',
        'src/Card.fixture.tsx': 'export {};\n',
      });

      const paths = yield* caseProblemPaths(root, ['react']);

      expect(paths).toEqual([
        'src/Card.fixture.tsx',
        'src/Missing.test.tsx',
        'src/bad_file-name.tsx',
      ]);
    }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect(
  'checkFileNames accepts PascalCase .ts components and their tests when effect-ui is selected',
  () =>
    Effect.gen(function* () {
      const root = yield* writeProject({
        'src/NoteEditor.ts': 'export const NoteEditor = {};\n',
        'src/NoteEditor.test.ts': 'export {};\n',
        'src/NoteEditorSave.test.ts': 'export {};\n',
        'src/bad_name.ts': 'export {};\n',
      });

      const withEffectUi = yield* caseProblemPaths(root, ['effect', 'effect-ui']);
      const withoutEffectUi = yield* caseProblemPaths(root, ['effect']);

      expect({ withEffectUi, withoutEffectUi }).toEqual({
        withEffectUi: ['src/bad_name.ts'],
        withoutEffectUi: [
          'src/NoteEditor.test.ts',
          'src/NoteEditor.ts',
          'src/NoteEditorSave.test.ts',
          'src/bad_name.ts',
        ],
      });
    }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect(
  'checkFileNames accepts PascalCase components from both react and effect-ui when combined',
  () =>
    Effect.gen(function* () {
      const root = yield* writeProject({
        'src/List.tsx': 'export const List = () => null;\n',
        'src/List.test.ts': 'export {};\n',
        'src/bad_name.tsx': 'export {};\n',
        'src/NoteEditor.ts': 'export const NoteEditor = {};\n',
        'src/bad_name.ts': 'export {};\n',
      });

      const paths = yield* caseProblemPaths(root, ['react', 'effect', 'effect-ui']);

      expect(paths).toEqual(['src/bad_name.ts', 'src/bad_name.tsx']);
    }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('checkFileNames reports a PascalCase file it cannot read as one with no class', () =>
  Effect.gen(function* () {
    const root = yield* writeProject({ 'src/Report.ts': 'export class Report {}\n' });

    yield* Effect.promise(() => chmod(join(root, 'src/Report.ts'), 0o000));

    const paths = yield* caseProblemPaths(root, []);

    yield* Effect.promise(() => chmod(join(root, 'src/Report.ts'), 0o644));

    expect(paths).toEqual(['src/Report.ts']);
  }).pipe(Effect.provide(NodeServices.layer)),
);
