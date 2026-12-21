import { posix } from 'node:path';

import { Config, Effect, FileSystem, Option } from 'effect';
import type { PlatformError, Schema } from 'effect';
import type { ChildProcessSpawner } from 'effect/process';

import { checkProject } from './checkProject.ts';
import { decodeUtf8 } from './decodeUtf8.ts';
import { findNounFamilies } from './fileName/fileName.ts';
import type { NounFamily } from './fileName/fileName.ts';
import type { DirectoryEntries } from './init/directoryEntries.ts';
import { initProject } from './init/init.ts';
import { initRefusalMessage, initRefusalPath } from './init/refusal.ts';
import type { InitRefusal, InitRefusalDetail } from './init/refusal.ts';
import { parseInitArguments } from './init/request.ts';
import { splitLawNotices } from './lawChange.ts';
import { layers } from './layer.ts';
import {
  coverageExitCode,
  coverageFragment,
  coverageStatusLines,
  escapedText,
  parseCoverage,
} from './ocrCoverage.ts';
import { pathFrom } from './pathKind.ts';
import type { Problem } from './problem.ts';
import { isPullRequestRun, readPullRequest, unlabeledPullRequest } from './pullRequest.ts';
import { readRelease } from './sync/foundation.ts';
import type { InvalidPackagePins } from './sync/foundation.ts';
import { writeGuides } from './sync/guides.ts';
import { refusalMessage } from './sync/refusal.ts';
import type { InstallationRefusal, SyncRefusal } from './sync/refusal.ts';
import { syncProject } from './sync/sync.ts';
import { targetBranch } from './targetBranch.ts';

export interface CommandResult {
  readonly exitCode: number;
  // The lines for standard error.
  readonly lines: readonly string[];
  // The lines for standard output, for a command whose result another program reads.
  readonly outputLines?: readonly string[];
}

type Command = (
  root: string,
  commandArguments: readonly string[],
) => Effect.Effect<
  CommandResult,
  never,
  FileSystem.FileSystem | DirectoryEntries | ChildProcessSpawner.ChildProcessSpawner
>;

const layerList = `${layers.slice(0, -1).join(', ')}, and ${layers.at(-1)}`;

const usage = [
  'Usage: stomme <check [--base <ref>]|signals [--json]|sync|guides <dir>|init --name <name> [--layers <layers>]|ocr-coverage <result-file>>',
  '',
  'stomme check [--base <ref>]       Check the project in the current directory. Recorded',
  '                                  violations and tests compare with the merge base of HEAD',
  '                                  and <ref>, or by default origin/$GITHUB_BASE_REF or',
  '                                  origin/main.',
  'stomme signals [--json]           List structure signals for review, such as four files in',
  '                                  one folder that share a noun. Exits 0 when it can read the',
  '                                  project, even with signals.',
  'stomme sync                       Write the shared guides, the OCR rule files and the',
  '                                  managed AGENTS.md block.',
  'stomme guides <dir>               Write every guide to a folder, with no project needed.',
  'stomme init --name <name> [--layers <layers>]',
  '                                  Create a project in the current directory, which must be',
  `                                  empty. Pass a comma-separated list from ${layerList}`,
  '                                  (`effect-ui` requires `effect`).',
  'stomme ocr-coverage <result-file> Classify an Open Code Review result. Exits 0 when every',
  '                                  selected file was reviewed, 2 for a partial review, and 1',
  '                                  for a failed run or an unusable file.',
].join('\n');

export const formatProblem = (problem: Problem): string => {
  const location = problem.line === undefined ? problem.path : `${problem.path}:${problem.line}`;
  const key = problem.key === undefined ? '' : ` (key \`${problem.key}\`)`;

  return escapedText(`${location}: ${problem.message}${key} [${problem.rule}]`);
};

const formatProblems = (problems: readonly Problem[]): string[] =>
  problems.map((problem) => `stomme: ${formatProblem(problem)}`);

const formatNotices = (notices: readonly Problem[]): string[] =>
  notices.map((notice) => `stomme: notice: ${formatProblem(notice)}`);

