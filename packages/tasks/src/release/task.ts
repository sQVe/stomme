import { resolve } from 'node:path';

import { Effect } from 'effect';
import type { FileSystem } from 'effect';
import type { ChildProcessSpawner } from 'effect/process/ChildProcessSpawner';

import type { CommandResult } from '../../../cli/src/command.ts';
import { isCommit } from '../../../cli/src/git/commit.ts';
import { isLossyPath, parseFlagged } from './arguments.ts';
import { gateProject } from './gate.ts';
import { exitCodeOf, reportLines } from './outcome.ts';
import type { Gate } from './outcome.ts';
import { packRelease } from './pack.ts';
import type { PackRefusal, PackRequest } from './pack.ts';
import { updatePackagePins } from './packageVersions.ts';
import { pinRelease } from './pin.ts';

type TaskResult = Effect.Effect<CommandResult, never, FileSystem.FileSystem | ChildProcessSpawner>;

const releaseTasks = ['package-pins', 'release-pack', 'release-pin', 'release-gate'] as const;

export type ReleaseTask = (typeof releaseTasks)[number];

export const isReleaseTask = (task: string): task is ReleaseTask =>
  releaseTasks.some((name) => name === task);

const failed = (lines: readonly string[]): CommandResult => ({ exitCode: 1, lines });
const refused = (reason: string): TaskResult => Effect.succeed(failed([`task: ${reason}`]));

const commitFlag = '--commit';
const tarballsFlag = '--tarballs';
const tagFlag = '--tag';
const allFlag = '--all';

const commitProblem = (commit: string) =>
  isCommit(commit)
    ? undefined
    : `\`${commitFlag}\` takes a commit ID of 40 lowercase hex characters, not \`${commit}\``;

const tarballsProblem = (path: string) =>
  isLossyPath(path) ? `the \`${tarballsFlag}\` folder is not valid UTF-8` : undefined;

const folderProblem = (path: string) =>
  isLossyPath(path) ? 'the folder argument is not valid UTF-8' : undefined;

const refusalLine = (refusal: PackRefusal) => {
  if (refusal.reason === 'no-cli-package') {
    return 'the repository has no `@sqve/stomme` package';
  }

  if (refusal.reason === 'output-not-empty') {
    return `${refusal.path} must be empty; remove its contents before packing`;
  }

  if (refusal.reason === 'prerelease-version') {
    return `cannot pack ${refusal.name}@${refusal.version}; use a stable version`;
  }

  if (refusal.reason === 'release-pin-mismatch') {
    const { name, pin, version } = refusal;
    const recordedPin = pin ?? '(missing)';

    return `cannot pack ${name}@${version}; its pin in packages.toml is ${recordedPin}`;
  }

  const { tag, version } = refusal;

  return `tag \`${tag}\` does not name the CLI version ${version}, whose tag is \`v${version}\``;
};

const pack = (root: string, request: PackRequest): TaskResult =>
  packRelease(root, request).pipe(
    Effect.map((packages): CommandResult => {
      const outputLines = packages.map(({ name, version, file }) => `${name} ${version}: ${file}`);

      return { exitCode: 0, lines: [], outputLines };
    }),
    Effect.catchTags({
      PackRefused: ({ refusal }) => Effect.succeed(failed([`task: ${refusalLine(refusal)}`])),
      PackFailed: ({ path, output }) =>
        Effect.succeed(failed([`task: could not pack ${path}:`, output.trimEnd()])),
      RegistryFailure: ({ packageName, version, output }) =>
        Effect.succeed(
          failed([`task: could not ask npm for ${packageName}@${version}:`, output.trimEnd()]),
        ),
      InvalidManifest: ({ path, message }) =>
        Effect.succeed(failed([`task: ${path} is not a usable manifest: ${message}`])),
      InvalidPackagePins: ({ message }) => Effect.succeed(failed([`task: ${message}`])),
      SchemaError: ({ message }) =>
        Effect.succeed(failed([`task: packages.toml is not a usable pin table: ${message}`])),
      PlatformError: ({ message }) =>
        Effect.succeed(failed([`task: could not pack the release: ${message}`])),
    }),
  );

