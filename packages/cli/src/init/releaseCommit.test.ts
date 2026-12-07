import { join } from 'node:path';

import { NodeServices } from '@effect/platform-node';
import { expect, it } from '@effect/vitest';
import { ConfigProvider, Effect, Result } from 'effect';

import { writeProject } from '../../tests/writeProject.ts';
import { InitRefusal } from './initRefusal.ts';
import { chooseReleaseCommit, readReleaseCommit, resolveReleaseCommit } from './releaseCommit.ts';

const releaseCommit = '0123456789abcdef0123456789abcdef01234567';
const otherCommit = 'fedcba9876543210fedcba9876543210fedcba98';

it('chooseReleaseCommit takes the commit of the release over the override', () => {
  const chosen = chooseReleaseCommit('1.2.3', releaseCommit, otherCommit);

  expect(chosen).toEqual({ kind: 'commit', commit: releaseCommit });
});

it('chooseReleaseCommit takes the override when the release knows no commit', () => {
  const chosen = chooseReleaseCommit('1.2.3', undefined, otherCommit);

  expect(chosen).toEqual({ kind: 'commit', commit: otherCommit });
});

it('chooseReleaseCommit refuses when neither the release nor the override gives a commit', () => {
  const chosen = chooseReleaseCommit('1.2.3', undefined, undefined);

  expect(chosen).toEqual({
    kind: 'refused',
    refusal: { reason: 'unknown-release-commit', version: '1.2.3' },
  });
});

it.each(['', 'v1.2.3', releaseCommit.toUpperCase(), releaseCommit.slice(0, 7)])(
  'chooseReleaseCommit refuses the override "%s"',
  (value) => {
    const chosen = chooseReleaseCommit('1.2.3', undefined, value);

    expect(chosen).toEqual({
      kind: 'refused',
      refusal: { reason: 'invalid-release-commit', value },
    });
  },
);

const resolveWith = (environment: Readonly<Record<string, string>>) => {
  const variables = ConfigProvider.fromEnvRecord(environment);
  const resolved = resolveReleaseCommit('1.2.3');
  const provided = Effect.provideService(resolved, ConfigProvider.ConfigProvider, variables);

  return Effect.result(provided);
};

it.effect('resolveReleaseCommit reads the override from STOMME_RELEASE_COMMIT', () =>
  Effect.gen(function* () {
    const result = yield* resolveWith({ STOMME_RELEASE_COMMIT: otherCommit });

    expect(result).toEqual(Result.succeed(otherCommit));
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('resolveReleaseCommit fails with a refusal when the variable is not set', () =>
  Effect.gen(function* () {
    const result = yield* resolveWith({ OTHER_VARIABLE: otherCommit });
    const failure = Result.isFailure(result) ? result.failure : undefined;

    expect(failure).toBeInstanceOf(InitRefusal);
    expect(failure).toMatchObject({ refusal: { reason: 'unknown-release-commit' } });
  }).pipe(Effect.provide(NodeServices.layer)),
);

const readCommit = (files: Readonly<Record<string, string>>) =>
  Effect.flatMap(writeProject(files), (folder) =>
    Effect.result(readReleaseCommit(join(folder, 'release.json'))),
  );

it.effect('readReleaseCommit returns no commit when the release file is missing', () =>
  Effect.gen(function* () {
    const result = yield* readCommit({});

    expect(result).toEqual(Result.succeed(undefined));
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('readReleaseCommit returns the commit that the release file records', () =>
  Effect.gen(function* () {
    const result = yield* readCommit({ 'release.json': JSON.stringify({ commit: releaseCommit }) });

    expect(result).toEqual(Result.succeed(releaseCommit));
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect.each([
  { name: 'a tag in place of the commit', text: JSON.stringify({ commit: 'v1.2.3' }) },
  { name: 'no commit', text: '{}' },
  { name: 'text that is not JSON', text: releaseCommit },
])('readReleaseCommit fails for a release file with $name', ({ text }) =>
  Effect.gen(function* () {
    const result = yield* readCommit({ 'release.json': text });

    expect(Result.isFailure(result)).toBe(true);
  }).pipe(Effect.provide(NodeServices.layer)),
);
