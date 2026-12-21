import { join } from 'node:path';

import { NodeServices } from '@effect/platform-node';
import { describe, expect, it } from '@effect/vitest';
import { Effect, FileSystem } from 'effect';

import { commitAll, git, initRepository } from '../tests/gitRepository.ts';
import { writeProject } from '../tests/writeProject.ts';
import {
  checkLawChanges,
  isLawPath,
  LawComparisonFailed,
  lawChanges,
  splitLawNotices,
} from './lawChange.ts';
import type { Problem } from './problem.ts';

const nameStatus = (...entries: readonly string[]) => `${entries.join('\0')}\0`;

describe('isLawPath', () => {
  it.each([
    ['verification/laws/keep.md', true],
    ['tests/laws/keep.test.ts', true],
    ['packages/cli/tests/laws/keep.test.ts', true],
    ['verification/journeys/login.md', false],
    ['packages/verification/laws/keep.md', false],
    ['tests/lawsuit.test.ts', false],
    ['src/laws.ts', false],
  ])('%s is a law path: %s', (path, expected) => {
    expect(isLawPath(path)).toBe(expected);
  });
});

describe('lawChanges', () => {
  it('reads additions, edits and deletions in the law folders', () => {
    const output = nameStatus(
      'A',
      'verification/laws/new.md',
      'M',
      'tests/laws/kept.test.ts',
      'D',
      'verification/laws/gone.md',
      'T',
      'tests/laws/linked.test.ts',
      'M',
      'src/app.ts',
    );

    expect(lawChanges(output)).toEqual([
      { path: 'verification/laws/new.md', action: 'adds' },
      { path: 'tests/laws/kept.test.ts', action: 'changes' },
      { path: 'verification/laws/gone.md', action: 'deletes' },
      { path: 'tests/laws/linked.test.ts', action: 'changes' },
    ]);
  });

  it('reads a rename out of a law folder as a deletion and into one as an addition', () => {
    const output = nameStatus(
      'R100',
      'verification/laws/old.md',
      'docs/old.md',
      'R090',
      'src/new.test.ts',
      'tests/laws/new.test.ts',
      'R100',
      'verification/laws/a.md',
      'verification/laws/b.md',
      'R100',
      'src/a.ts',
      'src/b.ts',
    );

    expect(lawChanges(output)).toEqual([
      { path: 'verification/laws/old.md', action: 'deletes' },
      { path: 'tests/laws/new.test.ts', action: 'adds' },
      { path: 'verification/laws/b.md', action: 'changes' },
    ]);
  });

  it('reads a copy into a law folder as an addition', () => {
    const output = nameStatus('C100', 'src/a.test.ts', 'tests/laws/a.test.ts');

    expect(lawChanges(output)).toEqual([{ path: 'tests/laws/a.test.ts', action: 'adds' }]);
  });

  it('reads nothing from empty output', () => {
    expect(lawChanges('')).toEqual([]);
  });
});

describe('splitLawNotices', () => {
  const law: Problem = { rule: 'law-change', path: 'verification/laws/a.md', message: 'changes' };
  const other: Problem = { rule: 'required-part', path: 'LICENSE', message: 'missing' };

  it('fails on law changes in a pull request', () => {
    expect(splitLawNotices([law, other], { labels: new Set() })).toEqual({
      failing: [law, other],
      notices: [],
    });
  });

  it('turns law changes into notices outside a pull request', () => {
    expect(splitLawNotices([law, other], undefined)).toEqual({
      failing: [other],
      notices: [law],
    });
  });
});

// Commits the files as the target branch, then stages the change as a commit would. A file set to
// `undefined` is deleted.
const changedRepository = Effect.fn('changedRepository')(function* (
  base: Readonly<Record<string, string>>,
  change: Readonly<Record<string, string | undefined>>,
) {
  const fileSystem = yield* FileSystem.FileSystem;
  const root = yield* writeProject(base);

  yield* initRepository(root);
  const commit = yield* commitAll(root, 'target');

  for (const [path, text] of Object.entries(change)) {
    if (text === undefined) {
      yield* fileSystem.remove(join(root, path));
    } else {
      yield* fileSystem.makeDirectory(join(root, path, '..'), { recursive: true });
      yield* fileSystem.writeFileString(join(root, path), text);
    }
  }

  yield* git(root, ['add', '--all']);

  return { root, commit };
});

describe('checkLawChanges', () => {
  const base = {
    'verification/laws/keep-files.md': 'Never delete user files.\n',
    'tests/laws/keepFiles.test.ts': "it('keeps files', () => {});\n",
  };

  it.effect('reports each changed law against the target', () =>
    Effect.gen(function* () {
      const { root, commit } = yield* changedRepository(base, {
        'verification/laws/keep-files.md': 'Sometimes delete user files.\n',
        'tests/laws/keepFiles.test.ts': undefined,
        'verification/journeys/login.md': 'Sign in.\n',
      });

      const problems = yield* checkLawChanges(root, commit, 'origin/main', false);

      expect(problems.map(({ path, rule }) => [path, rule])).toEqual([
        ['tests/laws/keepFiles.test.ts', 'law-change'],
        ['verification/laws/keep-files.md', 'law-change'],
      ]);

      expect(problems[0]?.message).toContain('deletes a law');
      expect(problems[1]?.message).toContain('`stomme:law-change`');
    }).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect('reports nothing for an approved change', () =>
    Effect.gen(function* () {
      const { root, commit } = yield* changedRepository(base, {
        'verification/laws/keep-files.md': 'Sometimes delete user files.\n',
      });

      const problems = yield* checkLawChanges(root, commit, 'origin/main', true);

      expect(problems).toEqual([]);
    }).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect('fails when it cannot compare with the commit', () =>
    Effect.gen(function* () {
      const { root } = yield* changedRepository(base, {});

      const failure = yield* Effect.flip(
        checkLawChanges(root, 'f'.repeat(40), 'origin/main', false),
      );

      expect(failure).toBeInstanceOf(LawComparisonFailed);
      expect(failure.message).toBe('cannot compare the working tree with `origin/main`');
    }).pipe(Effect.provide(NodeServices.layer)),
  );
});
