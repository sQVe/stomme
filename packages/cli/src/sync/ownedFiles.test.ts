import { join } from 'node:path';

import { Effect, FileSystem } from 'effect';
import { expect, it } from 'vitest';

import { runOnDisk } from '../../tests/runOnDisk.ts';
import { writeProject } from '../../tests/writeProject.ts';
import { writeFile } from './ownedFiles.ts';

it('writeFile creates the staging file with the permissions of the file it replaces', async () => {
  const permissions = 0o600;
  const permissionBits = 0o777;

  const mode = await runOnDisk(
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const root = yield* writeProject({ 'guide.md': 'old' });
      const target = join(root, 'guide.md');
      let stagingMode: number | undefined;

      yield* fileSystem.chmod(target, permissions);

      yield* Effect.updateService(
        writeFile(root, 'guide.md', 'new'),
        FileSystem.FileSystem,
        (real) => ({
          ...real,
          writeFileString: (path, content, options) =>
            Effect.gen(function* () {
              yield* real.writeFileString(path, content, options);

              const info = yield* real.stat(path);

              stagingMode = info.mode & permissionBits;
            }),
        }),
      );

      return stagingMode;
    }),
  );

  expect(mode).toBe(permissions & ~process.umask());
});
