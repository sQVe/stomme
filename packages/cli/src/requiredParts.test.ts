import { join } from 'node:path';

import { Effect, FileSystem, PlatformError, Result } from 'effect';
import { expect, it } from 'vitest';

import { pathsAndRules } from '../tests/pathsAndRules.ts';
import { runOnDisk } from '../tests/runOnDisk.ts';
import { writeProject } from '../tests/writeProject.ts';
import { checkRequiredParts } from './requiredParts.ts';

const parts = [
  'docs/README.md',
  'docs/development.md',
  'docs/adr/README.md',
  'docs/adr/TEMPLATE.md',
  'AGENTS.md',
  '.pi/tau.json',
  'renovate.json',
  'LICENSE',
];

const completeProject = Object.fromEntries(parts.map((part) => [part, '']));

const check = (files: Readonly<Record<string, string>>) =>
  runOnDisk(Effect.flatMap(writeProject(files), (root) => checkRequiredParts(root)));

it('checkRequiredParts reports nothing for a complete project', async () => {
  expect(await check(completeProject)).toEqual([]);
});

it.each(parts)('checkRequiredParts reports only %s when it is missing', async (part) => {
  const { [part]: _removed, ...rest } = completeProject;

  expect(pathsAndRules(await check(rest))).toEqual([[part, 'required-part']]);
});

it('checkRequiredParts reports every missing part in the listed order', async () => {
  const problems = await check({ 'AGENTS.md': '' });

  expect(problems.map((problem) => problem.path)).toEqual(
    parts.filter((part) => part !== 'AGENTS.md'),
  );
});

it('checkRequiredParts reports a directory in place of a required part', async () => {
  const { LICENSE: _removed, ...rest } = completeProject;
  const problems = await check({ ...rest, 'LICENSE/keep': '' });

  expect(pathsAndRules(problems)).toEqual([['LICENSE', 'required-part']]);
});

it('checkRequiredParts accepts a required part that is a link to a file', async () => {
  const { LICENSE: _removed, ...rest } = completeProject;

  const problems = await runOnDisk(
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const root = yield* writeProject({ ...rest, 'LICENSE.txt': '' });

      yield* fileSystem.symlink(join(root, 'LICENSE.txt'), join(root, 'LICENSE'));

      return yield* checkRequiredParts(root);
    }),
  );

  expect(problems).toEqual([]);
});

it('checkRequiredParts fails with the platform error when stat on a required part is denied', async () => {
  const denied = PlatformError.systemError({
    _tag: 'PermissionDenied',
    module: 'FileSystem',
    method: 'stat',
    pathOrDescriptor: 'LICENSE',
  });

  const failure = await runOnDisk(
    Effect.gen(function* () {
      const root = yield* writeProject(completeProject);
      const deniedPath = join(root, 'LICENSE');

      const denyingStat = (fileSystem: FileSystem.FileSystem): FileSystem.FileSystem => ({
        ...fileSystem,
        stat: (path) => (path === deniedPath ? Effect.fail(denied) : fileSystem.stat(path)),
      });

      return yield* Effect.flip(
        Effect.updateService(checkRequiredParts(root), FileSystem.FileSystem, denyingStat),
      );
    }),
  );

  expect(failure).toBe(denied);
});

it('checkRequiredParts fails with the path when stat hits an I/O error', async () => {
  const result = await runOnDisk(
    Effect.gen(function* () {
      const root = yield* writeProject(completeProject);
      const failingPath = join(root, 'LICENSE');

      const statError = PlatformError.systemError({
        _tag: 'Unknown',
        module: 'FileSystem',
        method: 'stat',
        pathOrDescriptor: failingPath,
        syscall: 'stat',
        cause: Object.assign(new Error('I/O error'), { code: 'EIO' }),
      });

      const failingStat = (fileSystem: FileSystem.FileSystem): FileSystem.FileSystem => ({
        ...fileSystem,
        stat: (path) => (path === failingPath ? Effect.fail(statError) : fileSystem.stat(path)),
      });

      const outcome = yield* Effect.result(
        Effect.updateService(checkRequiredParts(root), FileSystem.FileSystem, failingStat),
      );

      return { statError, outcome };
    }),
  );

  expect(result.outcome).toEqual(Result.fail(result.statError));
});

it('checkRequiredParts fails when an existing required file cannot be read', async () => {
  const result = await runOnDisk(
    Effect.gen(function* () {
      const root = yield* writeProject(completeProject);
      const deniedPath = join(root, 'LICENSE');

      const denied = PlatformError.systemError({
        _tag: 'PermissionDenied',
        module: 'FileSystem',
        method: 'access',
        pathOrDescriptor: deniedPath,
      });

      const denyingRead = (fileSystem: FileSystem.FileSystem): FileSystem.FileSystem => ({
        ...fileSystem,
        access: (path, options) =>
          path === deniedPath && options?.readable === true
            ? Effect.fail(denied)
            : fileSystem.access(path, options),
      });

      const outcome = yield* Effect.result(
        Effect.updateService(checkRequiredParts(root), FileSystem.FileSystem, denyingRead),
      );

      return { denied, outcome };
    }),
  );

  expect(result.outcome).toEqual(Result.fail(result.denied));
});
