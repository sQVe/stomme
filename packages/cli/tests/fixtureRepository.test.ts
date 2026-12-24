import { join } from 'node:path';

import { NodeServices } from '@effect/platform-node';
import { expect, it } from '@effect/vitest';
import { Effect, FileSystem } from 'effect';

import { runGit } from '../src/git/git.ts';
import { fixtureRepository } from './fixtureRepository.ts';
import { repositoryRoot } from './repositoryRoot.ts';

const fixture = join(repositoryRoot, 'packages/cli/tests/fixtures/rules/no-index-file/pass');

it.effect('copies a fixture without a target branch out of the stomme repository', () =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const root = yield* fixtureRepository(fixture);
    const repository = yield* runGit(root, ['rev-parse', '--git-dir']);

    const copied = yield* fileSystem.readDirectory(root);
    const source = yield* fileSystem.readDirectory(fixture);

    expect(repository.exitCode).not.toBe(0);
    expect(copied.toSorted()).toEqual(source.toSorted());
  }).pipe(Effect.provide(NodeServices.layer), Effect.scoped),
);

it.effect('tracks the files a fixture adds to its target branch', () =>
  Effect.gen(function* () {
    const withBase = join(repositoryRoot, 'packages/cli/tests/fixtures/rules/weakened-test/fail');
    const root = yield* fixtureRepository(withBase);
    const listed = yield* runGit(root, ['ls-files', '--error-unmatch', 'src/helper.ts']);

    expect(listed.exitCode).toBe(0);
  }).pipe(Effect.provide(NodeServices.layer), Effect.scoped),
);
