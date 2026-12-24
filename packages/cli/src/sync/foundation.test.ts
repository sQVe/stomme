import { join } from 'node:path';

import { NodeServices } from '@effect/platform-node';
import { expect, it } from '@effect/vitest';
import { Effect } from 'effect';

import { writeProject } from '../../tests/writeProject.ts';
import { layerRequires, layers } from '../layer/layer.ts';
import {
  bundleSet,
  readFoundation,
  readRelease,
  readReleaseFrom,
  syncedSet,
} from './foundation.ts';
import { brokenLink } from './syncedLinks.ts';

const keys = (files: readonly { readonly key: string }[]) => files.map(({ key }) => key);

const smallFoundation = {
  'shared/coding.md': 'coding',
  'shared/adr/0001-scope.md': 'scope',
  'languages/typescript/guide.md': 'typescript',
  'layers/effect/guide.md': 'effect',
  'layers/effect/layer.toml': 'requires = []',
  'layers/react/guide.md': 'react',
  'layers/react/skeleton/package.json': '{}',
};

const readSmall = () => Effect.flatMap(writeProject(smallFoundation), readFoundation);

it.effect(
  'syncedSet holds the shared files, the TypeScript guide and the selected layer guides',
  () =>
    Effect.gen(function* () {
      const foundation = yield* readSmall();

      expect(keys(syncedSet(foundation, ['effect']))).toEqual([
        'languages/typescript/guide.md',
        'layers/effect/guide.md',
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
      'layers/effect/guide.md',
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

const packageManifest = '{ "version": "1.2.3" }\n';

const repositoryFiles = {
  'packages/cli/package.json': packageManifest,
  'foundation/shared/coding.md': 'coding',
  'packages.toml': '"@sqve/repository" = "2.0.0"\n',
};

// Reads the release from a code folder of a package in a repository with the files.
const readFrom = Effect.fn('readFrom')(function* (
  codeFolder: string,
  files: Readonly<Record<string, string>>,
) {
  const root = yield* writeProject(files);
  const release = yield* readReleaseFrom(join(root, codeFolder));

  return { release, root };
});

it.effect(
  'readReleaseFrom reads the foundation and the package pins that the build put beside the code',
  () =>
    Effect.gen(function* () {
      const { release, root } = yield* readFrom('packages/cli/dist', {
        ...repositoryFiles,
        'packages/cli/dist/foundation/shared/coding.md': 'coding',
        'packages/cli/dist/packages.toml': '"@sqve/packed" = "1.0.0"\n',
      });

      expect(release).toEqual({
        foundation: join(root, 'packages/cli/dist/foundation'),
        version: '1.2.3',
        packagePins: { '@sqve/packed': '1.0.0' },
      });
    }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect(
  'readReleaseFrom reads the foundation and the package pins of the repository when the code folder holds none',
  () =>
    Effect.gen(function* () {
      const { release, root } = yield* readFrom('packages/cli/src', repositoryFiles);

      expect(release).toEqual({
        foundation: join(root, 'foundation'),
        version: '1.2.3',
        packagePins: { '@sqve/repository': '2.0.0' },
      });
    }).pipe(Effect.provide(NodeServices.layer)),
);
