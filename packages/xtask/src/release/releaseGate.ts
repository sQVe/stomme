import { join } from 'node:path';

import { Effect, FileSystem } from 'effect';
import type { PlatformError, Schema, Scope } from 'effect';
import type { ChildProcessSpawner } from 'effect/process/ChildProcessSpawner';

import { configFile, readInstallation } from '../../../cli/src/config/config.ts';
import { cliPackage, readPackedPackages } from './packedPackages.ts';
import type { PackedPackage } from './packedPackages.ts';
import { failedAt, passed } from './releaseOutcome.ts';
import type { Outcome } from './releaseOutcome.ts';
import { checkPin } from './releasePin.ts';
import { runProcess } from './runProcess.ts';

export interface ReleaseRequest {
  // The executable that installs packages, which a test replaces.
  readonly pnpm: string;
  // The folder with the tarballs of the release and their list.
  readonly tarballs: string;
  readonly folder: string;
}

interface PinReleaseRequest extends ReleaseRequest {
  readonly commit: string;
}

type Gate = Effect.Effect<
  Outcome,
  PlatformError.PlatformError | Schema.SchemaError,
  FileSystem.FileSystem | ChildProcessSpawner | Scope.Scope
>;

const candidateManifest = '{ "name": "candidate", "private": true }\n';

// The tarballs of the release and the CLI among them, whose version is the release's version.
const readCandidate = (tarballs: string) =>
  Effect.gen(function* () {
    const packages = yield* readPackedPackages(tarballs);
    const cli = packages.find(({ name }) => name === cliPackage);

    return cli === undefined ? undefined : { packages, cli };
  });

const noCandidate = (tarballs: string) =>
  failedAt('candidate', `${tarballs} lists no ${cliPackage} tarball.`);

// Installs the CLI tarball into a temporary folder, outside the workspace and the folder that
// `stomme init` must find empty, and checks the workflows its `stomme init` writes.
export const pinRelease = (root: string, request: PinReleaseRequest): Gate =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const candidate = yield* readCandidate(request.tarballs);

    if (candidate === undefined) {
      return noCandidate(request.tarballs);
    }

    const folder = yield* fileSystem.makeTempDirectoryScoped();
    const tarball = join(request.tarballs, candidate.cli.file);

    yield* fileSystem.writeFileString(join(folder, 'package.json'), candidateManifest);

    const added = yield* runProcess(request.pnpm, ['add', tarball], { cwd: folder });

    if (added.exitCode !== 0) {
      return failedAt('candidate', added.output);
    }

    return yield* checkPin(root, {
      stomme: join(folder, 'node_modules/.bin/stomme'),
      version: candidate.cli.version,
      commit: request.commit,
      folder: request.folder,
    });
  });

// An override for a version applies only where the project asks for that version, so a package
// that the project pins at an earlier version still comes from npm.
const tarballOverrides = (tarballs: string, packages: readonly PackedPackage[]) =>
  Object.fromEntries(
    packages.map(({ name, version, file }) => [
      `${name}@${version}`,
      `file:${join(tarballs, file)}`,
    ]),
  );

const install = (request: ReleaseRequest, packages: readonly PackedPackage[]) =>
  Effect.gen(function* () {
    const options = { cwd: request.folder };
    const overrides = JSON.stringify(tarballOverrides(request.tarballs, packages));
    const setArguments = ['config', 'set', '--location', 'project', '--json', 'overrides'];
    const overridden = yield* runProcess(request.pnpm, [...setArguments, overrides], options);

    if (overridden.exitCode !== 0) {
      return overridden;
    }

    // A changed override changes the lockfile, which pnpm refuses by default in CI.
    return yield* runProcess(request.pnpm, ['install', '--no-frozen-lockfile'], options);
  });

export const gateProject = (request: ReleaseRequest): Gate =>
  Effect.gen(function* () {
    const { folder, pnpm, tarballs } = request;
    const candidate = yield* readCandidate(tarballs);

    if (candidate === undefined) {
      return noCandidate(tarballs);
    }

    const installation = yield* readInstallation(folder);

    if (installation.kind === 'missing') {
      return failedAt('project', `${folder} has no ${configFile}.`);
    }

    if (installation.kind === 'broken') {
      const reasons = installation.reasons.map((reason) => `${configFile} ${reason}`);

      return failedAt('project', reasons.join('\n'));
    }

    const installed = yield* install(request, candidate.packages);

    if (installed.exitCode !== 0) {
      return failedAt('install', installed.output);
    }

    const synced = yield* runProcess(pnpm, ['exec', 'stomme', 'sync'], { cwd: folder });

    if (synced.exitCode !== 0) {
      return failedAt('sync', synced.output);
    }

    const [executable, ...checkArguments] = installation.config.fullCheck;
    const checked = yield* runProcess(executable, checkArguments, { cwd: folder });

    return checked.exitCode === 0 ? passed : failedAt('check', checked.output);
  });
