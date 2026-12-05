import { dirname, join } from 'node:path';

import { Effect, FileSystem, PlatformError } from 'effect';
import { expect, it } from 'vitest';

import { pathsAndRules as found } from '../../tests/pathsAndRules.ts';
import { runOnDisk } from '../../tests/runOnDisk.ts';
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

const writeProject = (files: Readonly<Record<string, string>>) =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const root = yield* fileSystem.makeTempDirectoryScoped();

    for (const [path, text] of Object.entries(files)) {
      const target = join(root, path);

      yield* fileSystem.makeDirectory(dirname(target), { recursive: true });
      yield* fileSystem.writeFileString(target, text);
    }

    return root;
  });

const checkProject = (files: Readonly<Record<string, string>>) =>
  runOnDisk(Effect.flatMap(writeProject(files), (root) => checkAdrs(root, folder)));

it('checkAdrs reports problems from the file names, the files, and the index', async () => {
  const problems = await checkProject({
    [indexPath]: indexOf('- [0002: Two](./0002-two.md)\n- [0009: Gone](./0009-gone.md)'),
    'docs/adr/0001-.md': '# ADR 0001: No slug\n',
    'docs/adr/0002-two.md': '# Two\n',
  });

  expect(found(problems)).toEqual([
    ['docs/adr/0001-.md', 'adr-file-name'],
    ['docs/adr/0002-two.md', 'adr-heading'],
    [indexPath, 'adr-index-missing-file'],
  ]);
});

it('checkAdrs reports nothing for a project without an index', async () => {
  const problems = await checkProject({
    'docs/adr/0001-.md': '',
    'docs/adr/0002-two.md': '# Two\n',
  });

  expect(problems).toEqual([]);
});

it('checkAdrs ignores a directory named like an ADR file', async () => {
  const problems = await checkProject({
    [indexPath]: indexOf(''),
    'docs/adr/0001-.md/notes.txt': '',
    'docs/adr/0002-other.md/notes.txt': '',
  });

  expect(problems).toEqual([]);
});

it('checkAdrs reports misnamed files sorted by path', async () => {
  const problems = await checkProject({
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
});

it('checkAdrs fails with the platform error when an ADR cannot be read', async () => {
  const denied = PlatformError.systemError({
    _tag: 'PermissionDenied',
    module: 'FileSystem',
    method: 'readFileString',
  });

  const failure = await runOnDisk(
    Effect.gen(function* () {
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

      return yield* Effect.flip(
        Effect.updateService(checkAdrs(root, folder), FileSystem.FileSystem, denyingRead),
      );
    }),
  );

  expect(failure).toBe(denied);
});

it('checkAdrs fails with the platform error when an ADR cannot be inspected', async () => {
  const denied = PlatformError.systemError({
    _tag: 'PermissionDenied',
    module: 'FileSystem',
    method: 'stat',
  });

  const failure = await runOnDisk(
    Effect.gen(function* () {
      const root = yield* writeProject({
        [indexPath]: indexOf('- [0001: One](./0001-one.md)'),
        'docs/adr/0001-one.md': '# ADR 0001: One\n',
      });

      const deniedPath = join(root, 'docs/adr/0001-one.md');

      const denyingStat = (fileSystem: FileSystem.FileSystem): FileSystem.FileSystem => ({
        ...fileSystem,
        stat: (path) => (path === deniedPath ? Effect.fail(denied) : fileSystem.stat(path)),
      });

      return yield* Effect.flip(
        Effect.updateService(checkAdrs(root, folder), FileSystem.FileSystem, denyingStat),
      );
    }),
  );

  expect(failure).toBe(denied);
});

it.each([
  ['a missing target', 'gone.md'],
  ['a path through a file', 'plain.txt/child.md'],
  ['a link loop', 'docs/adr/0001-.md'],
  ['a name that is too long', `${'x'.repeat(300)}.md`],
])(
  'checkAdrs ignores a link named like an ADR that cannot be a file: %s',
  async (_case, target) => {
    const problems = await runOnDisk(
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const root = yield* writeProject({ [indexPath]: indexOf(''), 'plain.txt': '' });

        yield* fileSystem.symlink(join(root, target), join(root, 'docs/adr/0001-.md'));

        return yield* checkAdrs(root, folder);
      }),
    );

    expect(problems).toEqual([]);
  },
);

it.each([
  ['a broken link', 'gone.md'],
  ['a link loop', indexPath],
])('checkAdrs reports nothing when the index is %s', async (_case, target) => {
  const problems = await runOnDisk(
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const root = yield* writeProject({ 'docs/adr/0002-two.md': '# Two\n' });

      yield* fileSystem.symlink(join(root, target), join(root, indexPath));

      return yield* checkAdrs(root, folder);
    }),
  );

  expect(problems).toEqual([]);
});

it('checkAdrs reports nothing when the docs path is a file', async () => {
  const problems = await checkProject({ docs: '' });

  expect(problems).toEqual([]);
});

it('checkAdrs reads an ADR through a link to a file', async () => {
  const problems = await runOnDisk(
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;

      const root = yield* writeProject({
        [indexPath]: indexOf(''),
        'notes/one.md': '# One\n',
      });

      yield* fileSystem.symlink(join(root, 'notes/one.md'), join(root, 'docs/adr/0001-one.md'));

      return yield* checkAdrs(root, folder);
    }),
  );

  expect(found(problems)).toEqual([
    ['docs/adr/0001-one.md', 'adr-heading'],
    [indexPath, 'adr-index-count'],
  ]);
});

it('checkAdrs ignores links to directories named like ADRs and an index that is a directory', async () => {
  const problems = await runOnDisk(
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const linked = yield* writeProject({ [indexPath]: indexOf(''), 'notes/keep.txt': '' });
      const indexFolder = yield* writeProject({ 'docs/adr/README.md/keep.txt': '' });

      yield* fileSystem.symlink(join(linked, 'notes'), join(linked, 'docs/adr/0001-one.md'));
      yield* fileSystem.symlink(join(linked, 'notes'), join(linked, 'docs/adr/0002-.md'));

      return [...(yield* checkAdrs(linked, folder)), ...(yield* checkAdrs(indexFolder, folder))];
    }),
  );

  expect(problems).toEqual([]);
});
