import { Effect } from 'effect';
import type { FileSystem, PlatformError } from 'effect';
import type { ChildProcessSpawner } from 'effect/process';

import { checkAdrs } from './adr/adr.ts';
import { configFile, installationProblems, readInstallation } from './config/config.ts';
import type { Violation } from './config/text.ts';
import { checkFileNames, readSourceFiles } from './fileName/fileName.ts';
import { checkLawChanges, lawChangeLabel } from './lawChange.ts';
import type { LawComparisonFailed } from './lawChange.ts';
import { checkLayerUse } from './layerUse.ts';
import { checkModuleRowPaths } from './moduleRowPath.ts';
import type { ModuleRow } from './moduleTable.ts';
import { checkModuleTableOrder } from './moduleTableOrder.ts';
import type { Problem } from './problem.ts';
import { checkProjectLinks } from './projectLinks.ts';
import { hasLabel } from './pullRequest.ts';
import type { PullRequest } from './pullRequest.ts';
import { checkRequiredParts } from './requiredParts.ts';
import { checkRoles } from './role.ts';
import { checkSizeLimits } from './sizeLimit/sizeLimit.ts';
import { checkPackageManifest, checkSynced } from './sync/check.ts';
import type { Release } from './sync/foundation.ts';
import { readFileAt, resolveTarget } from './targetBranch.ts';
import type { TargetBranch } from './targetBranch.ts';
import { applyViolations, growthProblems } from './violation.ts';
import { deletedTestsLabel } from './weakenedTest/problems.ts';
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

// A law comparison Git cannot run fails even outside a pull request, so it is a `weakened-test`
// problem rather than a `law-change` notice. The test comparison runs the same diff, so it has
// usually reported the failure already.
export const lawComparisonProblems = (
  weakened: readonly Problem[],
  reference: string,
  { message }: LawComparisonFailed,
): Problem[] =>
  weakened.some((problem) => problem.message === message)
    ? []
    : [{ rule: 'weakened-test', path: reference, message }];

// The checks against the target branch compare with one resolved commit, so a target that does
// not resolve is one `weakened-test` problem, and a project with no history yet passes them all.
const checkTarget = Effect.fn('checkTarget')(
  function* (
    root: string,
    target: TargetBranch,
    files: readonly string[],
    violations: readonly Violation[],
    pullRequest: PullRequest | undefined,
  ) {
    const { reference } = target;
    const commit = yield* resolveTarget(root, target);
    const deletionsApproved = hasLabel(pullRequest, deletedTestsLabel);
    const weakened = yield* checkWeakenedTests(root, commit, reference, deletionsApproved);
    const lawsApproved = hasLabel(pullRequest, lawChangeLabel);

    const laws = yield* checkLawChanges(root, commit, reference, lawsApproved).pipe(
      Effect.catchTag('LawComparisonFailed', (failed) =>
        Effect.succeed(lawComparisonProblems(weakened, reference, failed)),
      ),
    );

    const growth = yield* checkGrowth(root, violations, commit, reference);

    const sizes = yield* checkSizeLimits(root, files, commit, reference);

    // A comparison Git cannot run is one problem, which the test comparison has usually reported.
    const newSizes = sizes.filter(({ message }) =>
      weakened.every((problem) => problem.message !== message),
    );

    return { weakened, laws, growth, sizes: newSizes };
  },
  (effect, root, target) =>
    Effect.catchTag(effect, 'TargetUnresolved', (unresolved) =>
      Effect.map(unresolvedTargetProblems(root, target.reference, unresolved), (weakened) => ({
        weakened,
        laws: [],
        growth: [],
        sizes: [],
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
// writes and the target branch the change merges into. The labels of `pullRequest` approve deleted
// test cases and law changes. A check that reads `stomme.toml` runs only for a valid one, because
// a broken file names no roles and no layers to check.
export const checkProject = Effect.fn('checkProject')(function* (
  root: string,
  release: Release,
  target: TargetBranch,
  pullRequest: PullRequest | undefined,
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

  const { weakened, laws, growth, sizes } =
    config === undefined
      ? { weakened: [], laws: [], growth: [], sizes: [] }
      : yield* checkTarget(root, target, files, violations, pullRequest);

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
    ...laws,
    ...sizes,
  ];

  return [...applyViolations(problems, violations), ...growth];
});
