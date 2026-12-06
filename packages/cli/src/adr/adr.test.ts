import { join } from 'node:path';

import { NodeServices } from '@effect/platform-node';
import { expect, it } from '@effect/vitest';
import { Effect, FileSystem, PlatformError } from 'effect';

import { pathsAndRules as found } from '../../tests/pathsAndRules.ts';
import { writeProject } from '../../tests/writeProject.ts';
import { checkAdrs } from './adr.ts';

const folder = 'docs/adr';
const indexPath = 'docs/adr/README.md';

const indexOf = (entries: string) => `# Architecture decision records

## Index

${entries}

## Retired

| ADR | Title | Replaced by | Last commit |
| --- | ----- | ----------- | ----------- |
`;

const checkProject = (files: Readonly<Record<string, string>>) =>
  Effect.flatMap(writeProject(files), (root) => checkAdrs(root, folder));

it.effect('checkAdrs reports problems from the file names, the files, and the index', () =>
  Effect.gen(function* () {
    const problems = yield* checkProject({
      [indexPath]: indexOf('- [0002: Two](./0002-two.md)\n- [0009: Gone](./0009-gone.md)'),
      'docs/adr/0001-.md': '# ADR 0001: No slug\n',
      'docs/adr/0002-two.md': '# Two\n',
    });

    expect(found(problems)).toEqual([
      ['docs/adr/0001-.md', 'adr-file-name'],
      ['docs/adr/0002-two.md', 'adr-heading'],
      [indexPath, 'adr-index-missing-file'],
    ]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('checkAdrs reports nothing for a project without an index', () =>
  Effect.gen(function* () {
    const problems = yield* checkProject({
      'docs/adr/0001-.md': '',
      'docs/adr/0002-two.md': '# Two\n',
    });

    expect(problems).toEqual([]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('checkAdrs ignores a directory named like an ADR file', () =>
  Effect.gen(function* () {
    const problems = yield* checkProject({
      [indexPath]: indexOf(''),
      'docs/adr/0001-.md/notes.txt': '',
      'docs/adr/0002-other.md/notes.txt': '',
    });

    expect(problems).toEqual([]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('checkAdrs reports misnamed files sorted by path', () =>
  Effect.gen(function* () {
    const problems = yield* checkProject({
      [indexPath]: indexOf(''),
      'docs/adr/0007-.md': '',
      'docs/adr/0003.md': '',
      'docs/adr/0009-.md': '',
      'docs/adr/0002-.md': '',
      'docs/adr/0005.md': '',
      'docs/adr/0004-.md': '',
    });

    expect(problems.map((problem) => problem.path)).toEqual([
      'docs/adr/0002-.md',
      'docs/adr/0003.md',
      'docs/adr/0004-.md',
      'docs/adr/0005.md',
      'docs/adr/0007-.md',
      'docs/adr/0009-.md',
    ]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('checkAdrs fails with the platform error when an ADR cannot be read', () =>
  Effect.gen(function* () {
    const denied = PlatformError.systemError({
      _tag: 'PermissionDenied',
      module: 'FileSystem',
      method: 'readFileString',
    });

    const root = yield* writeProject({
      [indexPath]: indexOf('- [0001: One](./0001-one.md)'),
      'docs/adr/0001-one.md': '# ADR 0001: One\n',
    });

    const deniedPath = join(root, 'docs/adr/0001-one.md');

    const denyingRead = (fileSystem: FileSystem.FileSystem): FileSystem.FileSystem => ({
      ...fileSystem,
      readFileString: (path, encoding) =>
        path === deniedPath ? Effect.fail(denied) : fileSystem.readFileString(path, encoding),
    });

    const failure = yield* Effect.flip(
      Effect.updateService(checkAdrs(root, folder), FileSystem.FileSystem, denyingRead),
    );

    expect(failure).toBe(denied);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('checkAdrs fails with the platform error when an ADR cannot be inspected', () =>
  Effect.gen(function* () {
    const denied = PlatformError.systemError({
      _tag: 'PermissionDenied',
      module: 'FileSystem',
      method: 'stat',
    });

    const root = yield* writeProject({
      [indexPath]: indexOf('- [0001: One](./0001-one.md)'),
      'docs/adr/0001-one.md': '# ADR 0001: One\n',
    });

    const deniedPath = join(root, 'docs/adr/0001-one.md');

    const denyingStat = (fileSystem: FileSystem.FileSystem): FileSystem.FileSystem => ({
      ...fileSystem,
      stat: (path) => (path === deniedPath ? Effect.fail(denied) : fileSystem.stat(path)),
    });

    const failure = yield* Effect.flip(
      Effect.updateService(checkAdrs(root, folder), FileSystem.FileSystem, denyingStat),
    );

    expect(failure).toBe(denied);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect.each([
  ['a missing target', 'gone.md'],
  ['a path through a file', 'plain.txt/child.md'],
  ['a link loop', 'docs/adr/0001-.md'],
  ['a name that is too long', `${'x'.repeat(300)}.md`],
] as const)('checkAdrs ignores a link named like an ADR that cannot be a file: %s', ([, target]) =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const root = yield* writeProject({ [indexPath]: indexOf(''), 'plain.txt': '' });

    yield* fileSystem.symlink(join(root, target), join(root, 'docs/adr/0001-.md'));

    const problems = yield* checkAdrs(root, folder);

    expect(problems).toEqual([]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect.each([
  ['a broken link', 'gone.md'],
  ['a link loop', indexPath],
] as const)('checkAdrs reports nothing when the index is %s', ([, target]) =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const root = yield* writeProject({ 'docs/adr/0002-two.md': '# Two\n' });

    yield* fileSystem.symlink(join(root, target), join(root, indexPath));

    const problems = yield* checkAdrs(root, folder);

    expect(problems).toEqual([]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('checkAdrs reports nothing when the docs path is a file', () =>
  Effect.gen(function* () {
    const problems = yield* checkProject({ docs: '' });

    expect(problems).toEqual([]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('checkAdrs reads an ADR through a link to a file', () =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;

    const root = yield* writeProject({
      [indexPath]: indexOf(''),
      'notes/one.md': '# One\n',
    });

    yield* fileSystem.symlink(join(root, 'notes/one.md'), join(root, 'docs/adr/0001-one.md'));

    const problems = yield* checkAdrs(root, folder);

    expect(found(problems)).toEqual([
      ['docs/adr/0001-one.md', 'adr-heading'],
      [indexPath, 'adr-index-count'],
    ]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect(
  'checkAdrs ignores links to directories named like ADRs and an index that is a directory',
  () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const linked = yield* writeProject({ [indexPath]: indexOf(''), 'notes/keep.txt': '' });
      const indexFolder = yield* writeProject({ 'docs/adr/README.md/keep.txt': '' });

      yield* fileSystem.symlink(join(linked, 'notes'), join(linked, 'docs/adr/0001-one.md'));
      yield* fileSystem.symlink(join(linked, 'notes'), join(linked, 'docs/adr/0002-.md'));

      const linkedProblems = yield* checkAdrs(linked, folder);
      const indexFolderProblems = yield* checkAdrs(indexFolder, folder);

      expect([...linkedProblems, ...indexFolderProblems]).toEqual([]);
    }).pipe(Effect.provide(NodeServices.layer)),
);