const formatRefusal = ({ refusal }: SyncRefusal): string =>
  `stomme: ${escapedText(`${refusal.path}: ${refusalMessage(refusal)} [${refusal.reason}]`)}`;

const formatInitRefusal = (refusal: InitRefusalDetail): string => {
  const path = initRefusalPath(refusal);
  const location = path === undefined ? '' : `${path}: `;

  return `stomme: ${escapedText(`${location}${initRefusalMessage(refusal)} [${refusal.reason}]`)}`;
};

const failed = (lines: readonly string[]): CommandResult => ({ exitCode: 1, lines });

const showUsage = Effect.succeed(failed([usage]));

const githubBaseRef = Config.option(Config.String('GITHUB_BASE_REF'));

const githubEventPath = Config.option(Config.String('GITHUB_EVENT_PATH'));

const githubEventName = Config.option(Config.String('GITHUB_EVENT_NAME'));

const unreadableEventLine =
  'stomme: notice: cannot read the pull request event in `GITHUB_EVENT_PATH`, so no label approves a change';

// A pull request run whose event file cannot be read still fails on a change that needs a label,
// so a missing or malformed event never passes as a local run.
const check = (root: string, base: string | undefined) =>
  Effect.all([readRelease, githubBaseRef, githubEventPath, githubEventName]).pipe(
    Effect.flatMap(([release, githubBase, eventPath, eventName]) =>
      Effect.flatMap(readPullRequest(Option.getOrUndefined(eventPath)), (read) => {
        const baseRef = Option.getOrUndefined(githubBase);
        const unreadable = read === undefined && isPullRequestRun(Option.getOrUndefined(eventName));

        const pullRequest = unreadable ? unlabeledPullRequest : read;
        const target = targetBranch(base, baseRef);

        return Effect.map(checkProject(root, release, target, pullRequest), (problems) => ({
          ...splitLawNotices(problems, pullRequest),
          unreadable,
        }));
      }),
    ),
    Effect.map(({ failing, notices, unreadable }): CommandResult => {
      const lines = [
        ...formatProblems(failing),
        ...formatNotices(notices),
        ...(unreadable ? [unreadableEventLine] : []),
      ];

      return { exitCode: failing.length === 0 ? 0 : 1, lines };
    }),
    Effect.catch((error) =>
      Effect.succeed(
        failed([`stomme: could not check the project: ${escapedText(error.message)}`]),
      ),
    ),
  );

const familyLine = ({ folder, noun, files }: NounFamily): string => {
  const names = files.map((path) => posix.relative(folder, path)).join(', ');

  return escapedText(
    `${folder}: ${files.length} files share the noun \`${noun}\`: ${names} [noun-family]`,
  );
};

const familyJson = (families: readonly NounFamily[]): string =>
  JSON.stringify({
    signals: families.map((family) => ({ signal: 'noun-family', ...family })),
  });

// Signals are advice for review, so finding one never fails the command.
const listSignals = (root: string, json: boolean) =>
  findNounFamilies(root).pipe(
    Effect.map((families): CommandResult => {
      const outputLines = json ? [familyJson(families)] : families.map(familyLine);

      return { exitCode: 0, lines: [], outputLines };
    }),
    Effect.catch((error) =>
      Effect.succeed(failed([`stomme: could not read the project: ${escapedText(error.message)}`])),
    ),
  );

const signals = (root: string, commandArguments: readonly string[]) => {
  const [flag] = commandArguments;

  if (commandArguments.length === 0) {
    return listSignals(root, false);
  }

  if (commandArguments.length === 1 && flag === '--json') {
    return listSignals(root, true);
  }

  return showUsage;
};

