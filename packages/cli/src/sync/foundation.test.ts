import { NodeServices } from '@effect/platform-node';
import { expect, it } from '@effect/vitest';
import { Effect } from 'effect';

import { writeProject } from '../../tests/writeProject.ts';
import { layerRequires, layers } from '../layer.ts';
import { bundleSet, readFoundation, readRelease, syncedSet } from './foundation.ts';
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
