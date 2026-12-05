import { join } from 'node:path';

import { Effect, FileSystem } from 'effect';
import { expect, it } from 'vitest';

import { readInstallation } from '../src/config/config.ts';
import { repositoryRoot } from './repositoryRoot.ts';
import { runOnDisk } from './runOnDisk.ts';

const fixtures = join(repositoryRoot, 'packages/cli/tests/fixtures/module-table');

// The imports plugin reads the same folders, so both readers accept and refuse the same files.
const installationKinds = (folder: 'accept' | 'reject') =>
  runOnDisk(
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const names = yield* fileSystem.readDirectory(join(fixtures, folder));
      const reads = names.map((name) => readInstallation(join(fixtures, folder, name)));
      const installations = yield* Effect.all(reads);

      return names.map((name, index) => [name, installations[index]?.kind]);
    }),
  );

it.each([
  { folder: 'accept', kind: 'valid' },
  { folder: 'reject', kind: 'broken' },
] as const)(
  'readInstallation reads every shared module table in $folder as $kind',
  async ({ folder, kind }) => {
    const kinds = await installationKinds(folder);

    expect(kinds).not.toEqual([]);
    expect(kinds.filter(([, found]) => found !== kind)).toEqual([]);
  },
);
