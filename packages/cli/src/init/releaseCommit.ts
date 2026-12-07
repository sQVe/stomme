import { fileURLToPath } from 'node:url';

import { Config, Effect, FileSystem, Option, Schema } from 'effect';
import type { PlatformError } from 'effect';

import { isCommit } from '../commit.ts';
import { pathKind } from '../pathKind.ts';
import { refused, refuseInit } from './initRefusal.ts';
import type { InitRefusal, Refused } from './initRefusal.ts';

export type ChosenCommit = { readonly kind: 'commit'; readonly commit: string } | Refused;

// The release build writes this file with the commit of the release tag.
export const releaseFileName = 'release.json';

const releaseFile = fileURLToPath(new URL(`../../${releaseFileName}`, import.meta.url));

const commitSchema = Schema.String.check(
  Schema.makeFilter(isCommit, { expected: 'a commit of 40 lowercase hex characters' }),
);

const releaseFileSchema = Schema.fromJsonString(Schema.Struct({ commit: commitSchema }));

export const releaseFileText = (commit: string): string => `{ "commit": "${commit}" }\n`;

// A checkout has no release file, so it knows no commit.
export const readReleaseCommit = Effect.fn('readReleaseCommit')(function* (
  file: string,
): Effect.fn.Return<
  string | undefined,
  PlatformError.PlatformError | Schema.SchemaError,
  FileSystem.FileSystem
> {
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
    return refused({ reason: 'unknown-release-commit', version });
  }

  if (!isCommit(override)) {
    return refused({ reason: 'invalid-release-commit', value: override });
  }

  return { kind: 'commit', commit: override };
};

export const resolveReleaseCommit = Effect.fn('resolveReleaseCommit')(function* (
  version: string,
): Effect.fn.Return<
  string,
  InitRefusal | Config.ConfigError | PlatformError.PlatformError | Schema.SchemaError,
  FileSystem.FileSystem
> {
  const recorded = yield* readReleaseCommit(releaseFile);
  const override = yield* Config.option(Config.String(overrideVariable));
  const chosen = chooseReleaseCommit(version, recorded, Option.getOrUndefined(override));

  return chosen.kind === 'commit' ? chosen.commit : yield* refuseInit(chosen.refusal);
});
