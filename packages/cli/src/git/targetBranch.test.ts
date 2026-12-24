import { join } from 'node:path';

import { NodeServices } from '@effect/platform-node';
import { describe, expect, it } from '@effect/vitest';
import { Effect, FileSystem } from 'effect';

import { commitAll, git, initRepository } from '../../tests/gitRepository.ts';
import { writeProject } from '../../tests/writeProject.ts';
import { readFileAt, resolveTarget, targetBranch } from './targetBranch.ts';
import type { TargetBranch, TargetFile } from './targetBranch.ts';

const configText = 'schema = 1\n';

const readAtTarget = (root: string, target: TargetBranch, path: string) =>
  resolveTarget(root, target).pipe(
    Effect.flatMap((commit) => readFileAt(root, commit, path, target.reference)),
    Effect.catchTag('TargetUnresolved', ({ reason }) =>
      Effect.succeed({ kind: 'unavailable', reason } satisfies TargetFile),
    ),
  );

describe('targetBranch', () => {
  it.each([
    { base: undefined, github: undefined, reference: 'refs/remotes/origin/main' },
    { base: undefined, github: '', reference: 'refs/remotes/origin/main' },
    { base: undefined, github: 'release', reference: 'refs/remotes/origin/release' },
  ])(
    'tracks $reference without --base, given GITHUB_BASE_REF $github',
    ({ base, github, reference }) => {
      expect(targetBranch(base, github)).toEqual({ kind: 'remoteTracking', reference });
    },
  );

  it('takes --base as an expression over GITHUB_BASE_REF', () => {
    expect(targetBranch('HEAD~1', 'release')).toEqual({ kind: 'expression', reference: 'HEAD~1' });
  });
});

