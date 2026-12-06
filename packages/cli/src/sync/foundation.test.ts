import { join } from 'node:path';

import { NodeServices } from '@effect/platform-node';
import { expect, it } from '@effect/vitest';
import { Effect, Result } from 'effect';

import { writeProject } from '../../tests/writeProject.ts';
import { layerRequires, layers } from '../layer.ts';
import {
  bundleSet,
  readFoundation,
  readRelease,
  readReleaseCommit,
  syncedSet,
} from './foundation.ts';
import { brokenLink } from './syncedLinks.ts';

const keys = (files: readonly { readonly key: string }[]) => files.map(({ key }) => key);

const smallFoundation = {
  'shared/coding.md': 'coding',
  'shared/adr/0001-scope.md': 'scope',
  'languages/typescript/guide.md': 'typescript',
  'layers/pi/guide.md': 'pi',
  'layers/pi/layer.toml': 'requires = []',
  'layers/react/guide.md': 'react',
  'layers/react/skeleton/package.json': '{}',
};

const readSmall = () => Effect.flatMap(writeProject(smallFoundation), readFoundation);

it.effect(
  'syncedSet holds the shared files, the TypeScript guide and the selected layer guides',
  () =>
    Effect.gen(function* () {
      const foundation = yield* readSmall();

      expect(keys(syncedSet(foundation, ['pi']))).toEqual([
        'languages/typescript/guide.md',
        'layers/pi/guide.md',
        'shared/adr/0001-scope.md',
        'shared/coding.md',
      ]);
    }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('bundleSet holds every layer guide and no other layer file', () =>
  Effect.gen(function* () {
    const foundation = yield* readSmall();

    expect(keys(bundleSet(foundation))).toEqual([
      'languages/typescript/guide.md',
      'layers/pi/guide.md',
      'layers/react/guide.md',
      'shared/adr/0001-scope.md',
      'shared/coding.md',
    ]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect(
  'every layer synced with the layers it requires has no broken link in the package foundation',
  () =>
    Effect.gen(function* () {
      const release = yield* readRelease;
      const foundation = yield* readFoundation(release.foundation);
      const selections = layers.map((layer) => [...layerRequires[layer], layer]);
      const broken = selections.map((selected) => brokenLink(syncedSet(foundation, selected)));

      expect(broken).toEqual(layers.map(() => undefined));
      expect(brokenLink(syncedSet(foundation, []))).toBeUndefined();

      const layerNames = Object.keys(foundation.layerGuides).toSorted();

      expect(layerNames).toEqual([...layers]);
    }).pipe(Effect.provide(NodeServices.layer)),
);

const commit = '0123456789abcdef0123456789abcdef01234567';

const readCommit = (files: Readonly<Record<string, string>>) =>
  Effect.flatMap(writeProject(files), (folder) =>
    Effect.result(readReleaseCommit(join(folder, 'release.json'))),
  );

it.effect('readReleaseCommit returns no commit when the release file is missing', () =>
  Effect.gen(function* () {
    const result = yield* readCommit({});

    expect(result).toEqual(Result.succeed(undefined));
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('readReleaseCommit returns the commit that the release file records', () =>
  Effect.gen(function* () {
    const result = yield* readCommit({ 'release.json': JSON.stringify({ commit }) });

    expect(result).toEqual(Result.succeed(commit));
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect.each([
  { name: 'a tag in place of the commit', text: JSON.stringify({ commit: 'v1.2.3' }) },
  { name: 'no commit', text: '{}' },
  { name: 'text that is not JSON', text: commit },
])('readReleaseCommit fails for a release file with $name', ({ text }) =>
  Effect.gen(function* () {
    const result = yield* readCommit({ 'release.json': text });

    expect(Result.isFailure(result)).toBe(true);
  }).pipe(Effect.provide(NodeServices.layer)),
);
