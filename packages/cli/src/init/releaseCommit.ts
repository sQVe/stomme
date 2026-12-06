import { Config, Effect, Option } from 'effect';

import { isCommit } from '../commit.ts';
import type { Release } from '../sync/foundation.ts';
import { refuseInit } from './initRefusal.ts';
import type { InitRefusal, InitRefusalDetail } from './initRefusal.ts';

export type ChosenCommit =
  | { readonly kind: 'commit'; readonly commit: string }
  | { readonly kind: 'refused'; readonly refusal: InitRefusalDetail };

type CommitSource = Pick<Release, 'commit' | 'version'>;

export const overrideVariable = 'STOMME_RELEASE_COMMIT';

// The override serves only a build that knows no commit, such as a checkout, so it can never
// replace the commit of a release.
export const chooseReleaseCommit = (
  { commit, version }: CommitSource,
  override: string | undefined,
): ChosenCommit => {
  if (commit !== undefined) {
    return { kind: 'commit', commit };
  }

  if (override === undefined) {
    return { kind: 'refused', refusal: { reason: 'unknown-release-commit', version } };
  }

  if (!isCommit(override)) {
    return { kind: 'refused', refusal: { reason: 'invalid-release-commit', value: override } };
  }

  return { kind: 'commit', commit: override };
};

export const resolveReleaseCommit = (
  release: CommitSource,
): Effect.Effect<string, InitRefusal | Config.ConfigError> =>
  Effect.gen(function* () {
    const override = yield* Config.option(Config.String(overrideVariable));
    const chosen = chooseReleaseCommit(release, Option.getOrUndefined(override));

    return chosen.kind === 'commit' ? chosen.commit : yield* refuseInit(chosen.refusal);
  });