describe('resolveTarget and readFileAt', () => {
  const repositoryWithTarget = Effect.fn('repositoryWithTarget')(function* (
    files: Readonly<Record<string, string>>,
  ) {
    const root = yield* writeProject(files);

    yield* initRepository(root);
    const commit = yield* commitAll(root, 'target');
    yield* git(root, ['update-ref', 'refs/remotes/origin/main', commit]);

    return root;
  });

  it.effect('reads stomme.toml from the remote-tracking ref', () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const root = yield* repositoryWithTarget({ 'stomme.toml': configText });
      const target = targetBranch(undefined, undefined);

      yield* fileSystem.writeFileString(join(root, 'stomme.toml'), 'schema = 2\n');

      expect(yield* readAtTarget(root, target, 'stomme.toml')).toEqual({
        kind: 'text',
        text: configText,
      });
    }).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect('reads stomme.toml of a project in a folder of the repository', () =>
    Effect.gen(function* () {
      const root = yield* repositoryWithTarget({
        'app/stomme.toml': configText,
        'stomme.toml': '',
      });

      const target = targetBranch(undefined, undefined);

      expect(yield* readAtTarget(`${root}/app`, target, 'stomme.toml')).toEqual({
        kind: 'text',
        text: configText,
      });
    }).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect('reports a target without stomme.toml', () =>
    Effect.gen(function* () {
      const root = yield* repositoryWithTarget({ 'README.md': '' });

      expect(yield* readAtTarget(root, targetBranch(undefined, undefined), 'stomme.toml')).toEqual({
        kind: 'missing',
      });
    }).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect('reports stomme.toml of a project folder the target does not have as missing', () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const root = yield* repositoryWithTarget({ 'README.md': '' });

      yield* fileSystem.makeDirectory(join(root, 'app'));
      yield* fileSystem.writeFileString(join(root, 'app/stomme.toml'), configText);

      const read = yield* readAtTarget(
        join(root, 'app'),
        targetBranch(undefined, undefined),
        'stomme.toml',
      );

      expect(read).toEqual({ kind: 'missing' });
    }).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect('reports a target whose tree Git cannot read as unavailable, not missing', () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const root = yield* repositoryWithTarget({ 'stomme.toml': configText });
      const tree = yield* git(root, ['rev-parse', 'HEAD^{tree}']);

      yield* fileSystem.remove(join(root, '.git/objects', tree.slice(0, 2), tree.slice(2)));

      const read = yield* readAtTarget(root, targetBranch(undefined, undefined), 'stomme.toml');

      expect(read.kind).toBe('unavailable');
    }).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect('reports a remote-tracking ref that does not resolve', () =>
    Effect.gen(function* () {
      const root = yield* repositoryWithTarget({ 'stomme.toml': configText });

      expect(yield* readAtTarget(root, targetBranch(undefined, 'release'), 'stomme.toml')).toEqual({
        kind: 'unavailable',
        reason: 'the ref `refs/remotes/origin/release` does not resolve',
      });
    }).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect('does not take a tag named like the full remote-tracking ref', () =>
    Effect.gen(function* () {
      const root = yield* repositoryWithTarget({ 'stomme.toml': configText });

      yield* git(root, ['update-ref', 'refs/tags/refs/remotes/origin/release', 'HEAD']);

      expect(yield* readAtTarget(root, targetBranch(undefined, 'release'), 'stomme.toml')).toEqual({
        kind: 'unavailable',
        reason: 'the ref `refs/remotes/origin/release` does not resolve',
      });
    }).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect('resolves --base as any revision expression', () =>
    Effect.gen(function* () {
      const root = yield* repositoryWithTarget({ 'stomme.toml': configText });

      yield* git(root, ['update-ref', 'refs/tags/base', 'HEAD']);

      expect(yield* readAtTarget(root, targetBranch('base', undefined), 'stomme.toml')).toEqual({
        kind: 'text',
        text: configText,
      });
    }).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect('reads from the merge base when the target moved ahead of HEAD', () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const root = yield* repositoryWithTarget({ 'stomme.toml': configText });
      const base = yield* git(root, ['rev-parse', 'HEAD']);

      yield* fileSystem.writeFileString(join(root, 'stomme.toml'), 'schema = 2\n');
      const ahead = yield* commitAll(root, 'ahead');
      yield* git(root, ['update-ref', 'refs/remotes/origin/main', ahead]);
      yield* git(root, ['update-ref', 'refs/heads/main', base]);

      expect(yield* readAtTarget(root, targetBranch(undefined, undefined), 'stomme.toml')).toEqual({
        kind: 'text',
        text: configText,
      });
    }).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect('reports a target that shares no commit with HEAD', () =>
    Effect.gen(function* () {
      const root = yield* repositoryWithTarget({ 'stomme.toml': configText });
      const tree = yield* git(root, ['rev-parse', 'HEAD^{tree}']);

      const orphan = yield* git(root, [
        '-c',
        'user.name=stomme',
        '-c',
        'user.email=stomme@localhost',
        'commit-tree',
        tree,
        '-m',
        'orphan',
      ]);

      yield* git(root, ['update-ref', 'refs/remotes/origin/main', orphan]);

      expect(yield* readAtTarget(root, targetBranch(undefined, undefined), 'stomme.toml')).toEqual({
        kind: 'unavailable',
        reason: '`HEAD` shares no commit with `refs/remotes/origin/main`',
      });
    }).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect('reports a merge base that Git cannot compute apart from unrelated history', () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const root = yield* repositoryWithTarget({ 'stomme.toml': configText });
      const fork = yield* git(root, ['rev-parse', 'HEAD']);

      yield* fileSystem.writeFileString(join(root, 'stomme.toml'), 'schema = 2\n');
      const ahead = yield* commitAll(root, 'ahead');
      yield* git(root, ['update-ref', 'refs/remotes/origin/main', ahead]);
      yield* git(root, ['update-ref', 'refs/heads/main', fork]);
      yield* fileSystem.writeFileString(join(root, 'stomme.toml'), 'schema = 3\n');
      yield* commitAll(root, 'local');
      yield* fileSystem.remove(join(root, '.git/objects', fork.slice(0, 2), fork.slice(2)));

      expect(yield* readAtTarget(root, targetBranch(undefined, undefined), 'stomme.toml')).toEqual({
        kind: 'unavailable',
        reason: 'Git cannot find the merge base of `HEAD` and `refs/remotes/origin/main`',
      });
    }).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect('reports a folder outside a repository as unavailable', () =>
    Effect.gen(function* () {
      const root = yield* writeProject({ 'stomme.toml': configText });
      const read = yield* readAtTarget(root, targetBranch(undefined, undefined), 'stomme.toml');

      expect(read.kind).toBe('unavailable');
    }).pipe(Effect.provide(NodeServices.layer)),
  );
});
