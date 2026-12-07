import { dirname, join } from 'node:path';

import { Effect, FileSystem, Schema } from 'effect';
import type { PlatformError } from 'effect';
import type { ChildProcessSpawner } from 'effect/process/ChildProcessSpawner';

import { releaseFileName, releaseFileText } from '../../../cli/src/init/releaseCommit.ts';
import { readPackagePins } from '../../../cli/src/sync/foundation.ts';
import type { InvalidPackagePins } from '../../../cli/src/sync/foundation.ts';
import { readManifests } from './packageVersions.ts';
import type { InvalidManifest, PackageManifest } from './packageVersions.ts';
import { cliPackage, writePackedPackages } from './packedPackages.ts';
import type { PackedPackage } from './packedPackages.ts';
import { runProcess } from './runProcess.ts';
import type { ProcessResult } from './runProcess.ts';

export interface PackRequest {
  readonly npm: string;
  readonly commit: string;
  readonly output: string;
  // A release packs the CLI and the other versions npm lacks. A trial packs every public package.
  readonly scope: { readonly kind: 'release'; readonly tag: string } | { readonly kind: 'all' };
}

export type Publication = 'published' | 'unpublished' | 'unknown';

type SelectedPackage = PackageManifest & Pick<PackedPackage, 'publish'>;

export class RegistryFailure extends Schema.TaggedError<
  RegistryFailure,
  { readonly brand: unique symbol }
>()('RegistryFailure', {
  packageName: Schema.String,
  version: Schema.String,
  output: Schema.String,
}) {}

const packRefusalSchema = Schema.Union([
  Schema.Struct({ reason: Schema.Literal('no-cli-package') }),
  Schema.Struct({
    reason: Schema.Literal('tag-version-mismatch'),
    tag: Schema.String,
    version: Schema.String,
  }),
  Schema.Struct({
    reason: Schema.Literal('prerelease-version'),
    name: Schema.String,
    version: Schema.String,
  }),
  Schema.Struct({ reason: Schema.Literal('output-not-empty'), path: Schema.String }),
  Schema.Struct({
    reason: Schema.Literal('release-pin-mismatch'),
    name: Schema.String,
    pin: Schema.UndefinedOr(Schema.String),
    version: Schema.String,
  }),
]);

export type PackRefusal = typeof packRefusalSchema.Type;

export class PackRefused extends Schema.TaggedError<
  PackRefused,
  { readonly brand: unique symbol }
>()('PackRefused', {
  refusal: packRefusalSchema,
}) {}

export class PackFailed extends Schema.TaggedError<PackFailed, { readonly brand: unique symbol }>()(
  'PackFailed',
  {
    path: Schema.String,
    output: Schema.String,
  },
) {}

// `npm view` exits 0 for a version it finds and reports E404 for a version or a package it does
// not. Any other failure, such as an unreachable registry, says nothing about the version.
export const publicationOf = ({ exitCode, output }: ProcessResult): Publication => {
  if (exitCode === 0) {
    return 'published';
  }

  return /\bE404\b/u.test(output) ? 'unpublished' : 'unknown';
};

const isPublished = Effect.fn('isPublished')(function* (
  npm: string,
  { name, version }: PackageManifest,
) {
  const viewArguments = ['view', `${name}@${version}`, 'version', '--json'];
  const result = yield* runProcess(npm, viewArguments, { cwd: process.cwd() });
  const publication = publicationOf(result);

  if (publication === 'unknown') {
    return yield* new RegistryFailure({ packageName: name, version, output: result.output });
  }

  return publication === 'published';
});

const refuse = (refusal: PackRefusal) => new PackRefused({ refusal });

const tarballName = ({ name, version }: PackageManifest) =>
  `${name.replace(/^@/u, '').replaceAll('/', '-')}-${version}.tgz`;

const hasPrerelease = ({ version }: PackageManifest) => {
  const [versionWithoutBuild = ''] = version.split('+', 1);

  return versionWithoutBuild.includes('-');
};

