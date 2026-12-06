import { join } from 'node:path';

import { Effect, FileSystem } from 'effect';
import { expect, it } from 'vitest';

import { runOnDisk } from '../../tests/runOnDisk.ts';
import { writeProject } from '../../tests/writeProject.ts';
import { writeFile } from './ownedFiles.ts';

it('writeFile creates the staging file with the permissions of the file it replaces', async () => {
  const permissions = 0o600;
  const groupAndOtherBits = 0o077;

  const observed = await runOnDisk(
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const root = yield* writeProject({ 'guide.md': 'old' });
      const target = join(root, 'guide.md');
      let stagingPermissions: { requested: number | undefined; groupAndOther: number } | undefined;

      yield* fileSystem.chmod(target, permissions);

      yield* Effect.updateService(
        writeFile(root, 'guide.md', 'new'),
        FileSystem.FileSystem,
        (actualFileSystem) => ({
          ...actualFileSystem,
          writeFileString: (path, content, options) =>
            Effect.gen(function* () {
              yield* actualFileSystem.writeFileString(path, content, options);

              const info = yield* actualFileSystem.stat(path);

              stagingPermissions = {
                requested: options?.mode,
                groupAndOther: info.mode & groupAndOtherBits,
              };
            }),
        }),
      );

      return stagingPermissions;
    }),
  );

  expect(observed).toEqual({ requested: permissions, groupAndOther: 0 });
});
