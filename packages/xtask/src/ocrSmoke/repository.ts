import { dirname, join } from 'node:path';

import { Effect, FileSystem } from 'effect';
import type { PlatformError, Scope } from 'effect';
import type { ChildProcessSpawner } from 'effect/process/ChildProcessSpawner';

import { gitText } from './process.ts';
import type { CommandFailed } from './process.ts';

export interface ReviewRange {
  readonly folder: string;
  readonly base: string;
  readonly head: string;
}

export const sourcePath = 'packages/demo/src/add.ts';
export const nestedTestPath = 'packages/demo/tests/add.test.ts';
export const colocatedTestPath = 'packages/demo/src/add.test.ts';
export const fixturePath = 'packages/cli/tests/fixtures/sample/src/add.ts';

const baseSource = 'export const add = (left: number, right: number) => left + right;\n';

const headFiles = {
  [sourcePath]: 'export const add = (left: number, right: number) => right + left;\n',
  [nestedTestPath]: `import { expect, test } from 'vitest';
import { add } from '../src/add.ts';

test('adds two numbers', () => {
  expect(add(1, 1)).toBe(2);
});
`,
  [colocatedTestPath]: `import { expect, test } from 'vitest';
import { add } from './add.ts';

test('adds a negative number', () => {
  expect(add(1, -1)).toBe(0);
});
`,
  [fixturePath]: baseSource,
};

const stageTree = (folder: string, files: Readonly<Record<string, string>>) =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;

    for (const [relative, contents] of Object.entries(files)) {
      const path = join(folder, relative);

      yield* fileSystem.makeDirectory(dirname(path), { recursive: true });
      yield* fileSystem.writeFileString(path, contents);
    }

    yield* gitText(folder, ['add', '-A']);

    return yield* gitText(folder, ['write-tree']);
  });

export const buildReviewRange = (): Effect.Effect<
  ReviewRange,
  CommandFailed | PlatformError.PlatformError,
  FileSystem.FileSystem | ChildProcessSpawner | Scope.Scope
> =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const folder = yield* fileSystem.makeTempDirectoryScoped({ prefix: 'stomme-ocr-smoke-' });

    yield* gitText(folder, ['init', '-q', '--template=']);

    const baseTree = yield* stageTree(folder, { [sourcePath]: baseSource });
    const base = yield* gitText(folder, ['commit-tree', baseTree, '-m', 'base']);
    const headTree = yield* stageTree(folder, headFiles);
    const head = yield* gitText(folder, ['commit-tree', headTree, '-p', base, '-m', 'head']);

    return { folder, base, head };
  });