// The CLI names the versions of the other packages, so it is published after them.
const packagesToPack = Effect.fn('packagesToPack')(function* (
  manifests: readonly PackageManifest[],
  { npm, scope }: PackRequest,
) {
  const publicPackages = manifests.filter(({ isPrivate }) => !isPrivate);
  const others = publicPackages.filter(({ name }) => name !== cliPackage);
  const cli = publicPackages.filter(({ name }) => name === cliPackage);
  const ordered = [...others, ...cli];

  if (scope.kind === 'all') {
    return ordered.map((manifest) => ({ ...manifest, publish: false }));
  }

  const selected: SelectedPackage[] = [];

  for (const manifest of ordered) {
    const publish = !(yield* isPublished(npm, manifest));

    if (publish || manifest.name === cliPackage) {
      selected.push({ ...manifest, publish });
    }
  }

  return selected;
});

const checkReleasePins = Effect.fn('checkReleasePins')(function* (
  root: string,
  packages: readonly SelectedPackage[],
) {
  const publishing = packages.filter(({ name, publish }) => publish && name !== cliPackage);

  if (publishing.length === 0) {
    return yield* Effect.void;
  }

  const pins = yield* readPackagePins(join(root, 'packages.toml'));

  for (const { name, version } of publishing) {
    const pin = Object.hasOwn(pins, name) ? pins[name] : undefined;

    if (pin !== version) {
      return yield* refuse({ reason: 'release-pin-mismatch', name, pin, version });
    }
  }

  return yield* Effect.void;
});

const packPackage = Effect.fn('packPackage')(function* (
  root: string,
  manifest: SelectedPackage,
  output: string,
) {
  const fileSystem = yield* FileSystem.FileSystem;
  const file = tarballName(manifest);
  const folder = join(root, dirname(manifest.path));

  const packed = yield* runProcess('pnpm', ['pack', '--pack-destination', output], {
    cwd: folder,
  });

  const hasTarball = packed.exitCode === 0 && (yield* fileSystem.exists(join(output, file)));

  if (!hasTarball) {
    return yield* new PackFailed({ path: manifest.path, output: packed.output });
  }

  return { name: manifest.name, version: manifest.version, file, publish: manifest.publish };
});

// The release file is in the CLI folder only while the CLI is packed, so a checkout never reads
// the commit of an earlier release.
const withReleaseFile = Effect.fn('withReleaseFile')(function* <Value, Failure, Services>(
  folder: string,
  commit: string,
  packing: Effect.Effect<Value, Failure, Services>,
) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = join(folder, releaseFileName);
  const remove = Effect.ignore(fileSystem.remove(path, { force: true }));

  yield* fileSystem.writeFileString(path, releaseFileText(commit));

  return yield* Effect.ensuring(packing, remove);
});

// Packs the tarballs of a release into an empty folder and lists them there. The gate tests
// these tarballs and npm publishes them, so no package is packed a second time.
export const packRelease = Effect.fn('packRelease')(function* (
  root: string,
  request: PackRequest,
): Effect.fn.Return<
  readonly PackedPackage[],
  | InvalidManifest
  | InvalidPackagePins
  | PackFailed
  | PackRefused
  | PlatformError.PlatformError
  | RegistryFailure
  | Schema.SchemaError,
  FileSystem.FileSystem | ChildProcessSpawner
> {
  const { commit, output, scope } = request;
  const fileSystem = yield* FileSystem.FileSystem;
  const manifests = yield* readManifests(root);
  const cli = manifests.find(({ name, isPrivate }) => name === cliPackage && !isPrivate);

  if (cli === undefined) {
    return yield* refuse({ reason: 'no-cli-package' });
  }

  if (scope.kind === 'release' && scope.tag !== `v${cli.version}`) {
    return yield* refuse({
      reason: 'tag-version-mismatch',
      tag: scope.tag,
      version: cli.version,
    });
  }

  yield* fileSystem.makeDirectory(output, { recursive: true });

  if ((yield* fileSystem.readDirectory(output)).length > 0) {
    return yield* refuse({ reason: 'output-not-empty', path: output });
  }

  const manifestsToPack = yield* packagesToPack(manifests, request);
  const prerelease = manifestsToPack.find(hasPrerelease);

  if (prerelease !== undefined) {
    const { name, version } = prerelease;

    return yield* refuse({ reason: 'prerelease-version', name, version });
  }

  yield* checkReleasePins(root, manifestsToPack);

  const packEach = manifestsToPack.map((manifest) => packPackage(root, manifest, output));
  const packing = Effect.all(packEach);
  const cliFolder = join(root, dirname(cli.path));
  const packed = yield* withReleaseFile(cliFolder, commit, packing);

  yield* writePackedPackages(output, packed);

  return packed;
});
