import { NodeServices } from '@effect/platform-node';
import { expect, it } from '@effect/vitest';
import { Effect } from 'effect';

import { writeProject } from '../../tests/writeProject.ts';
import { layers } from '../layer/layer.ts';
import { readRelease } from '../sync/foundation.ts';
import { readStarters } from './starter.ts';

const smallFoundation = {
  'common/skeleton/files/LICENSE': 'license',
  'common/skeleton/files/.github/workflows/sync-update.yml': 'sync',
  'languages/typescript/guide.md': 'guide',
  'languages/typescript/skeleton/files/src/main.ts': 'main',
  'languages/typescript/skeleton/merge/package.json': '{}',
  'layers/react/guide.md': 'react guide',
  'layers/react/skeleton/files/src/App.tsx': 'react',
  'layers/react/skeleton/merge/package.json': '{ "dependencies": {} }',
  'layers/effect-ui/skeleton/files/src/view.ts': 'view',
  'layers/effect/skeleton/merge/tsconfig.json': '{}',
};

const readSmall = (selected: readonly string[]) =>
  Effect.flatMap(writeProject(smallFoundation), (folder) => readStarters(folder, selected));

it.effect(
  'readStarters reads the common, TypeScript and selected layer starters in that order',
  () =>
    Effect.gen(function* () {
      const starters = yield* readSmall(['effect', 'react']);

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
        { owner: 'effect', files: {}, merges: { 'tsconfig.json': '{}' } },
        {
          owner: 'react',
          files: { 'src/App.tsx': 'react' },
          merges: { 'package.json': '{ "dependencies": {} }' },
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
