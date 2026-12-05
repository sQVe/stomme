import { dirname, join } from 'node:path';

import { Effect, FileSystem, PlatformError } from 'effect';
import { expect, it } from 'vitest';

import { runOnDisk } from '../../tests/runOnDisk.ts';
import type { Problem } from '../problem.ts';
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

const found = (problems: readonly Problem[]) => problems.map(({ path, rule }) => [path, rule]);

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

  const unreadableAdr = FileSystem.layerNoop({
    exists: () => Effect.succeed(true),
    readDirectoryEntries: () => Effect.succeed([{ name: '0001-one.md', type: 'File' }]),
    readFileString: (path) =>
      path.endsWith('README.md') ? Effect.succeed(indexOf('')) : Effect.fail(denied),
  });

  const check = Effect.provide(checkAdrs('/project', folder), unreadableAdr);

  expect(await Effect.runPromise(Effect.flip(check))).toBe(denied);
});
