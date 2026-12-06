import { Effect } from 'effect';
import { expect, it } from 'vitest';

import { runOnDisk } from '../../tests/runOnDisk.ts';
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
  runOnDisk(
    Effect.flatMap(writeProject(smallFoundation), (folder) => readStarters(folder, selected)),
  );

it('readStarters reads the common, TypeScript and selected layer starters in that order', async () => {
  const starters = await readSmall(['herdr', 'pi']);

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
});

it('readStarters reads no starter of a layer that is not selected', async () => {
  const starters = await readSmall([]);

  expect(starters.map(({ owner }) => owner)).toEqual(['common', 'typescript']);
});

it('readStarters finds a starter for every layer in the package foundation', async () => {
  const release = await runOnDisk(readRelease);
  const starters = await runOnDisk(readStarters(release.foundation, layers));

  const empty = starters.filter(
    ({ files, merges }) => Object.keys({ ...files, ...merges }).length === 0,
  );

  const emptyOwners = empty.map(({ owner }) => owner);

  expect(starters.map(({ owner }) => owner)).toEqual(['common', 'typescript', ...layers]);
  expect(emptyOwners).toEqual(['effect-ui']);
});
