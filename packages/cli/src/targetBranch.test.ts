import { NodeServices } from '@effect/platform-node';
import { describe, expect, it } from '@effect/vitest';
import { Effect } from 'effect';

import { commitAll, git, initRepository } from '../tests/gitRepository.ts';
import { writeProject } from '../tests/writeProject.ts';
import { readTargetConfig, targetBranch } from './targetBranch.ts';

const configText = 'schema = 1\n';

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

describe('readTargetConfig', () => {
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
      const root = yield* repositoryWithTarget({ 'stomme.toml': configText });
      const target = targetBranch(undefined, undefined);

      expect(yield* readTargetConfig(root, target)).toEqual({ kind: 'config', text: configText });
    }).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect('reads stomme.toml of a project in a folder of the repository', () =>
    Effect.gen(function* () {
      const root = yield* repositoryWithTarget({
        'app/stomme.toml': configText,
        'stomme.toml': '',
      });

      const target = targetBranch(undefined, undefined);

      expect(yield* readTargetConfig(`${root}/app`, target)).toEqual({
        kind: 'config',
        text: configText,
      });
    }).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect('reports a target without stomme.toml', () =>
    Effect.gen(function* () {
      const root = yield* repositoryWithTarget({ 'README.md': '' });

      expect(yield* readTargetConfig(root, targetBranch(undefined, undefined))).toEqual({
        kind: 'noConfig',
      });
    }).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect('reports a remote-tracking ref that does not resolve', () =>
    Effect.gen(function* () {
      const root = yield* repositoryWithTarget({ 'stomme.toml': configText });

      expect(yield* readTargetConfig(root, targetBranch(undefined, 'release'))).toEqual({
        kind: 'unavailable',
        reason: 'the ref `refs/remotes/origin/release` does not resolve',
      });
    }).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect('does not take a tag named like the branch for the remote-tracking ref', () =>
    Effect.gen(function* () {
      const root = yield* repositoryWithTarget({ 'stomme.toml': configText });

      yield* git(root, ['update-ref', 'refs/tags/origin/release', 'HEAD']);

      expect(yield* readTargetConfig(root, targetBranch(undefined, 'release'))).toEqual({
        kind: 'unavailable',
        reason: 'the ref `refs/remotes/origin/release` does not resolve',
      });
    }).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect('resolves --base as any revision expression', () =>
    Effect.gen(function* () {
      const root = yield* repositoryWithTarget({ 'stomme.toml': configText });

      yield* git(root, ['update-ref', 'refs/tags/base', 'HEAD']);

      expect(yield* readTargetConfig(root, targetBranch('base', undefined))).toEqual({
        kind: 'config',
        text: configText,
      });
    }).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect('reports a folder outside a repository as unavailable', () =>
    Effect.gen(function* () {
      const root = yield* writeProject({ 'stomme.toml': configText });
      const read = yield* readTargetConfig(root, targetBranch(undefined, undefined));

      expect(read.kind).toBe('unavailable');
    }).pipe(Effect.provide(NodeServices.layer)),
  );
});
