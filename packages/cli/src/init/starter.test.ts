import { NodeServices } from '@effect/platform-node';
import { expect, it } from '@effect/vitest';
import { Effect } from 'effect';

import { writeProject } from '../../tests/writeProject.ts';
import { layers } from '../layer.ts';
import { readRelease } from '../sync/foundation.ts';
import { readStarters } from './starter.ts';

const smallFoundation = {
  'common/skeleton/files/LICENSE': 'license',
  'common/skeleton/files/.github/workflows/sync-update.yml': 'sync',
  'languages/typescript/guide.md': 'guide',
  'languages/typescript/skeleton/files/src/main.ts': 'main',
  'languages/typescript/skeleton/merge/package.json': '{}',
  'layers/pi/guide.md': 'pi guide',
  'layers/pi/skeleton/files/src/piExtension.ts': 'pi',
  'layers/pi/skeleton/merge/package.json': '{ "pi": {} }',
  'layers/react/skeleton/files/src/App.tsx': 'react',
  'layers/herdr/skeleton/merge/mise.toml': '[tools]',
};

const readSmall = (selected: readonly string[]) =>
  Effect.flatMap(writeProject(smallFoundation), (folder) => readStarters(folder, selected));

it.effect(
  'readStarters reads the common, TypeScript and selected layer starters in that order',
  () =>
    Effect.gen(function* () {
      const starters = yield* readSmall(['herdr', 'pi']);

      expect(starters).toEqual([
        {
          owner: 'common',
          files: { '.github/workflows/sync-update.yml': 'sync', LICENSE: 'license' },
          merges: {},
        },
        {
          owner: 'typescript',
          files: { 'src/main.ts': 'main' },
          merges: { 'package.json': '{}' },
        },
        { owner: 'herdr', files: {}, merges: { 'mise.toml': '[tools]' } },
        {
          owner: 'pi',
          files: { 'src/piExtension.ts': 'pi' },
          merges: { 'package.json': '{ "pi": {} }' },
        },
      ]);
    }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('readStarters reads no starter of a layer that is not selected', () =>
  Effect.gen(function* () {
    const starters = yield* readSmall([]);

    expect(starters.map(({ owner }) => owner)).toEqual(['common', 'typescript']);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('readStarters finds a starter for every layer in the package foundation', () =>
  Effect.gen(function* () {
    const release = yield* readRelease;
    const starters = yield* readStarters(release.foundation, layers);

    const empty = starters.filter(
      ({ files, merges }) => Object.keys({ ...files, ...merges }).length === 0,
    );

    const emptyOwners = empty.map(({ owner }) => owner);

    expect(starters.map(({ owner }) => owner)).toEqual(['common', 'typescript', ...layers]);
    expect(emptyOwners).toEqual(['effect-ui']);
  }).pipe(Effect.provide(NodeServices.layer)),
);
