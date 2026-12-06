import { ConfigProvider, Effect, Result } from 'effect';
import { expect, it } from 'vitest';

import { InitRefusal } from './initRefusal.ts';
import { chooseReleaseCommit, resolveReleaseCommit } from './releaseCommit.ts';

const releaseCommit = '0123456789abcdef0123456789abcdef01234567';
const otherCommit = 'fedcba9876543210fedcba9876543210fedcba98';

it('chooseReleaseCommit takes the commit of the release over the override', () => {
  const chosen = chooseReleaseCommit({ version: '1.2.3', commit: releaseCommit }, otherCommit);

  expect(chosen).toEqual({ kind: 'commit', commit: releaseCommit });
});

it('chooseReleaseCommit takes the override when the release knows no commit', () => {
  const chosen = chooseReleaseCommit({ version: '1.2.3' }, otherCommit);

  expect(chosen).toEqual({ kind: 'commit', commit: otherCommit });
});

it('chooseReleaseCommit refuses when neither the release nor the override gives a commit', () => {
  const chosen = chooseReleaseCommit({ version: '1.2.3' }, undefined);

  expect(chosen).toEqual({
    kind: 'refused',
    refusal: { reason: 'unknown-release-commit', version: '1.2.3' },
  });
});

it.each(['', 'v1.2.3', releaseCommit.toUpperCase(), releaseCommit.slice(0, 7)])(
  'chooseReleaseCommit refuses the override "%s"',
  (value) => {
    const chosen = chooseReleaseCommit({ version: '1.2.3' }, value);

    expect(chosen).toEqual({
      kind: 'refused',
      refusal: { reason: 'invalid-release-commit', value },
    });
  },
);

const resolveWith = (environment: Readonly<Record<string, string>>) => {
  const variables = ConfigProvider.fromEnvRecord(environment);
  const resolved = resolveReleaseCommit({ version: '1.2.3' });
  const provided = Effect.provideService(resolved, ConfigProvider.ConfigProvider, variables);

  return Effect.runPromise(Effect.result(provided));
};

it('resolveReleaseCommit reads the override from STOMME_RELEASE_COMMIT', async () => {
  const result = await resolveWith({ STOMME_RELEASE_COMMIT: otherCommit });

  expect(result).toEqual(Result.succeed(otherCommit));
});

it('resolveReleaseCommit fails with a refusal when the variable is not set', async () => {
  const result = await resolveWith({ OTHER_VARIABLE: otherCommit });
  const failure = Result.isFailure(result) ? result.failure : undefined;

  expect(failure).toBeInstanceOf(InitRefusal);
  expect(failure).toMatchObject({ refusal: { reason: 'unknown-release-commit' } });
});
