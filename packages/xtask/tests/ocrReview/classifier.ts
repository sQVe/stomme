import { join } from 'node:path';

import { Effect, FileSystem } from 'effect';
import type { PlatformError, Scope } from 'effect';
import type { ChildProcessSpawner } from 'effect/process/ChildProcessSpawner';

import { writeProject } from '../../../cli/tests/writeProject.ts';
import { executableMode, githubOutputs, readOutput, runShell, shellScript } from './runner.ts';

interface ClassifierRun {
  readonly first?: string;
  readonly coverage?: number;
  readonly firstUsable?: boolean;
  readonly ocrExit?: number | null;
  readonly resumeBody?: string;
  readonly resumeCode?: number;
  readonly resumeCoverage?: number;
  readonly resumeUsable?: boolean;
  readonly resumeError?: string;
  readonly coverageError?: string;
}

type ClassifierServices = FileSystem.FileSystem | ChildProcessSpawner | Scope.Scope;

const coverageCommand = `#!/bin/bash
case "$2" in
  *ocr-resume.json) code="$RESUME_COVERAGE"; usable="$RESUME_USABLE" ;;
  *) code="$FIRST_COVERAGE"; usable="$FIRST_USABLE" ;;
esac
if [ "$usable" = false ]; then
  printf '%s\\n' "rejected $2" >&2
  exit 1
fi
printf '%s\\n' "coverage from $2"
if [ -n "$COVERAGE_ERROR" ]; then
  printf '%s\\n' "$COVERAGE_ERROR" >&2
else
  printf '%s\\n' "stomme: $2: not reviewed (demo)" >&2
fi
exit "$code"
`;

const ocrCommand = `#!/bin/bash
printf '%s\\n' "$*" >> ocr-arguments
if [ -n "$RESUME_ERROR" ]; then
  printf '%s\\n' "$RESUME_ERROR" >&2
fi
printf '%s' "$RESUME_BODY"
exit "$RESUME_CODE"
`;

export const sessionResult = '{"session_id":"session-1"}';

const classifierEnvironment = ({
  ocrExit = 0,
  coverage = 0,
  firstUsable = true,
  resumeCoverage = 0,
  resumeUsable = true,
  resumeCode = 0,
  resumeBody = sessionResult,
  resumeError = '',
  coverageError = '',
}: ClassifierRun) => ({
  OCR_EXIT_CODE: ocrExit === null ? '' : String(ocrExit),
  FIRST_COVERAGE: String(coverage),
  FIRST_USABLE: String(firstUsable),
  RESUME_COVERAGE: String(resumeCoverage),
  RESUME_USABLE: String(resumeUsable),
  RESUME_CODE: String(resumeCode),
  RESUME_BODY: resumeBody,
  RESUME_ERROR: resumeError,
  COVERAGE_ERROR: coverageError,
});

export const classify = (
  run: ClassifierRun = {},
): Effect.Effect<
  {
    exitCode: number;
    stdout: string;
    outputs: ReadonlyMap<string, string>;
    coverage: string | undefined;
    unpostedCoverage: string | undefined;
    resumeError: string | undefined;
    attempts: readonly string[];
  },
  PlatformError.PlatformError,
  ClassifierServices
> =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const script = yield* shellScript('Classify and resume the review');
    const files: Record<string, string> = { 'bin/ocr': ocrCommand, 'bin/stomme': coverageCommand };

    if (run.first !== undefined) {
      files['ocr-result.json'] = run.first;
    }

    const root = yield* writeProject(files);

    yield* fileSystem.chmod(join(root, 'bin/stomme'), executableMode);
    yield* fileSystem.chmod(join(root, 'bin/ocr'), executableMode);

    const { exitCode, stdout } = yield* runShell(root, script, {
      GITHUB_OUTPUT: 'output',
      STOMME: join(root, 'bin/stomme'),
      MERGE_BASE: 'merge-base',
      HEAD_SHA: 'head-sha',
      EFFORT: 'medium',
      OCR_RULE: 'docs/stomme/ocr-rules.json',
      ...classifierEnvironment(run),
    });

    const output = yield* readOutput(root, 'output');
    const coverage = yield* readOutput(root, 'ocr-coverage.md');
    const unpostedCoverage = yield* readOutput(root, 'ocr-unposted-coverage.md');
    const resumeError = yield* readOutput(root, 'ocr-resume.err');
    const argumentsLog = yield* readOutput(root, 'ocr-arguments');
    const attempts = argumentsLog?.trimEnd().split('\n') ?? [];

    return {
      exitCode,
      stdout,
      outputs: githubOutputs(output ?? ''),
      coverage,
      unpostedCoverage,
      resumeError,
      attempts,
    };
  });
