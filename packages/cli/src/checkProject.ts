import { Effect } from 'effect';
import type { FileSystem, PlatformError } from 'effect';
import type { ChildProcessSpawner } from 'effect/process';

import { checkAdrs } from './adr/adr.ts';
import { configFile, installationProblems, readInstallation } from './config/config.ts';
import type { Config, Violation } from './config/text.ts';
import { checkFileNames, readSourceFiles } from './fileName/fileName.ts';
import { hasLabel } from './git/pullRequest.ts';
import type { PullRequest } from './git/pullRequest.ts';
import { readFileAt, resolveTarget } from './git/targetBranch.ts';
import type { TargetBranch } from './git/targetBranch.ts';
import { checkLawChanges, lawChangeLabel } from './lawChange.ts';
import { checkLayerUse } from './layer/use.ts';
import type { ModuleRow } from './moduleTable/moduleTable.ts';
import { checkModuleTableOrder } from './moduleTable/order.ts';
import { checkModuleRowPaths } from './moduleTable/rowPath.ts';
import { checkProjectLinks } from './projectLinks.ts';
import { checkRequiredParts } from './requiredParts.ts';
import { checkRoles } from './role.ts';
import type { Problem } from './rule/problem.ts';
import { applyViolations, growthProblems } from './rule/violation.ts';
import { checkSizeLimits } from './sizeLimit/sizeLimit.ts';
import { checkPackageManifest, checkSynced } from './sync/check.ts';
import type { Release } from './sync/foundation.ts';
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

// The test comparison usually reports a comparison Git cannot run, and the others then fail with the
// same message. One problem is enough.
export const unreportedProblems = (
  weakened: readonly Problem[],
  problems: readonly Problem[],
): Problem[] =>
  problems.filter(({ message }) => weakened.every((problem) => problem.message !== message));

// The checks against the target branch compare with one resolved commit, so a target that does
// not resolve is one `weakened-test` problem, and a project with no history yet passes them all.
const checkTarget = Effect.fn('checkTarget')(
  function* (
    root: string,
    target: TargetBranch,
    files: readonly string[],
    { violations, largeFiles }: Config,
    pullRequest: PullRequest | undefined,
  ) {
    const { reference } = target;
    const commit = yield* resolveTarget(root, target);
    const deletionsApproved = hasLabel(pullRequest, deletedTestsLabel);
    const weakened = yield* checkWeakenedTests(root, commit, reference, deletionsApproved);
    const lawsApproved = hasLabel(pullRequest, lawChangeLabel);

    // A failed law comparison fails even outside a pull request, so it is not a `law-change` notice.
    const laws = yield* checkLawChanges(root, commit, reference, lawsApproved).pipe(
      Effect.catchTag('LawComparisonFailed', ({ message }) =>
        Effect.succeed<Problem[]>([{ rule: 'weakened-test', path: reference, message }]),
      ),
    );

    const growth = yield* checkGrowth(root, violations, commit, reference);

    const sizes = yield* checkSizeLimits(root, files, largeFiles, commit, reference);

    return {
      weakened,
      laws: unreportedProblems(weakened, laws),
      growth,
      sizes: unreportedProblems(weakened, sizes),
    };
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
      : yield* checkTarget(root, target, files, config, pullRequest);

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
