import { Effect } from 'effect';
import type { FileSystem, PlatformError } from 'effect';
import type { ChildProcessSpawner } from 'effect/process';

import { checkAdrs } from './adr/adr.ts';
import { configFile, installationProblems, readInstallation } from './config/config.ts';
import type { Violation } from './config/text.ts';
import { checkFileNames, readSourceFiles } from './fileName/fileName.ts';
import { checkLayerUse } from './layerUse.ts';
import { checkModuleRowPaths } from './moduleRowPath.ts';
import type { Problem } from './problem.ts';
import { checkRequiredParts } from './requiredParts.ts';
import { checkRoles } from './role.ts';
import { checkPackageManifest, checkSynced } from './sync/check.ts';
import type { Release } from './sync/foundation.ts';
import { readTargetFile } from './targetBranch.ts';
import type { TargetBranch } from './targetBranch.ts';
import { applyViolations, growthProblems } from './violation.ts';
import { checkWeakenedTests } from './weakenedTest/weakenedTest.ts';
import { checkWorkflowPins } from './workflowPin.ts';

const adrFolder = 'docs/adr';

// Reads the target branch only when there are entries, so a project without recorded violations
// needs no fetched target.
const checkGrowth = Effect.fn('checkGrowth')(function* (
  root: string,
  violations: readonly Violation[],
  target: TargetBranch,
) {
  if (violations.length === 0) {
    return [];
  }

  const targetConfig = yield* readTargetFile(root, target, configFile);

  return growthProblems(violations, targetConfig, target.reference);
});

// Runs the check of every rule this package enforces, against the release that `stomme sync`
// writes and the target branch the change merges into. `deletionsApproved` lets the change delete
// test cases. A check that reads `stomme.toml` runs only
// for a valid one, because a broken file names no roles and no layers to check.
export const checkProject = Effect.fn('checkProject')(function* (
  root: string,
  release: Release,
  target: TargetBranch,
  deletionsApproved: boolean,
): Effect.fn.Return<
  Problem[],
  PlatformError.PlatformError,
  FileSystem.FileSystem | ChildProcessSpawner.ChildProcessSpawner
> {
  const installation = yield* readInstallation(root);
  const config = installation.kind === 'valid' ? installation.config : undefined;
  const syncedProblems = config === undefined ? [] : yield* checkSynced(root, config, release);
  const manifest = yield* checkPackageManifest(root, release.packagePins);
  const requiredPartProblems = yield* checkRequiredParts(root, manifest.privateProject);
  const adrProblems = yield* checkAdrs(root, adrFolder);
  const roleProblems = config === undefined ? [] : yield* checkRoles(root, config.roles);
  const workflowPinProblems = yield* checkWorkflowPins(root, release.version);
  const files = yield* readSourceFiles(root);
  const fileNameProblems = yield* checkFileNames(root, files, config?.layers ?? []);

  const layerUseProblems =
    config === undefined ? [] : yield* checkLayerUse(root, files, config.layers);

  const moduleRowProblems =
    config === undefined ? [] : yield* checkModuleRowPaths(root, config.modules);

  const weakenedTestProblems =
    config === undefined ? [] : yield* checkWeakenedTests(root, target, deletionsApproved);

  const problems = [
    ...installationProblems(installation),
    ...syncedProblems,
    ...requiredPartProblems,
    ...manifest.problems,
    ...adrProblems,
    ...roleProblems,
    ...moduleRowProblems,
    ...workflowPinProblems,
    ...fileNameProblems,
    ...layerUseProblems,
    ...weakenedTestProblems,
  ];

  const violations = config?.violations ?? [];
  const growth = yield* checkGrowth(root, violations, target);

  return [...applyViolations(problems, violations), ...growth];
});
