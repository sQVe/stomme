import { join } from 'node:path';

import { NodeServices } from '@effect/platform-node';
import { expect, it } from '@effect/vitest';
import { Effect, FileSystem, PlatformError } from 'effect';

import { pathsAndRules } from '../tests/pathsAndRules.ts';
import { writeProject } from '../tests/writeProject.ts';
import { checkRequiredParts } from './requiredParts.ts';

const parts = [
  'docs/README.md',
  'docs/development.md',
  'docs/adr/README.md',
  'docs/adr/TEMPLATE.md',
  'AGENTS.md',
  'renovate.json',
  'LICENSE',
];

const completeProject = Object.fromEntries(parts.map((part) => [part, '']));

const check = (files: Readonly<Record<string, string>>) =>
  Effect.flatMap(writeProject(files), (root) => checkRequiredParts(root, false));

it.effect('checkRequiredParts reports nothing for a complete project', () =>
  Effect.gen(function* () {
    const problems = yield* check(completeProject);

    expect(problems).toEqual([]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect.each(parts)('checkRequiredParts reports only %s when it is missing', (part) =>
  Effect.gen(function* () {
    const { [part]: _removed, ...rest } = completeProject;
    const problems = yield* check(rest);

    expect(pathsAndRules(problems)).toEqual([[part, 'required-part']]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('checkRequiredParts reports every missing part in the listed order', () =>
  Effect.gen(function* () {
    const problems = yield* check({ 'AGENTS.md': '' });

    expect(problems.map((problem) => problem.path)).toEqual(
      parts.filter((part) => part !== 'AGENTS.md'),
    );
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('checkRequiredParts reports a directory in place of a required part', () =>
  Effect.gen(function* () {
    const { LICENSE: _removed, ...rest } = completeProject;
    const problems = yield* check({ ...rest, 'LICENSE/keep': '' });

    expect(pathsAndRules(problems)).toEqual([['LICENSE', 'required-part']]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('checkRequiredParts accepts a required part that is a link to a file', () =>
  Effect.gen(function* () {
    const { LICENSE: _removed, ...rest } = completeProject;

    const fileSystem = yield* FileSystem.FileSystem;
    const root = yield* writeProject({ ...rest, 'LICENSE.txt': '' });

    yield* fileSystem.symlink(join(root, 'LICENSE.txt'), join(root, 'LICENSE'));

    const problems = yield* checkRequiredParts(root, false);

    expect(problems).toEqual([]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect(
  'checkRequiredParts fails with the platform error when stat on a required part is denied',
  () =>
    Effect.gen(function* () {
      const denied = PlatformError.systemError({
        _tag: 'PermissionDenied',
        module: 'FileSystem',
        method: 'stat',
        pathOrDescriptor: 'LICENSE',
      });

      const root = yield* writeProject(completeProject);
      const deniedPath = join(root, 'LICENSE');

      const denyingStat = (fileSystem: FileSystem.FileSystem): FileSystem.FileSystem => ({
        ...fileSystem,
        stat: (path) => (path === deniedPath ? Effect.fail(denied) : fileSystem.stat(path)),
      });

      const failure = yield* Effect.flip(
        Effect.updateService(checkRequiredParts(root, false), FileSystem.FileSystem, denyingStat),
      );

      expect(failure).toBe(denied);
    }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('checkRequiredParts fails with the path when stat hits an I/O error', () =>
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

    const failure = yield* Effect.flip(
      Effect.updateService(checkRequiredParts(root, false), FileSystem.FileSystem, failingStat),
    );

    expect(failure).toEqual(statError);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('checkRequiredParts fails when an existing required file cannot be read', () =>
  Effect.gen(function* () {
    const root = yield* writeProject(completeProject);
    const deniedPath = join(root, 'LICENSE');

    const denied = PlatformError.systemError({
      _tag: 'PermissionDenied',
      module: 'FileSystem',
      method: 'open',
      pathOrDescriptor: deniedPath,
    });

    const denyingRead = (fileSystem: FileSystem.FileSystem): FileSystem.FileSystem => ({
      ...fileSystem,
      open: (path, options) =>
        path === deniedPath && options?.flag === 'r'
          ? Effect.fail(denied)
          : fileSystem.open(path, options),
    });

    const failure = yield* Effect.flip(
      Effect.updateService(checkRequiredParts(root, false), FileSystem.FileSystem, denyingRead),
    );

    expect(failure).toEqual(denied);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('checkRequiredParts does not require a verification index without `verification/`', () =>
  Effect.gen(function* () {
    const problems = yield* check(completeProject);

    expect(problems).toEqual([]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('checkRequiredParts requires the verification index once `verification/` exists', () =>
  Effect.gen(function* () {
    const problems = yield* check({
      ...completeProject,
      'verification/journeys/login.md': '',
    });

    expect(pathsAndRules(problems)).toEqual([['verification/README.md', 'required-part']]);
    expect(problems[0]?.message).toContain('a project with `verification/`');
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('checkRequiredParts accepts `verification/` with its index', () =>
  Effect.gen(function* () {
    const problems = yield* check({ ...completeProject, 'verification/README.md': '' });

    expect(problems).toEqual([]);
  }).pipe(Effect.provide(NodeServices.layer)),
);
