import { dirname, join } from 'node:path';

import { Context, Data, Effect, FileSystem, Layer } from 'effect';
import type { PlatformError } from 'effect';
import { ChildProcessSpawner } from 'effect/process/ChildProcessSpawner';

import { readManifests } from './packageVersions.ts';
import type { InvalidManifest, PackageManifest } from './packageVersions.ts';
import { cliPackage, writePackedPackages } from './packedPackages.ts';
import type { PackedPackage } from './packedPackages.ts';
import { runProcess } from './runProcess.ts';
import type { ProcessResult } from './runProcess.ts';

export interface PackRequest {
  readonly commit: string;
  readonly output: string;
  // A release packs the versions npm lacks. A trial run packs every public package.
  readonly scope: { readonly kind: 'release'; readonly tag: string } | { readonly kind: 'all' };
}

export type PackRefusal =
  | { readonly reason: 'no-cli-package' }
  | { readonly reason: 'tag-version-mismatch'; readonly tag: string; readonly version: string }
  | { readonly reason: 'output-not-empty'; readonly path: string };

export type Publication = 'published' | 'unpublished' | 'unknown';

export class RegistryFailure extends Data.TaggedError('RegistryFailure')<{
  readonly name: string;
  readonly version: string;
  readonly output: string;
}> {}

export class PublishedVersions extends Context.Service<
  PublishedVersions,
  {
    readonly isPublished: (
      name: string,
      version: string,
    ) => Effect.Effect<boolean, PlatformError.PlatformError | RegistryFailure>;
  }
>()('stomme/PublishedVersions') {}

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

export const publishedVersionsLayer: Layer.Layer<PublishedVersions, never, ChildProcessSpawner> =
  Layer.effect(
    PublishedVersions,
    Effect.gen(function* () {
      const spawner = yield* ChildProcessSpawner;

      return {
        isPublished: (name, version) =>
          Effect.gen(function* () {
            const viewArguments = ['view', `${name}@${version}`, 'version', '--json'];
            const result = yield* runProcess('npm', viewArguments, { cwd: process.cwd() });
            const publication = publicationOf(result);

            if (publication === 'unknown') {
              return yield* new RegistryFailure({ name, version, output: result.output });
            }

            return publication === 'published';
          }).pipe(Effect.provideService(ChildProcessSpawner, spawner)),
      };
    }),
  );

const releaseFile = 'release.json';

const refuse = (refusal: PackRefusal) => new PackRefused({ refusal });

const tarballName = ({ name, version }: PackageManifest) =>
  `${name.replace(/^@/u, '').replaceAll('/', '-')}-${version}.tgz`;

const unpublishedOf = (manifests: readonly PackageManifest[]) =>
  Effect.gen(function* () {
    const registry = yield* PublishedVersions;
    const unpublished: PackageManifest[] = [];

    for (const manifest of manifests) {
      if (!(yield* registry.isPublished(manifest.name, manifest.version))) {
        unpublished.push(manifest);
      }
    }

    return unpublished;
  });

// The public packages in the scope, with the CLI last. The CLI names the versions of the other
// packages, so it is published after them.
const packagesToPack = (manifests: readonly PackageManifest[], scope: PackRequest['scope']) =>
  Effect.gen(function* () {
    const publicPackages = manifests.filter(({ isPrivate }) => !isPrivate);
    const selected = scope.kind === 'all' ? publicPackages : yield* unpublishedOf(publicPackages);
    const others = selected.filter(({ name }) => name !== cliPackage);
    const cli = selected.filter(({ name }) => name === cliPackage);

    return [...others, ...cli];
  });

const packPackage = (root: string, manifest: PackageManifest, output: string) =>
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

    return { name: manifest.name, version: manifest.version, file };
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
    const path = join(folder, releaseFile);
    const remove = Effect.ignore(fileSystem.remove(path, { force: true }));

    yield* fileSystem.writeFileString(path, `{ "commit": "${commit}" }\n`);

    return yield* Effect.ensuring(packing, remove);
  });

// Packs the tarballs of a release into an empty folder and lists them there. The gate tests
// these tarballs and npm publishes them, so no package is packed a second time.
export const packRelease = (
  root: string,
  { commit, output, scope }: PackRequest,
): Effect.Effect<
  readonly PackedPackage[],
  InvalidManifest | PackFailed | PackRefused | PlatformError.PlatformError | RegistryFailure,
  FileSystem.FileSystem | ChildProcessSpawner | PublishedVersions
> =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const manifests = yield* readManifests(root);
    const cli = manifests.find(({ name }) => name === cliPackage);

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

    const manifestsToPack = yield* packagesToPack(manifests, scope);
    const packEach = manifestsToPack.map((manifest) => packPackage(root, manifest, output));
    const packing = Effect.all(packEach);
    const cliFolder = join(root, dirname(cli.path));
    const packed = yield* withReleaseFile(cliFolder, commit, packing);

    yield* writePackedPackages(output, packed);

    return packed;
  });
