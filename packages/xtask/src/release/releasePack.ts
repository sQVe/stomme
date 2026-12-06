import { dirname, join } from 'node:path';

import { Data, Effect, FileSystem } from 'effect';
import type { PlatformError, Schema } from 'effect';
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

export type PackRefusal =
  | { readonly reason: 'no-cli-package' }
  | { readonly reason: 'tag-version-mismatch'; readonly tag: string; readonly version: string }
  | { readonly reason: 'prerelease-version'; readonly name: string; readonly version: string }
  | { readonly reason: 'output-not-empty'; readonly path: string }
  | {
      readonly reason: 'release-pin-mismatch';
      readonly name: string;
      readonly pin: string | undefined;
      readonly version: string;
    };

export type Publication = 'published' | 'unpublished' | 'unknown';

type SelectedPackage = PackageManifest & Pick<PackedPackage, 'publish'>;

export class RegistryFailure extends Data.TaggedError('RegistryFailure')<{
  readonly name: string;
  readonly version: string;
  readonly output: string;
}> {}

export class PackRefused extends Data.TaggedError('PackRefused')<{
  readonly refusal: PackRefusal;
}> {}

export class PackFailed extends Data.TaggedError('PackFailed')<{
  readonly path: string;
  readonly output: string;
}> {}

// `npm view` exits 0 for a version it finds and reports E404 for a version or a package it does
// not. Any other failure, such as an unreachable registry, says nothing about the version.
export const publicationOf = ({ exitCode, output }: ProcessResult): Publication => {
  if (exitCode === 0) {
    return 'published';
  }

  return /\bE404\b/u.test(output) ? 'unpublished' : 'unknown';
};

const isPublished = (npm: string, { name, version }: PackageManifest) =>
  Effect.gen(function* () {
    const viewArguments = ['view', `${name}@${version}`, 'version', '--json'];
    const result = yield* runProcess(npm, viewArguments, { cwd: process.cwd() });
    const publication = publicationOf(result);

    if (publication === 'unknown') {
      return yield* new RegistryFailure({ name, version, output: result.output });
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
const packagesToPack = (manifests: readonly PackageManifest[], { npm, scope }: PackRequest) =>
  Effect.gen(function* () {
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

const checkReleasePins = (root: string, packages: readonly SelectedPackage[]) =>
  Effect.gen(function* () {
    const publishing = packages.filter(({ name, publish }) => publish && name !== cliPackage);

    if (publishing.length === 0) {
      return;
    }

    const pins = yield* readPackagePins(join(root, 'packages.toml'));

    for (const { name, version } of publishing) {
      const pin = Object.hasOwn(pins, name) ? pins[name] : undefined;

      if (pin !== version) {
        yield* refuse({ reason: 'release-pin-mismatch', name, pin, version });
      }
    }
  });

const packPackage = (root: string, manifest: SelectedPackage, output: string) =>
  Effect.gen(function* () {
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
const withReleaseFile = <Value, Failure, Services>(
  folder: string,
  commit: string,
  packing: Effect.Effect<Value, Failure, Services>,
) =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const path = join(folder, releaseFileName);
    const remove = Effect.ignore(fileSystem.remove(path, { force: true }));

    yield* fileSystem.writeFileString(path, releaseFileText(commit));

    return yield* Effect.ensuring(packing, remove);
  });

// Packs the tarballs of a release into an empty folder and lists them there. The gate tests
// these tarballs and npm publishes them, so no package is packed a second time.
export const packRelease = (
  root: string,
  request: PackRequest,
): Effect.Effect<
  readonly PackedPackage[],
  | InvalidManifest
  | InvalidPackagePins
  | PackFailed
  | PackRefused
  | PlatformError.PlatformError
  | RegistryFailure
  | Schema.SchemaError,
  FileSystem.FileSystem | ChildProcessSpawner
> =>
  Effect.gen(function* () {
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
