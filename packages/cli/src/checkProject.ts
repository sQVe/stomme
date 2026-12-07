import { Effect } from 'effect';
import type { FileSystem, PlatformError } from 'effect';

import { checkAdrs } from './adr/adr.ts';
import { installationProblems, readInstallation } from './config/config.ts';
import { checkFileNames } from './fileName/fileName.ts';
import { checkModuleRowPaths } from './moduleRowPath.ts';
import type { Problem } from './problem.ts';
import { checkRequiredParts } from './requiredParts.ts';
import { checkRoles } from './role.ts';
import { checkPackagePins, checkSynced } from './sync/check.ts';
import type { Release } from './sync/foundation.ts';
import { checkWorkflowPins } from './workflowPin.ts';

const adrFolder = 'docs/adr';

// Runs the check of every rule this package enforces, against the release that `stomme sync`
// writes. A check that reads `stomme.toml` runs only for a valid one, because a broken file names
// no roles and no layers to check.
export const checkProject = Effect.fn('checkProject')(function* (
  root: string,
  release: Release,
): Effect.fn.Return<Problem[], PlatformError.PlatformError, FileSystem.FileSystem> {
  const installation = yield* readInstallation(root);
  const config = installation.kind === 'valid' ? installation.config : undefined;
  const syncedProblems = config === undefined ? [] : yield* checkSynced(root, config, release);
  const requiredPartProblems = yield* checkRequiredParts(root);
  const packagePinProblems = yield* checkPackagePins(root, release.packagePins);
  const adrProblems = yield* checkAdrs(root, adrFolder);
  const roleProblems = config === undefined ? [] : yield* checkRoles(root, config.roles);
  const workflowPinProblems = yield* checkWorkflowPins(root, release.version);
  const fileNameProblems = yield* checkFileNames(root, config?.layers ?? []);

  const moduleRowProblems =
    config === undefined ? [] : yield* checkModuleRowPaths(root, config.modules);

  const problems = [
    ...installationProblems(installation),
    ...syncedProblems,
    ...requiredPartProblems,
    ...packagePinProblems,
    ...adrProblems,
    ...roleProblems,
    ...moduleRowProblems,
    ...workflowPinProblems,
    ...fileNameProblems,
  ];

  const violations = config?.violations ?? [];

  return problems.filter(
    (problem) =>
      !violations.some(
        ({ path, rule, key }) =>
          path === problem.path && rule === problem.rule && key === problem.key,
      ),
  );
});
