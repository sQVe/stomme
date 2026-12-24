import { chmod, mkdir, rm, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { NodeServices } from '@effect/platform-node';
import { describe, expect, it } from '@effect/vitest';
import { Effect, FileSystem } from 'effect';

import { fixtureRepository } from '../../tests/fixtureRepository.ts';
import { commitAll, git, initRepository } from '../../tests/gitRepository.ts';
import { repositoryRoot } from '../../tests/repositoryRoot.ts';
import { writeProject } from '../../tests/writeProject.ts';
import { resolveTarget, targetBranch } from '../git/targetBranch.ts';
import type { TargetBranch } from '../git/targetBranch.ts';
import { checkWeakenedTests, unresolvedTargetProblems } from './weakenedTest.ts';

const target = targetBranch(undefined, undefined);

// Resolves the target the way `stomme check` does, then compares with it.
const checkAgainst = (root: string, branch: TargetBranch, deletionsApproved: boolean) =>
  resolveTarget(root, branch).pipe(
    Effect.flatMap((commit) =>
      checkWeakenedTests(root, commit, branch.reference, deletionsApproved),
    ),
    Effect.catchTag('TargetUnresolved', (unresolved) =>
      unresolvedTargetProblems(root, branch.reference, unresolved),
    ),
  );

// Commits the files as the target branch, then writes the change into the working tree. A file
// set to `undefined` is deleted.
const changedRepository = Effect.fn('changedRepository')(function* (
  base: Readonly<Record<string, string>>,
  change: Readonly<Record<string, string | undefined>>,
) {
  const fileSystem = yield* FileSystem.FileSystem;
  const root = yield* writeProject(base);

  yield* initRepository(root);
  const commit = yield* commitAll(root, 'target');
  yield* git(root, ['update-ref', 'refs/remotes/origin/main', commit]);

  for (const [path, text] of Object.entries(change)) {
    yield* text === undefined
      ? fileSystem.remove(join(root, path))
      : fileSystem.writeFileString(join(root, path), text);
  }

  return root;
});

const testText = "it('kept', () => {});\n\nit('gone', () => {});\n";

describe('checkWeakenedTests', () => {
  it.effect('reports an added skip and a deleted case against the target branch', () =>
    Effect.gen(function* () {
      const root = yield* changedRepository(
        { 'src/a.test.ts': testText },
        { 'src/a.test.ts': "it.skip('kept', () => {});\n" },
      );

      const problems = yield* checkAgainst(root, target, false);

      expect(problems.map(({ path, line }) => [path, line])).toEqual([
        ['src/a.test.ts', 1],
        ['src/a.test.ts', undefined],
      ]);
    }).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect('reports the cases of a deleted test file', () =>
    Effect.gen(function* () {
      const root = yield* changedRepository(
        { 'src/a.test.ts': testText },
        { 'src/a.test.ts': undefined },
      );

      const problems = yield* checkAgainst(root, target, false);

      expect(problems.map(({ message }) => message.split(';')[0])).toEqual([
        'deletes the test case `kept` declared on line 1 where the change forked from `refs/remotes/origin/main`',
        'deletes the test case `gone` declared on line 3 where the change forked from `refs/remotes/origin/main`',
      ]);
    }).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect('accepts a renamed test file that keeps its cases', () =>
    Effect.gen(function* () {
      const root = yield* changedRepository({ 'src/a.test.ts': testText }, {});

      yield* git(root, ['mv', 'src/a.test.ts', 'src/b.test.ts']);

      expect(yield* checkAgainst(root, target, false)).toEqual([]);
    }).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect('compares only the files of a project in a folder of the repository', () =>
    Effect.gen(function* () {
      const root = yield* changedRepository(
        { 'app/src/a.test.ts': testText, 'other/b.test.ts': testText },
        { 'app/src/a.test.ts': testText, 'other/b.test.ts': '' },
      );

      expect(yield* checkAgainst(join(root, 'app'), target, false)).toEqual([]);

      const changed = yield* changedRepository(
        { 'app/src/a.test.ts': testText },
        { 'app/src/a.test.ts': "it('kept', () => {});\n" },
      );

      const problems = yield* checkAgainst(join(changed, 'app'), target, false);

      expect(problems.map(({ path }) => path)).toEqual(['src/a.test.ts']);
    }).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect('reports a target ref that does not resolve and asks to fetch it', () =>
    Effect.gen(function* () {
      const root = yield* writeProject({ 'src/a.test.ts': testText });

      yield* initRepository(root);
      yield* commitAll(root, 'local');

      expect(yield* checkAgainst(root, target, false)).toEqual([
        {
          rule: 'weakened-test',
          path: 'refs/remotes/origin/main',
          message:
            'the ref `refs/remotes/origin/main` does not resolve; fetch `refs/remotes/origin/main` and try again',
        },
      ]);
    }).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect('reports a target that does not resolve when Git cannot read the history', () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const root = yield* writeProject({ 'src/a.test.ts': testText });

      yield* initRepository(root);
      yield* commitAll(root, 'local');
      yield* fileSystem.makeDirectory(join(root, '.git/refs/remotes/origin'), { recursive: true });

      yield* fileSystem.writeFileString(
        join(root, '.git/refs/remotes/origin/main'),
        `${'1'.repeat(40)}\n`,
      );

      const problems = yield* checkAgainst(root, target, false);

      expect(problems.map(({ path }) => path)).toEqual(['refs/remotes/origin/main']);
    }).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect.each([
    { kind: 'a symbolic link', replace: (path: string) => symlink('other.ts', path) },
    { kind: 'a folder', replace: (path: string) => mkdir(path) },
  ])('reports the cases of a test file replaced by $kind', ({ replace }) =>
    Effect.gen(function* () {
      const root = yield* changedRepository(
        { 'src/a.test.ts': testText, 'src/other.ts': testText },
        { 'src/a.test.ts': undefined },
      );

      yield* Effect.promise(() => replace(join(root, 'src/a.test.ts')));

      const problems = yield* checkAgainst(root, target, false);

      expect(problems.map(({ path }) => path)).toEqual(['src/a.test.ts', 'src/a.test.ts']);
    }).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect('reports the cases of a test folder replaced by a link to another folder', () =>
    Effect.gen(function* () {
      const root = yield* changedRepository(
        { 'src/tests/a.test.ts': testText, 'shadow/a.test.ts': testText },
        {},
      );

      yield* Effect.promise(() => rm(join(root, 'src/tests'), { recursive: true }));
      yield* Effect.promise(() => symlink('../shadow', join(root, 'src/tests')));

      const problems = yield* checkAgainst(root, target, false);

      expect(problems.map(({ path }) => path)).toEqual([
        'src/tests/a.test.ts',
        'src/tests/a.test.ts',
      ]);
    }).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect('stops at a changed path that is not UTF-8', () =>
    Effect.gen(function* () {
      const root = yield* writeProject({});

      const name = Buffer.concat([
        Buffer.from(`${root}/a`),
        Buffer.from([0xff]),
        Buffer.from('.test.ts'),
      ]);

      yield* Effect.promise(() => writeFile(name, testText));
      yield* initRepository(root);
      const commit = yield* commitAll(root, 'target');
      yield* git(root, ['update-ref', 'refs/remotes/origin/main', commit]);
      yield* Effect.promise(() => writeFile(name, ''));

      const problems = yield* checkAgainst(root, target, false);

      expect(problems.map(({ message }) => message)).toEqual([
        'cannot compare a path that is not valid UTF-8 with `refs/remotes/origin/main`',
      ]);
    }).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect('reports every form in the rule fixture that fails', () =>
    Effect.gen(function* () {
      const fixture = join(repositoryRoot, 'packages/cli/tests/fixtures/rules/weakened-test/fail');
      const root = yield* fixtureRepository(fixture);
      const problems = yield* checkAgainst(root, target, false);

      expect(
        problems.map(({ rule, path, line, message }) => [rule, path, line, message.split(';')[0]]),
      ).toEqual([
        ['weakened-test', 'src/app.test.ts', 1, 'adds the test skip `it.skip(`'],
        ['weakened-test', 'src/helper.ts', 1, 'adds the suppression `// oxlint-disable`'],
        ['weakened-test', 'src/lib.test.ts', 1, 'adds the test skip `it.skip(`'],
        [
          'weakened-test',
          'src/lib.test.ts',
          undefined,
          'deletes the test case `removed case` declared on line 5 where the change forked from `refs/remotes/origin/main`',
        ],
      ]);
    }).pipe(Effect.provide(NodeServices.layer), Effect.scoped),
  );

  it.effect('compares the sources beside a changed file whose valid name holds U+FFFD', () =>
    Effect.gen(function* () {
      const root = yield* changedRepository(
        { 'notes/\uFFFD.md': 'one', 'src/a.test.ts': testText },
        { 'notes/\uFFFD.md': 'two', 'src/a.test.ts': "it('kept', () => {});\n" },
      );

      const problems = yield* checkAgainst(root, target, false);

      expect(problems.map(({ path }) => path)).toEqual(['src/a.test.ts']);
    }).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect('reports nothing in a repository with no commit', () =>
    Effect.gen(function* () {
      const root = yield* writeProject({ 'src/a.test.ts': testText });

      yield* initRepository(root);

      expect(yield* checkAgainst(root, target, false)).toEqual([]);
    }).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect('reports nothing outside a repository', () =>
    Effect.gen(function* () {
      const root = yield* writeProject({ 'src/a.test.ts': testText });

      expect(yield* checkAgainst(root, target, false)).toEqual([]);
    }).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect('reports a target that does not resolve when Git cannot open `.git`', () =>
    Effect.gen(function* () {
      const root = yield* writeProject({ 'app/src/a.test.ts': testText });

      yield* initRepository(root);
      yield* commitAll(root, 'local');
      yield* Effect.promise(() => chmod(join(root, '.git'), 0o000));

      const problems = yield* checkAgainst(join(root, 'app'), target, false);

      yield* Effect.promise(() => chmod(join(root, '.git'), 0o755));

      expect(problems.map(({ path }) => path)).toEqual(['refs/remotes/origin/main']);
    }).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect('reports a skip that a diff driver would hide', () =>
    Effect.gen(function* () {
      const root = yield* changedRepository(
        { '.gitattributes': '*.ts diff=hide\n', 'src/a.test.ts': testText },
        { 'src/a.test.ts': `// @ts-ignore\n${testText}` },
      );

      yield* git(root, ['config', 'diff.hide.textconv', 'sed s/@ts-ignore/note/']);

      const problems = yield* checkAgainst(root, target, false);

      expect(problems.map(({ path, line }) => [path, line])).toEqual([['src/a.test.ts', 1]]);
    }).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect('reports a skip in a test file moved out of a folder the check skips', () =>
    Effect.gen(function* () {
      const root = yield* changedRepository(
        { 'fixtures/a.test.ts': "it.skip('kept', () => {});\n", 'src/a.ts': '' },
        {},
      );

      yield* git(root, ['mv', 'fixtures/a.test.ts', 'src/a.test.ts']);

      const problems = yield* checkAgainst(root, target, false);

      expect(problems.map(({ path, line }) => [path, line])).toEqual([['src/a.test.ts', 1]]);
    }).pipe(Effect.provide(NodeServices.layer)),
  );
});
