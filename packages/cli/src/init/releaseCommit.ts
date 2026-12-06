import { fileURLToPath } from 'node:url';

import { Config, Effect, FileSystem, Option, Schema } from 'effect';
import type { PlatformError } from 'effect';

import { isCommit } from '../commit.ts';
import { pathKind } from '../pathKind.ts';
import { refuseInit } from './initRefusal.ts';
import type { InitRefusal, InitRefusalDetail } from './initRefusal.ts';

export type ChosenCommit =
  | { readonly kind: 'commit'; readonly commit: string }
  | { readonly kind: 'refused'; readonly refusal: InitRefusalDetail };

// The release build writes this file with the commit of the release tag.
const releaseFile = fileURLToPath(new URL('../../release.json', import.meta.url));

const commitSchema = Schema.String.check(
  Schema.makeFilter(isCommit, { expected: 'a commit of 40 lowercase hex characters' }),
);

const releaseFileSchema = Schema.fromJsonString(Schema.Struct({ commit: commitSchema }));

// A checkout has no release file, so it knows no commit.
export const readReleaseCommit = (
  file: string,
): Effect.Effect<
  string | undefined,
  PlatformError.PlatformError | Schema.SchemaError,
  FileSystem.FileSystem
> =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;

    if ((yield* pathKind(file)) === 'missing') {
      return undefined;
    }

    const text = yield* fileSystem.readFileString(file);
    const { commit } = yield* Schema.decodeUnknownEffect(releaseFileSchema)(text);

    return commit;
  });

export const overrideVariable = 'STOMME_RELEASE_COMMIT';

// The override serves only a build that knows no commit, such as a checkout, so it can never
// replace the commit of a release.
export const chooseReleaseCommit = (
  version: string,
  recorded: string | undefined,
  override: string | undefined,
): ChosenCommit => {
  if (recorded !== undefined) {
    return { kind: 'commit', commit: recorded };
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
  version: string,
): Effect.Effect<
  string,
  InitRefusal | Config.ConfigError | PlatformError.PlatformError | Schema.SchemaError,
  FileSystem.FileSystem
> =>
  Effect.gen(function* () {
    const recorded = yield* readReleaseCommit(releaseFile);
    const override = yield* Config.option(Config.String(overrideVariable));
    const chosen = chooseReleaseCommit(version, recorded, Option.getOrUndefined(override));

    return chosen.kind === 'commit' ? chosen.commit : yield* refuseInit(chosen.refusal);
  });
