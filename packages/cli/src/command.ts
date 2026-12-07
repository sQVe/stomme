import { Effect, FileSystem } from 'effect';
import type { PlatformError, Schema } from 'effect';

import { checkProject } from './checkProject.ts';
import { decodeUtf8 } from './decodeUtf8.ts';
import {
  coverageExitCode,
  coverageFragment,
  coverageStatusLines,
  escapedText,
  parseCoverage,
} from './ocrCoverage.ts';
import { pathFrom } from './pathKind.ts';
import type { Problem } from './problem.ts';
import { readRelease } from './sync/foundation.ts';
import { writeGuides } from './sync/guides.ts';
import { syncProject } from './sync/sync.ts';
import type { Refusal, SyncRefusal } from './sync/syncRefusal.ts';

export interface CommandResult {
  readonly exitCode: number;
  // The lines for standard error.
  readonly lines: readonly string[];
  // The lines for standard output, for a command whose result another program reads.
  readonly outputLines?: readonly string[];
}

const usage = [
  'Usage: stomme <check|sync|guides <dir>|ocr-coverage <result-file>>',
  '',
  'stomme check                      Check the project in the current directory.',
  'stomme sync                       Write the shared guides, the OCR rule files and the',
  '                                  managed AGENTS.md block.',
  'stomme guides <dir>               Write every guide to a folder, with no project needed.',
  'stomme ocr-coverage <result-file> Classify an Open Code Review result. Exits 0 when every',
  '                                  selected file was reviewed, 2 for a partial review, and 1',
  '                                  for a failed run or an unusable file.',
].join('\n');

export const formatProblem = (problem: Problem): string => {
  const location = problem.line === undefined ? problem.path : `${problem.path}:${problem.line}`;
  const key = problem.key === undefined ? '' : ` (key \`${problem.key}\`)`;

  return `${location}: ${problem.message}${key} [${problem.rule}]`;
};

const fixedRefusalMessages = {
  edited: 'differs from the synced text; undo the edit or remove the file',
  'extra-file': 'is not owned by stomme; remove it',
  'not-a-directory': 'is not a directory',
  'not-a-file': 'is not a regular file',
  'not-a-folder': 'is not a folder',
  'not-text': 'is not valid UTF-8 text',
  'symbolic-link': 'is a symbolic link; use a regular file or folder',
};

const refusalMessage = (refusal: Exclude<Refusal, { readonly problems: unknown }>): string => {
  if (refusal.reason === 'block-link') {
    return `the managed block links to \`${refusal.target}\`, which does not exist`;
  }

  if (refusal.reason === 'block-markers') {
    return `has a ${refusal.problem} ${refusal.marker} marker; keep one start and one end marker`;
  }

  if (refusal.reason === 'broken-link') {
    return `links to \`${refusal.target}\`, which is not in the synced set`;
  }

  if (refusal.reason === 'malformed-record') {
    return `is not a valid sync record: ${refusal.problem}`;
  }

  if (refusal.reason === 'package-manifest' || refusal.reason === 'ocr-rules') {
    return refusal.problem;
  }

  return fixedRefusalMessages[refusal.reason];
};

// A refused installation prints what `check` prints for it.
const formatRefusal = ({ refusal }: SyncRefusal): string[] => {
  if ('problems' in refusal) {
    return refusal.problems.map((problem) => `stomme: ${formatProblem(problem)}`);
  }

  return [`stomme: ${refusal.path}: ${refusalMessage(refusal)} [${refusal.reason}]`];
};

const failed = (lines: readonly string[]): CommandResult => ({ exitCode: 1, lines });

const check = (root: string) =>
  checkProject(root).pipe(
    Effect.map((problems): CommandResult => {
      const lines = problems.map((problem) => `stomme: ${formatProblem(problem)}`);

      return { exitCode: problems.length === 0 ? 0 : 1, lines };
    }),
    Effect.catchTag('PlatformError', (error) =>
      Effect.succeed(failed([`stomme: could not check the project: ${error.message}`])),
    ),
  );

const write = (
  action: string,
  effect: Effect.Effect<
    void,
    SyncRefusal | PlatformError.PlatformError | Schema.SchemaError,
    FileSystem.FileSystem
  >,
) =>
  effect.pipe(
    Effect.as<CommandResult>({ exitCode: 0, lines: [] }),
    Effect.catchTag('SyncRefusal', (refusal) => Effect.succeed(failed(formatRefusal(refusal)))),
    Effect.catch((error) =>
      Effect.succeed(failed([`stomme: could not ${action}: ${error.message}`])),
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

// Returns what to print and the exit code, so only the entry point writes to the terminal.
export const runCommand = (
  commandArguments: readonly string[],
  root: string,
): Effect.Effect<CommandResult, never, FileSystem.FileSystem> => {
  const [command, ...rest] = commandArguments;
  const [operand = ''] = rest;

  if (command === 'check' && rest.length === 0) {
    return check(root);
  }

  if (command === 'sync' && rest.length === 0) {
    return sync(root);
  }

  const hasOneOperand = rest.length === 1 && operand !== '';

  if (command === 'guides' && hasOneOperand) {
    const directory = pathFrom(root, operand);

    return guides(directory);
  }

  if (command === 'ocr-coverage' && hasOneOperand) {
    return ocrCoverage(root, operand);
  }

  return Effect.succeed(failed([usage]));
};