const runPackTask = (root: string, rest: readonly string[]): TaskResult | undefined => {
  const all = rest[0] === allFlag;

  const flagged = all
    ? parseFlagged(rest.slice(1), [commitFlag])
    : parseFlagged(rest, [tagFlag, commitFlag]);

  if (flagged === undefined) {
    return undefined;
  }

  const commit = flagged.values.at(-1) ?? '';
  const problem = commitProblem(commit) ?? folderProblem(flagged.operand);

  if (problem !== undefined) {
    return refused(problem);
  }

  const scope: PackRequest['scope'] = all
    ? { kind: 'all' }
    : { kind: 'release', tag: flagged.values[0] ?? '' };

  const output = resolve(root, flagged.operand);

  return pack(root, { npm: 'npm', commit, output, scope });
};

// The report goes to standard output, which the release workflow appends to the job summary.
const check = (project: string, gate: Gate): TaskResult =>
  gate.pipe(
    Effect.map((outcome): CommandResult => ({
      exitCode: exitCodeOf(outcome),
      lines: [],
      outputLines: reportLines(project, outcome),
    })),
    Effect.scoped,
    Effect.catch(({ message }) =>
      Effect.succeed(failed([`task: could not check the release: ${message}`])),
    ),
  );

const runPinTask = (root: string, rest: readonly string[]): TaskResult | undefined => {
  const flagged = parseFlagged(rest, [tarballsFlag, commitFlag]);

  if (flagged === undefined) {
    return undefined;
  }

  const [tarballs = '', commit = ''] = flagged.values;

  const problem =
    commitProblem(commit) ?? tarballsProblem(tarballs) ?? folderProblem(flagged.operand);

  if (problem !== undefined) {
    return refused(problem);
  }

  const folder = resolve(root, flagged.operand);
  const request = { pnpm: 'pnpm', tarballs: resolve(root, tarballs), commit, folder };

  return check(folder, pinRelease(root, request));
};

const runGateTask = (root: string, rest: readonly string[]): TaskResult | undefined => {
  const flagged = parseFlagged(rest, [tarballsFlag]);

  if (flagged === undefined) {
    return undefined;
  }

  const [tarballs = ''] = flagged.values;
  const problem = tarballsProblem(tarballs) ?? folderProblem(flagged.operand);

  if (problem !== undefined) {
    return refused(problem);
  }

  const folder = resolve(root, flagged.operand);
  const request = { pnpm: 'pnpm', tarballs: resolve(root, tarballs), folder };

  return check(folder, gateProject(request));
};

const runPackagePinsTask = (root: string, rest: readonly string[]): TaskResult | undefined => {
  if (rest.length > 0) {
    return undefined;
  }

  return updatePackagePins(root).pipe(
    Effect.as<CommandResult>({ exitCode: 0, lines: [] }),
    Effect.catchTags({
      InvalidManifest: ({ path, message }) =>
        Effect.succeed(failed([`task: ${path} is not a usable manifest: ${message}`])),
      InvalidPackagePins: ({ message }) => Effect.succeed(failed([`task: ${message}`])),
      SchemaError: ({ message }) =>
        Effect.succeed(failed([`task: packages.toml is not a usable pin table: ${message}`])),
      PlatformError: ({ message }) =>
        Effect.succeed(failed([`task: could not update packages.toml: ${message}`])),
    }),
  );
};

const runRelease = {
  'package-pins': runPackagePinsTask,
  'release-pack': runPackTask,
  'release-pin': runPinTask,
  'release-gate': runGateTask,
};

// Returns undefined for arguments that do not fit the task, so the caller prints the usage.
export const runReleaseTask = (
  task: ReleaseTask,
  rest: readonly string[],
  root: string,
): TaskResult | undefined => runRelease[task](root, rest);
