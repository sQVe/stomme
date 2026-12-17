import { Effect } from 'effect';
import type { FileSystem, PlatformError } from 'effect';
import type { ChildProcessSpawner } from 'effect/process';

import { checkAdrs } from './adr/adr.ts';
import { configFile, installationProblems, readInstallation } from './config/config.ts';
import type { Violation } from './config/text.ts';
import { checkFileNames, readSourceFiles } from './fileName/fileName.ts';
import { checkLayerUse } from './layerUse.ts';
import { checkModuleRowPaths } from './moduleRowPath.ts';
import type { ModuleRow } from './moduleTable.ts';
import { checkModuleTableOrder } from './moduleTableOrder.ts';
import type { Problem } from './problem.ts';
import { checkProjectLinks } from './projectLinks.ts';
import { checkRequiredParts } from './requiredParts.ts';
import { checkRoles } from './role.ts';
import { checkPackageManifest, checkSynced } from './sync/check.ts';
import type { Release } from './sync/foundation.ts';
import { readFileAt, resolveTarget } from './targetBranch.ts';
import type { TargetBranch } from './targetBranch.ts';
import { applyViolations, growthProblems } from './violation.ts';
import { checkWeakenedTests, unresolvedTargetProblems } from './weakenedTest/weakenedTest.ts';
import { checkWorkflowPins } from './workflowPin.ts';

const adrFolder = 'docs/adr';

// Reads the target's `stomme.toml` only when there are entries.
const checkGrowth = Effect.fn('checkGrowth')(function* (
  root: string,
  violations: readonly Violation[],
  commit: string,
  reference: string,
) {
  if (violations.length === 0) {
    return [];
  }

  const targetConfig = yield* readFileAt(root, commit, configFile, reference);

  return growthProblems(violations, targetConfig, reference);
});

// Both checks against the target branch compare with one resolved commit, so a target that does
// not resolve is one `weakened-test` problem, and a project with no history yet passes both.
const checkTarget = Effect.fn('checkTarget')(
  function* (
    root: string,
    target: TargetBranch,
    violations: readonly Violation[],
    deletionsApproved: boolean,
  ) {
    const { reference } = target;
    const commit = yield* resolveTarget(root, target);
    const weakened = yield* checkWeakenedTests(root, commit, reference, deletionsApproved);
    const growth = yield* checkGrowth(root, violations, commit, reference);

    return { weakened, growth };
  },
  (effect, root, target) =>
    Effect.catchTag(effect, 'TargetUnresolved', (unresolved) =>
      Effect.map(unresolvedTargetProblems(root, target.reference, unresolved), (weakened) => ({
        weakened,
        growth: [],
      })),
    ),
);

const checkModules = Effect.fn('checkModules')(function* (
  root: string,
  modules: readonly ModuleRow[],
) {
  const paths = yield* checkModuleRowPaths(root, modules);

  return [...paths, ...checkModuleTableOrder(modules)];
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
  const manifest = yield* checkPackageManifest(root, release.packagePins, release.version);
  const requiredPartProblems = yield* checkRequiredParts(root, manifest.privateProject);
  const adrProblems = yield* checkAdrs(root, adrFolder);
  const roleProblems = config === undefined ? [] : yield* checkRoles(root, config.roles);
  const workflowPinProblems = yield* checkWorkflowPins(root, release.version);
  const files = yield* readSourceFiles(root);
  const fileNameProblems = yield* checkFileNames(root, files, config?.layers ?? []);
  const projectLinkProblems = yield* checkProjectLinks(root, files);

  const layerUseProblems = config === undefined ? [] : yield* checkLayerUse(root, config.layers);

  const moduleRowProblems = config === undefined ? [] : yield* checkModules(root, config.modules);

  const violations = config?.violations ?? [];

  const { weakened, growth } =
    config === undefined
      ? { weakened: [], growth: [] }
      : yield* checkTarget(root, target, violations, deletionsApproved);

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
    ...projectLinkProblems,
    ...layerUseProblems,
    ...weakened,
  ];

  return [...applyViolations(problems, violations), ...growth];
});
