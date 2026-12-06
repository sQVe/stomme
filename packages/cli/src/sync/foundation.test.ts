import { Effect } from 'effect';
import { expect, it } from 'vitest';

import { runOnDisk } from '../../tests/runOnDisk.ts';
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

const readSmall = () => runOnDisk(Effect.flatMap(writeProject(smallFoundation), readFoundation));

it('syncedSet holds the shared files, the TypeScript guide and the selected layer guides', async () => {
  const foundation = await readSmall();

  expect(keys(syncedSet(foundation, ['pi']))).toEqual([
    'languages/typescript/guide.md',
    'layers/pi/guide.md',
    'shared/adr/0001-scope.md',
    'shared/coding.md',
  ]);
});

it('bundleSet holds every layer guide and no other layer file', async () => {
  const foundation = await readSmall();

  expect(keys(bundleSet(foundation))).toEqual([
    'languages/typescript/guide.md',
    'layers/pi/guide.md',
    'layers/react/guide.md',
    'shared/adr/0001-scope.md',
    'shared/coding.md',
  ]);
});

it('every layer synced with the layers it requires has no broken link in the package foundation', async () => {
  const release = await runOnDisk(readRelease);
  const foundation = await runOnDisk(readFoundation(release.foundation));
  const selections = layers.map((layer) => [...layerRequires[layer], layer]);
  const broken = selections.map((selected) => brokenLink(syncedSet(foundation, selected)));

  expect(broken).toEqual(layers.map(() => undefined));
  expect(brokenLink(syncedSet(foundation, []))).toBeUndefined();

  const layerNames = Object.keys(foundation.layerGuides).toSorted();

  expect(layerNames).toEqual([...layers]);
});
