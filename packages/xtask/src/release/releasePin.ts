import { join } from 'node:path';

import { Effect, FileSystem, Result } from 'effect';
import type { PlatformError } from 'effect';
import type { ChildProcessSpawner } from 'effect/process/ChildProcessSpawner';

import { overrideVariable } from '../../../cli/src/init/releaseCommit.ts';
import { failedAt, passed } from './releaseOutcome.ts';
import type { Outcome } from './releaseOutcome.ts';
import { runProcess } from './runProcess.ts';
import { describeDifference, renderWorkflow, workflowDifference } from './workflowDifference.ts';

export interface PinRequest {
  readonly stomme: string;
  readonly version: string;
  readonly commit: string;
  readonly folder: string;
}

const skeletonFolder = 'foundation/common/skeleton/files';
const workflows = ['.github/workflows/sync-update.yml', '.github/workflows/ocr.yml'];
const initArguments = ['init', '--name', 'gate'];

// A folder with files could hold a workflow that this release did not write.
const folderProblem = (folder: string) =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const entries = yield* fileSystem.readDirectory(folder);

    return entries.length === 0
      ? undefined
      : `${folder} must be empty; remove its contents before running the check.`;
  }).pipe(Effect.catch((error) => Effect.succeed(`Could not read ${folder}: ${error.message}`)));

const workflowProblem = (root: string, workflow: string, request: PinRequest) =>
  Effect.gen(function* () {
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
export const checkPin = (
  root: string,
  request: PinRequest,
): Effect.Effect<
  Outcome,
  PlatformError.PlatformError,
  FileSystem.FileSystem | ChildProcessSpawner
> =>
  Effect.gen(function* () {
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

    const checks = workflows.map((workflow) => workflowProblem(root, workflow, request));
    const problems = (yield* Effect.all(checks)).filter((problem) => problem !== undefined);

    return problems.length === 0 ? passed : failedAt('pin', problems.join('\n'));
  });
