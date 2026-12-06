import { resolve } from 'node:path';

import { Effect } from 'effect';
import type { FileSystem, PlatformError, Schema, Scope } from 'effect';
import type { ChildProcessSpawner } from 'effect/process/ChildProcessSpawner';

import type { CommandResult } from '../../../cli/src/command.ts';
import { isCommit } from '../../../cli/src/commit.ts';
import { isLossyPath, parseFlagged } from './releaseArguments.ts';
import { gateProject, pinRelease } from './releaseGate.ts';
import { exitCodeOf, reportLines } from './releaseOutcome.ts';
import type { Outcome } from './releaseOutcome.ts';
import { packRelease } from './releasePack.ts';
import type { PackRefusal, PublishedVersions } from './releasePack.ts';

export type ReleaseTask = 'release-pack' | 'release-pin' | 'release-gate';

type TaskResult = Effect.Effect<
  CommandResult,
  never,
  FileSystem.FileSystem | ChildProcessSpawner | PublishedVersions
>;

type Gate = Effect.Effect<
  Outcome,
  PlatformError.PlatformError | Schema.SchemaError,
  FileSystem.FileSystem | ChildProcessSpawner | Scope.Scope
>;

interface ReleaseArguments {
  // The value of the task's first flag: the tag, or the folder with the tarballs.
  readonly first: string;
  readonly commit: string;
  readonly folder: string;
  // Whether `release-pack` packs every public package, also a version that npm has.
  readonly packsAll: boolean;
}

type ParsedArguments =
  | { readonly kind: 'parsed'; readonly arguments: ReleaseArguments }
  | { readonly kind: 'usage' }
  | { readonly kind: 'refused'; readonly line: string };

const tarballsFlag = '--tarballs';

const firstFlags: Readonly<Record<ReleaseTask, string>> = {
  'release-pack': '--tag',
  'release-pin': tarballsFlag,
  'release-gate': tarballsFlag,
};

export const isReleaseTask = (task: string): task is ReleaseTask => Object.hasOwn(firstFlags, task);

const failed = (lines: readonly string[]): CommandResult => ({ exitCode: 1, lines });
const refused = (line: string): ParsedArguments => ({ kind: 'refused', line: `xtask: ${line}` });

const allFlag = '--all';

const parseArguments = (
  task: Exclude<ReleaseTask, 'release-gate'>,
  rest: readonly string[],
): ParsedArguments => {
  const firstFlag = firstFlags[task];
  const packsAll = task === 'release-pack' && rest[0] === allFlag;
  const flaggedArguments = packsAll ? rest.slice(1) : rest;
  const flagged = parseFlagged(flaggedArguments, [firstFlag, '--commit']);

  if (flagged === undefined) {
    return { kind: 'usage' };
  }

  const [first = '', commit = ''] = flagged.values;

  if (!isCommit(commit)) {
    return refused(
      `\`--commit\` takes a commit ID of 40 lowercase hex characters, not \`${commit}\``,
    );
  }

  if (firstFlag === tarballsFlag && isLossyPath(first)) {
    return refused(`the \`${tarballsFlag}\` folder is not valid UTF-8`);
  }

  if (isLossyPath(flagged.operand)) {
    return refused('the folder argument is not valid UTF-8');
  }

  return { kind: 'parsed', arguments: { first, commit, folder: flagged.operand, packsAll } };
};

const refusalLine = (refusal: PackRefusal) => {
  if (refusal.reason === 'no-cli-package') {
    return 'the repository has no `@sqve/stomme` package';
  }

  if (refusal.reason === 'output-not-empty') {
    return `${refusal.path} must be empty; remove its contents before packing`;
  }

  const { tag, version } = refusal;

  return `tag \`${tag}\` does not name the CLI version ${version}, whose tag is \`v${version}\``;
};

const pack = (
  root: string,
  { first: tag, commit, folder, packsAll }: ReleaseArguments,
): TaskResult => {
  const scope = packsAll ? 'all' : 'unpublished';

  return packRelease(root, { tag, commit, output: resolve(root, folder), scope }).pipe(
    Effect.map((packages): CommandResult => {
      const outputLines = packages.map(({ name, version, file }) => `${name} ${version}: ${file}`);

      return { exitCode: 0, lines: [], outputLines };
    }),
    Effect.catchTags({
      PackRefused: ({ refusal }) => Effect.succeed(failed([`xtask: ${refusalLine(refusal)}`])),
      PackFailed: ({ path, output }) =>
        Effect.succeed(failed([`xtask: could not pack ${path}:`, output.trimEnd()])),
      RegistryFailure: ({ name, version, output }) =>
        Effect.succeed(
          failed([`xtask: could not ask npm for ${name}@${version}:`, output.trimEnd()]),
        ),
      InvalidManifest: ({ path, message }) =>
        Effect.succeed(failed([`xtask: ${path} is not a usable manifest: ${message}`])),
      PlatformError: ({ message }) =>
        Effect.succeed(failed([`xtask: could not pack the release: ${message}`])),
    }),
  );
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
      Effect.succeed(failed([`xtask: could not check the release: ${message}`])),
    ),
  );

const gate = (root: string, rest: readonly string[]): TaskResult | undefined => {
  const flagged = parseFlagged(rest, [tarballsFlag]);

  if (flagged === undefined) {
    return undefined;
  }

  const [tarballs = ''] = flagged.values;

  if (isLossyPath(tarballs)) {
    return Effect.succeed(failed([`xtask: the \`${tarballsFlag}\` folder is not valid UTF-8`]));
  }

  if (isLossyPath(flagged.operand)) {
    return Effect.succeed(failed(['xtask: the folder argument is not valid UTF-8']));
  }

  const folder = resolve(root, flagged.operand);
  const request = { pnpm: 'pnpm', tarballs: resolve(root, tarballs), folder };

  return check(folder, gateProject(request));
};

// Returns undefined for arguments that do not fit the task, so the caller prints the usage.
export const runReleaseTask = (
  task: ReleaseTask,
  rest: readonly string[],
  root: string,
): TaskResult | undefined => {
  if (task === 'release-gate') {
    return gate(root, rest);
  }

  const parsed = parseArguments(task, rest);

  if (parsed.kind === 'usage') {
    return undefined;
  }

  if (parsed.kind === 'refused') {
    return Effect.succeed(failed([parsed.line]));
  }

  if (task === 'release-pack') {
    return pack(root, parsed.arguments);
  }

  const { first, commit, folder } = parsed.arguments;
  const project = resolve(root, folder);
  const request = { pnpm: 'pnpm', tarballs: resolve(root, first), commit, folder: project };

  return check(project, pinRelease(root, request));
};
