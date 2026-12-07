import { join } from 'node:path';

import { NodeServices } from '@effect/platform-node';
import { expect, it } from '@effect/vitest';
import { Effect, FileSystem } from 'effect';

import { runGit } from '../src/git.ts';
import { fixtureRepository } from './fixtureRepository.ts';
import { repositoryRoot } from './repositoryRoot.ts';

const fixture = join(repositoryRoot, 'packages/cli/tests/fixtures/rules/no-index-file/pass');

it.effect('copies a fixture without a target branch out of the stomme repository', () =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const root = yield* fixtureRepository(fixture);
    const repository = yield* runGit(root, ['rev-parse', '--git-dir']);

    expect(repository.exitCode).not.toBe(0);
    expect(yield* fileSystem.readDirectory(root)).toEqual(yield* fileSystem.readDirectory(fixture));
  }).pipe(Effect.provide(NodeServices.layer), Effect.scoped),
);
