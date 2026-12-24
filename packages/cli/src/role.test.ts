import { join } from 'node:path';

import { NodeServices } from '@effect/platform-node';
import { expect, it } from '@effect/vitest';
import { Effect, FileSystem, PlatformError } from 'effect';

import { writeProject } from '../tests/writeProject.ts';
import { checkRoles } from './role.ts';
import type { Problem } from './rule/problem.ts';

const found = (problems: readonly Problem[]) =>
  problems.map(({ path, rule, key }) => [path, rule, key]);

const check = (files: Readonly<Record<string, string>>, paths: Readonly<Record<string, string>>) =>
  Effect.flatMap(writeProject(files), (root) => checkRoles(root, paths));

it.effect('checkRoles accepts role folders of any name', () =>
  Effect.gen(function* () {
    const problems = yield* check(
      { 'src/tool/keep': '', 'packages/domain/keep': '', 'src/ui/keep': '' },
      { cli: 'src/tool', core: 'packages/domain', ui: './src//ui/' },
    );

    expect(problems).toEqual([]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect.each([
  { name: 'an unknown role', role: 'server', path: 'src/server', rule: 'role-name' },
  { name: 'a path that does not exist', role: 'cli', path: 'src/gone', rule: 'role-path' },
  { name: 'an empty path', role: 'cli', path: '', rule: 'role-path' },
  { name: 'the project root', role: 'cli', path: '.', rule: 'role-path' },
  { name: 'a path with a parent part', role: 'cli', path: 'src/../src/cli', rule: 'role-path' },
  { name: 'a file in place of the folder', role: 'cli', path: 'src/file', rule: 'role-path' },
])('checkRoles reports $name in stomme.toml', ({ role, path, rule }) =>
  Effect.gen(function* () {
    const problems = yield* check(
      { 'src/cli/keep': '', 'src/file': '', 'src/server/keep': '' },
      {
        [role]: path,
      },
    );

    expect(found(problems)).toEqual([['stomme.toml', rule, undefined]]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('checkRoles reports an absolute path to a folder inside the project', () =>
  Effect.gen(function* () {
    const root = yield* writeProject({ 'src/cli/keep': '' });

    const problems = yield* checkRoles(root, { cli: join(root, 'src/cli') });

    expect(found(problems)).toEqual([['stomme.toml', 'role-path', undefined]]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('checkRoles reports a role folder that is a link to a folder outside the project', () =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const root = yield* writeProject({ 'src/keep': '' });
    const outside = yield* writeProject({ 'core/keep': '' });

    yield* fileSystem.symlink(join(outside, 'core'), join(root, 'src/core'));

    const problems = yield* checkRoles(root, { core: 'src/core' });

    expect(found(problems)).toEqual([['stomme.toml', 'role-path', undefined]]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('checkRoles accepts a role folder that is a link to a folder inside the project', () =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const root = yield* writeProject({ 'packages/core/keep': '', 'src/keep': '' });

    yield* fileSystem.symlink(join(root, 'packages/core'), join(root, 'src/core'));

    const problems = yield* checkRoles(root, { core: 'src/core' });

    expect(problems).toEqual([]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('checkRoles reports two roles that name one folder', () =>
  Effect.gen(function* () {
    const problems = yield* check(
      { 'src/domain/keep': '' },
      { app: 'src/domain', core: './src/domain/' },
    );

    expect(found(problems)).toEqual([['stomme.toml', 'role-path', 'src/domain']]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect.each([
  {
    name: 'an unknown role',
    paths: { app: 'src/domain', server: 'src/domain' },
    expected: [['stomme.toml', 'role-name', undefined]],
  },
  {
    name: 'a missing folder',
    paths: { app: 'src/gone', core: './src/gone/' },
    expected: [
      ['stomme.toml', 'role-path', undefined],
      ['stomme.toml', 'role-path', undefined],
    ],
  },
])('checkRoles reports $name that two roles share once per role', ({ paths, expected }) =>
  Effect.gen(function* () {
    const problems = yield* check({ 'src/domain/keep': '' }, paths);

    expect(found(problems)).toEqual(expected);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('checkRoles reports every broken role of one table', () =>
  Effect.gen(function* () {
    const problems = yield* check(
      { 'src/tool/keep': '' },
      {
        server: 'src/server',
        core: 'src/gone',
        cli: 'src/tool',
      },
    );

    expect(found(problems)).toEqual([
      ['stomme.toml', 'role-path', undefined],
      ['stomme.toml', 'role-name', undefined],
    ]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('checkRoles fails with the platform error when a role folder cannot be read', () =>
  Effect.gen(function* () {
    const denied = PlatformError.systemError({
      _tag: 'PermissionDenied',
      module: 'FileSystem',
      method: 'stat',
    });

    const denyingStat = (fileSystem: FileSystem.FileSystem): FileSystem.FileSystem => ({
      ...fileSystem,
      stat: () => Effect.fail(denied),
    });

    const root = yield* writeProject({ 'src/cli/keep': '' });
    const checked = checkRoles(root, { cli: 'src/cli' });

    const failure = yield* Effect.flip(
      Effect.updateService(checked, FileSystem.FileSystem, denyingStat),
    );

    expect(failure).toBe(denied);
  }).pipe(Effect.provide(NodeServices.layer)),
);
