import { join } from 'node:path';

import { Effect, FileSystem, Schema } from 'effect';
import type { PlatformError } from 'effect';

import { pathKind } from '../../../cli/src/pathKind.ts';
import { readPackagePins } from '../../../cli/src/sync/foundation.ts';
import type { InvalidPackagePins } from '../../../cli/src/sync/foundation.ts';

export interface PackageManifest {
  readonly name: string;
  readonly version: string;
  readonly isPrivate: boolean;
  // The path of the manifest from the repository root.
  readonly path: string;
}

export interface PinDisagreement {
  readonly name: string;
  readonly pinned: string;
  readonly version: string;
  readonly path: string;
}

export class InvalidManifest extends Schema.TaggedError<
  InvalidManifest,
  { readonly brand: unique symbol }
>()('InvalidManifest', {
  path: Schema.String,
  message: Schema.String,
}) {}

const pinFile = 'packages.toml';
const packagesFolder = 'packages';
const manifestFile = 'package.json';
const plainVersion = /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/u;

const manifestSchema = Schema.fromJsonString(
  Schema.Struct({
    name: Schema.String,
    version: Schema.String,
    private: Schema.optional(Schema.Boolean),
  }),
);

const versionParts = (version: string) =>
  plainVersion.test(version) ? version.split('.').map(BigInt) : undefined;

const isAtMost = (pinned: readonly bigint[], local: readonly bigint[]) => {
  for (const [index, part] of pinned.entries()) {
    const localPart = local[index] ?? 0n;

    if (part !== localPart) {
      return part < localPart;
    }
  }

  return true;
};

// A pin names a version that npm already has, so it may trail the local version until a release
// moves it. Only plain `major.minor.patch` versions are ordered. Any other form must match.
const pinIsValid = (pinned: string, local: string) => {
  const pinnedParts = versionParts(pinned);
  const localParts = versionParts(local);

  if (pinnedParts === undefined || localParts === undefined) {
    return pinned === local;
  }

  return isAtMost(pinnedParts, localParts);
};

// A pin with no local package, such as one for a package of another repository, is not checked.
export const pinDisagreements = (
  pins: Readonly<Record<string, string>>,
  manifests: readonly PackageManifest[],
): PinDisagreement[] => {
  const disagreements: PinDisagreement[] = [];

  for (const { name, version, path } of manifests) {
    const pinned = Object.hasOwn(pins, name) ? pins[name] : undefined;

    if (pinned !== undefined && !pinIsValid(pinned, version)) {
      disagreements.push({ name, pinned, version, path });
    }
  }

  return disagreements;
};

const readManifest = Effect.fn('readManifest')(function* (root: string, path: string) {
  const fileSystem = yield* FileSystem.FileSystem;
  const text = yield* fileSystem.readFileString(join(root, path));

  const manifest = yield* Schema.decodeEffect(manifestSchema)(text).pipe(
    Effect.mapError(({ message }) => new InvalidManifest({ path, message })),
  );

  return {
    name: manifest.name,
    version: manifest.version,
    isPrivate: manifest.private === true,
    path,
  };
});

// The manifest of every package in the repository, in the order of the folder names.
export const readManifests = Effect.fn('readManifests')(function* (
  root: string,
): Effect.fn.Return<
  PackageManifest[],
  InvalidManifest | PlatformError.PlatformError,
  FileSystem.FileSystem
> {
  const fileSystem = yield* FileSystem.FileSystem;
  const names = yield* fileSystem.readDirectory(join(root, packagesFolder));
  const paths = names.toSorted().map((name) => `${packagesFolder}/${name}/${manifestFile}`);
  const kinds = yield* Effect.forEach(paths, (path) => pathKind(join(root, path)));
  const manifestPaths = paths.filter((_path, index) => kinds[index] === 'file');

  return yield* Effect.forEach(manifestPaths, (path) => readManifest(root, path));
});

export const checkPackageVersions = Effect.fn('checkPackageVersions')(function* (
  root: string,
): Effect.fn.Return<
  PinDisagreement[],
  InvalidManifest | InvalidPackagePins | PlatformError.PlatformError | Schema.SchemaError,
  FileSystem.FileSystem
> {
  const pins = yield* readPackagePins(join(root, pinFile));
  const manifests = yield* readManifests(root);

  return pinDisagreements(pins, manifests);
});
