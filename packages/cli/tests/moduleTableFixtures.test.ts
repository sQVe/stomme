import { join } from 'node:path';

import { NodeServices } from '@effect/platform-node';
import { expect, it } from '@effect/vitest';
import { Effect, FileSystem } from 'effect';

import { readInstallation } from '../src/config/config.ts';
import { repositoryRoot } from './repositoryRoot.ts';

const fixtures = join(repositoryRoot, 'packages/cli/tests/fixtures/module-table');

// The imports plugin reads the same folders, so both readers accept and refuse the same files.
const installationKinds = Effect.fn('installationKinds')(function* (folder: 'accept' | 'reject') {
  const fileSystem = yield* FileSystem.FileSystem;
  const names = yield* fileSystem.readDirectory(join(fixtures, folder));
  const reads = names.map((name) => readInstallation(join(fixtures, folder, name)));
  const installations = yield* Effect.all(reads);

  return names.map((name, index) => [name, installations[index]?.kind]);
});

it.effect.each([
  { folder: 'accept', kind: 'valid' },
  { folder: 'reject', kind: 'broken' },
] as const)(
  'readInstallation reads every shared module table in $folder as $kind',
  ({ folder, kind }) =>
    Effect.gen(function* () {
      const kinds = yield* installationKinds(folder);

      expect(kinds).not.toEqual([]);
      expect(kinds.filter(([, found]) => found !== kind)).toEqual([]);
    }).pipe(Effect.provide(NodeServices.layer)),
);
