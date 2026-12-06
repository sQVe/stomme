import { join } from 'node:path';

import { Effect, Result } from 'effect';
import { expect, it } from 'vitest';

import { runOnDisk } from '../../tests/runOnDisk.ts';
import { writeProject } from '../../tests/writeProject.ts';
import { layers } from '../layer.ts';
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

it('every layer synced alone has no broken link in the package foundation', async () => {
  const release = await runOnDisk(readRelease);
  const foundation = await runOnDisk(readFoundation(release.foundation));
  const broken = layers.map((layer) => brokenLink(syncedSet(foundation, [layer])));

  expect(broken).toEqual(layers.map(() => undefined));
  expect(brokenLink(syncedSet(foundation, []))).toBeUndefined();

  const layerNames = Object.keys(foundation.layerGuides).toSorted();

  expect(layerNames).toEqual([...layers]);
});

const commit = '0123456789abcdef0123456789abcdef01234567';

const readCommit = (files: Readonly<Record<string, string>>) =>
  runOnDisk(
    Effect.flatMap(writeProject(files), (folder) =>
      Effect.result(readReleaseCommit(join(folder, 'release.json'))),
    ),
  );

it('readReleaseCommit returns no commit when the release file is missing', async () => {
  expect(await readCommit({})).toEqual(Result.succeed(undefined));
});

it('readReleaseCommit returns the commit that the release file records', async () => {
  const result = await readCommit({ 'release.json': JSON.stringify({ commit }) });

  expect(result).toEqual(Result.succeed(commit));
});

it.each([
  { name: 'a tag in place of the commit', text: JSON.stringify({ commit: 'v1.2.3' }) },
  { name: 'no commit', text: '{}' },
  { name: 'text that is not JSON', text: commit },
])('readReleaseCommit fails for a release file with $name', async ({ text }) => {
  const result = await readCommit({ 'release.json': text });

  expect(Result.isFailure(result)).toBe(true);
});