const write = <Services>(
  action: string,
  effect: Effect.Effect<
    void,
    | InitRefusal
    | InstallationRefusal
    | InvalidPackagePins
    | SyncRefusal
    | Config.ConfigError
    | PlatformError.PlatformError
    | Schema.SchemaError,
    Services
  >,
) =>
  effect.pipe(
    Effect.as<CommandResult>({ exitCode: 0, lines: [] }),
    Effect.catchTags({
      InitRefusal: ({ refusal }) => Effect.succeed(failed([formatInitRefusal(refusal)])),
      InstallationRefusal: ({ problems }) => Effect.succeed(failed(formatProblems(problems))),
      SyncRefusal: (refusal) => Effect.succeed(failed([formatRefusal(refusal)])),
    }),
    Effect.catch((error) =>
      Effect.succeed(failed([`stomme: could not ${action}: ${escapedText(error.message)}`])),
    ),
  );

const sync = (root: string) =>
  write(
    'sync the project',
    readRelease.pipe(Effect.flatMap((release) => syncProject(root, release))),
  );

const guides = (directory: string) =>
  write(
    'write the guides',
    readRelease.pipe(Effect.flatMap((release) => writeGuides(directory, release))),
  );

const init = (root: string, commandArguments: readonly string[]) => {
  const parsed = parseInitArguments(commandArguments);

  if (parsed.kind === 'refused') {
    return Effect.succeed(failed([formatInitRefusal(parsed.refusal)]));
  }

  return write(
    'create the project',
    readRelease.pipe(Effect.flatMap((release) => initProject(root, parsed.request, release))),
  );
};

// Prints the Markdown section on standard output and one line for each unreviewed file on
// standard error, both of which the review workflow reads.
const ocrCoverage = Effect.fn('ocrCoverage')(
  function* (root: string, file: string) {
    const fileSystem = yield* FileSystem.FileSystem;
    const path = pathFrom(root, file);
    const bytes = yield* fileSystem.readFile(path);
    const text = decodeUtf8(bytes);
    const label = escapedText(file);

    if (text === undefined) {
      return failed([`stomme: ${label} is not a usable OCR result: the file is not valid UTF-8`]);
    }

    const parsed = parseCoverage(text);

    if (parsed.kind === 'unusable') {
      return failed([`stomme: ${label} ${parsed.message}`]);
    }

    const { coverage } = parsed;

    return {
      exitCode: coverageExitCode(coverage),
      lines: coverageStatusLines(coverage).map((line) => `stomme: ${line}`),
      outputLines: coverageFragment(coverage),
    };
  },
  (effect, _root, file) =>
    effect.pipe(
      Effect.catchTag('PlatformError', (error) => {
        const cause = escapedText(error.message);

        return Effect.succeed(failed([`stomme: could not read ${escapedText(file)}: ${cause}`]));
      }),
    ),
);

const withoutArguments =
  (run: (root: string) => ReturnType<Command>): Command =>
  (root, commandArguments) =>
    commandArguments.length === 0 ? run(root) : showUsage;

const withOneOperand =
  (run: (root: string, operand: string) => ReturnType<Command>): Command =>
  (root, commandArguments) => {
    const [operand = ''] = commandArguments;
    const hasOneOperand = commandArguments.length === 1 && operand !== '';

    return hasOneOperand ? run(root, operand) : showUsage;
  };

const checkCommand: Command = (root, commandArguments) => {
  if (commandArguments.length === 0) {
    return check(root, undefined);
  }

  const [flag, base = ''] = commandArguments;
  const isRef = base !== '' && !base.startsWith('-');
  const hasBase = commandArguments.length === 2 && flag === '--base' && isRef;

  return hasBase ? check(root, base) : showUsage;
};

const commands = new Map<string | undefined, Command>([
  ['check', checkCommand],
  ['signals', signals],
  ['sync', withoutArguments(sync)],
  ['guides', withOneOperand((root, operand) => guides(pathFrom(root, operand)))],
  ['init', init],
  ['ocr-coverage', withOneOperand(ocrCoverage)],
]);

// Returns what to print and the exit code, so only the entry point writes to the terminal.
export const runCommand = (
  commandArguments: readonly string[],
  root: string,
): Effect.Effect<
  CommandResult,
  never,
  FileSystem.FileSystem | DirectoryEntries | ChildProcessSpawner.ChildProcessSpawner
> => {
  const [name, ...rest] = commandArguments;
  const command = commands.get(name);

  return command === undefined ? showUsage : command(root, rest);
};
