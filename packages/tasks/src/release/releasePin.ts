import { join } from 'node:path';

import { Effect, FileSystem, Result } from 'effect';
import type { PlatformError, Schema } from 'effect';
import type { ChildProcessSpawner } from 'effect/process/ChildProcessSpawner';

import { overrideVariable } from '../../../cli/src/init/releaseCommit.ts';
import { cliPackage, readPackedPackages } from './packedPackages.ts';
import type { PackedPackage } from './packedPackages.ts';
import { failedAt, passed } from './releaseOutcome.ts';
import type { Gate, Outcome } from './releaseOutcome.ts';
import { runProcess } from './runProcess.ts';
import { describeDifference, renderWorkflow, workflowDifference } from './workflowDifference.ts';

export interface PinRequest {
  readonly stomme: string;
  readonly version: string;
  readonly commit: string;
  readonly folder: string;
}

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

const skeletonFolder = 'foundation/common/skeleton/files';
const workflows = ['.github/workflows/sync-update.yml', '.github/workflows/ocr.yml'];
const initArguments = ['init', '--name', 'gate'];

// A folder with files could hold a workflow that this release did not write.
const folderProblem = Effect.fn('folderProblem')(
  function* (folder: string) {
    const fileSystem = yield* FileSystem.FileSystem;
    const entries = yield* fileSystem.readDirectory(folder);

    return entries.length === 0
      ? undefined
      : `${folder} must be empty; remove its contents before running the check.`;
  },
  (effect, folder) =>
    effect.pipe(
      Effect.catch((error) => Effect.succeed(`Could not read ${folder}: ${error.message}`)),
    ),
);

const workflowProblem = Effect.fn('workflowProblem')(function* (
  root: string,
  workflow: string,
  request: PinRequest,
) {
  const fileSystem = yield* FileSystem.FileSystem;
  const skeleton = yield* fileSystem.readFileString(join(root, skeletonFolder, workflow));
  const expected = renderWorkflow(skeleton, request.version, request.commit);
  const path = join(request.folder, workflow);
  const read = yield* Effect.result(fileSystem.readFileString(path));

  if (Result.isFailure(read)) {
    return `Could not read ${path}: ${read.failure.message}`;
  }

  const difference = workflowDifference(expected, read.success);

  return difference === undefined
    ? undefined
    : `${path} differs.\n${describeDifference(difference)}`;
});

// Runs the release's `stomme init` in an empty folder and requires each workflow it writes to
// equal its skeleton with the release commit and the version. The commit override is removed,
// so only the commit that the release holds can pass.
export const checkPin = Effect.fn('checkPin')(function* (
  root: string,
  request: PinRequest,
): Effect.fn.Return<
  Outcome,
  PlatformError.PlatformError,
  FileSystem.FileSystem | ChildProcessSpawner
> {
  const unusableFolder = yield* folderProblem(request.folder);

  if (unusableFolder !== undefined) {
    return failedAt('folder', unusableFolder);
  }

  const init = yield* runProcess(request.stomme, initArguments, {
    cwd: request.folder,
    env: { [overrideVariable]: undefined },
  });

  if (init.exitCode !== 0) {
    return failedAt('init', init.output);
  }

  const checked = yield* Effect.forEach(workflows, (workflow) =>
    workflowProblem(root, workflow, request),
  );

  const problems = checked.filter((problem) => problem !== undefined);

  return problems.length === 0 ? passed : failedAt('pin', problems.join('\n'));
});

// The tarballs of the release and the CLI among them, whose version is the release's version.
export const readCandidate = Effect.fn('readCandidate')(function* (
  tarballs: string,
): Effect.fn.Return<
  { readonly packages: readonly PackedPackage[]; readonly cli: PackedPackage } | undefined,
  PlatformError.PlatformError | Schema.SchemaError,
  FileSystem.FileSystem
> {
  const packages = yield* readPackedPackages(tarballs);
  const cli = packages.find(({ name }) => name === cliPackage);

  return cli === undefined ? undefined : { packages, cli };
});

export const noCandidate = (tarballs: string): Outcome =>
  failedAt('candidate', `${tarballs} lists no ${cliPackage} tarball.`);

const candidateManifest = '{ "name": "candidate", "private": true }\n';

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
