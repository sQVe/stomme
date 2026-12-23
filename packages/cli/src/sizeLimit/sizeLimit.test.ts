import { join } from 'node:path';

import { NodeServices } from '@effect/platform-node';
import { expect, it } from '@effect/vitest';
import { Effect, FileSystem } from 'effect';

import { commitAll, initRepository } from '../../tests/gitRepository.ts';
import { writeProject } from '../../tests/writeProject.ts';
import { readSourceFiles } from '../fileName/fileName.ts';
import { folderLimit } from './crowdedFolder.ts';
import { productionLimit, testLimit } from './largeFile.ts';
import { checkSizeLimits } from './sizeLimit.ts';

const sources = (folder: string, count: number) =>
  Object.fromEntries(
    Array.from({ length: count }, (_, index) => [`${folder}/file${index}.ts`, 'export {};\n']),
  );

// Commits a project at the limit in `app/src`, and checks the `app` folder after
// `change` edits it.
const checkAfter = Effect.fn('checkAfter')(function* (
  change: (
    fileSystem: FileSystem.FileSystem,
    app: string,
  ) => Effect.Effect<unknown, unknown, FileSystem.FileSystem>,
  commit?: string,
) {
  const fileSystem = yield* FileSystem.FileSystem;

  const root = yield* writeProject({
    '.gitignore': 'build/\n',
    'app/stomme.toml': '',
    ...sources('app/src', folderLimit),
  });

  yield* initRepository(root);
  const target = yield* commitAll(root, 'target');
  const app = join(root, 'app');

  yield* change(fileSystem, app).pipe(Effect.orDie);
  const files = yield* readSourceFiles(app);
  const problems = yield* checkSizeLimits(app, files, [], commit ?? target, 'origin/main');

  return problems.map(({ rule, path }) => [rule, path]);
});

it.effect('checkSizeLimits counts an untracked file in a project inside a larger repository', () =>
  Effect.gen(function* () {
    const problems = yield* checkAfter((fileSystem, app) =>
      fileSystem.writeFileString(join(app, 'src/more.ts'), 'export {};\n'),
    );

    expect(problems).toEqual([['crowded-folder', 'src']]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('checkSizeLimits does not count a file deleted from the working tree', () =>
  Effect.gen(function* () {
    const problems = yield* checkAfter((fileSystem, app) =>
      Effect.andThen(
        fileSystem.remove(join(app, 'src/file0.ts')),
        fileSystem.writeFileString(join(app, 'src/more.ts'), 'export {};\n'),
      ),
    );

    expect(problems).toEqual([]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('checkSizeLimits does not count files that Git ignores', () =>
  Effect.gen(function* () {
    const problems = yield* checkAfter((fileSystem, app) =>
      Effect.andThen(
        fileSystem.makeDirectory(join(app, 'build')),
        Effect.forEach(Object.entries(sources('build', folderLimit + 1)), ([path, text]) =>
          fileSystem.writeFileString(join(app, path), text),
        ),
      ),
    );

    expect(problems).toEqual([]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('checkSizeLimits leaves fixture folders out of the commit too', () =>
  Effect.gen(function* () {
    const root = yield* writeProject({
      'stomme.toml': '',
      ...sources('fixtures', folderLimit + 5),
      ...sources('src', folderLimit),
    });

    yield* initRepository(root);
    const commit = yield* commitAll(root, 'target');
    const files = [...(yield* readSourceFiles(root)), 'src/more.ts'];
    const fileSystem = yield* FileSystem.FileSystem;

    yield* fileSystem.writeFileString(join(root, 'src/more.ts'), 'export {};\n');

    const problems = yield* checkSizeLimits(root, files, [], commit, 'origin/main');

    expect(problems.map(({ rule, path }) => [rule, path])).toEqual([['crowded-folder', 'src']]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('checkSizeLimits accepts a crowded project that the commit does not hold', () =>
  Effect.gen(function* () {
    const root = yield* writeProject({ 'readme.md': '' });

    yield* initRepository(root);
    const commit = yield* commitAll(root, 'target');
    const fileSystem = yield* FileSystem.FileSystem;
    const project = { 'stomme.toml': '', ...sources('src', folderLimit + 1) };

    yield* fileSystem.makeDirectory(join(root, 'src'));

    yield* Effect.forEach(Object.entries(project), ([path, text]) =>
      fileSystem.writeFileString(join(root, path), text),
    );

    const files = yield* readSourceFiles(root);

    expect(yield* checkSizeLimits(root, files, [], commit, 'origin/main')).toEqual([]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('checkSizeLimits fails when it cannot read the commit', () =>
  Effect.gen(function* () {
    const problems = yield* checkAfter(() => Effect.void, 'f'.repeat(40));

    expect(problems).toEqual([['crowded-folder', 'origin/main']]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

const lines = (count: number) => 'export {};\n'.repeat(count);

it.effect('checkSizeLimits counts the lines of tracked and untracked files', () =>
  Effect.gen(function* () {
    const problems = yield* checkAfter((fileSystem, app) =>
      Effect.andThen(
        fileSystem.writeFileString(join(app, 'src/file0.ts'), lines(productionLimit + 1)),
        fileSystem.writeFileString(join(app, 'more.ts'), lines(productionLimit + 1)),
      ),
    );

    expect(new Map(problems.map(([rule, path]) => [path, rule]))).toEqual(
      new Map([
        ['more.ts', 'large-file'],
        ['src/file0.ts', 'large-file'],
      ]),
    );
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('checkSizeLimits does not count the lines of a declaration file', () =>
  Effect.gen(function* () {
    const problems = yield* checkAfter((fileSystem, app) =>
      fileSystem.writeFileString(join(app, 'api.d.ts'), lines(testLimit + 1)),
    );

    expect(problems).toEqual([]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('checkSizeLimits reads the length of a file in the commit', () =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;

    const root = yield* writeProject({
      'app/stomme.toml': '',
      'app/src/long.ts': lines(productionLimit + 5),
    });

    yield* initRepository(root);
    const commit = yield* commitAll(root, 'target');
    const app = join(root, 'app');
    const files = yield* readSourceFiles(app);
    const unchanged = yield* checkSizeLimits(app, files, [], commit, 'origin/main');

    yield* fileSystem.writeFileString(join(app, 'src/long.ts'), lines(productionLimit + 6));
    const grown = yield* checkSizeLimits(app, files, [], commit, 'origin/main');

    expect(unchanged).toEqual([]);
    expect(grown.map(({ rule, path }) => [rule, path])).toEqual([['large-file', 'src/long.ts']]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('checkSizeLimits counts the lines of a tracked file that Git would ignore', () =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const root = yield* writeProject({ 'stomme.toml': '', 'gen/api.ts': lines(productionLimit) });

    yield* initRepository(root);
    const commit = yield* commitAll(root, 'target');

    yield* fileSystem.writeFileString(join(root, '.gitignore'), 'gen/\n');
    yield* fileSystem.writeFileString(join(root, 'gen/api.ts'), lines(productionLimit + 1));

    const files = yield* readSourceFiles(root);
    const problems = yield* checkSizeLimits(root, files, [], commit, 'origin/main');

    expect(problems.map(({ rule, path }) => [rule, path])).toEqual([['large-file', 'gen/api.ts']]);
  }).pipe(Effect.provide(NodeServices.layer)),
);
