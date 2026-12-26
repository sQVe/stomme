import { join } from 'node:path';

import { NodeServices } from '@effect/platform-node';
import { expect, it } from '@effect/vitest';
import { Effect } from 'effect';

import { spawnedTestTimeout } from '../../../cli/tests/spawnedTestTimeout.ts';
import { writeProject } from '../../../cli/tests/writeProject.ts';
import { writeExecutable } from '../writeExecutable.ts';
import { githubOutputs, readOutput, runShell, shellScript } from './runner.ts';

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

const coverageCommand = `#!/usr/bin/env bash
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

const ocrCommand = `#!/usr/bin/env bash
printf '%s\\n' "$*" >> ocr-arguments
if [ -n "$RESUME_ERROR" ]; then
  printf '%s\\n' "$RESUME_ERROR" >&2
fi
printf '%s' "$RESUME_BODY"
exit "$RESUME_CODE"
`;

const sessionResult = '{"session_id":"session-1"}';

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

const classify = Effect.fn('classify')(function* (run: ClassifierRun = {}) {
  const script = yield* shellScript('Classify and resume the review');
  const files: Record<string, string> = {};

  if (run.first !== undefined) {
    files['ocr-result.json'] = run.first;
  }

  const root = yield* writeProject(files);

  yield* writeExecutable(join(root, 'bin/stomme'), coverageCommand);
  yield* writeExecutable(join(root, 'bin/ocr'), ocrCommand);

  const { exitCode, stdout } = yield* runShell(root, script, {
    GITHUB_OUTPUT: 'output',
    STOMME: join(root, 'bin/stomme'),
    ACTIVE_PROVIDER: '0',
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
    root,
    exitCode,
    stdout,
    outputs: githubOutputs(output ?? ''),
    coverage,
    unpostedCoverage,
    resumeError,
    attempts,
  };
});

const classifyRun = (...options: Parameters<typeof classify>) => classify(...options);

const classifiedResult = (classifications: readonly string[], state = 'partial') => {
  const selected = classifications.map((_classification, index) => ({
    item_id: String(index),
    path: `src/file${index}.ts`,
  }));

  const failed = selected.flatMap((file, index) => {
    const classification = classifications[index];

    return classification === 'completed' || classification === 'waived'
      ? []
      : [{ ...file, classification }];
  });

  return JSON.stringify({
    status: state,
    session_id: 'session-1',
    manifest: {
      schema_version: 'ocr.run-manifest/v1',
      terminal_state: state,
      coverage: {
        selected,
        failed,
        completed: selected.filter((_file, index) => classifications[index] === 'completed'),
        waived: selected.filter((_file, index) => classifications[index] === 'waived'),
        reused: [],
        excluded: [],
      },
    },
  });
};

const providerResult = classifiedResult(['completed', 'provider']);
const budgetResult = classifiedResult(['budget']);
const deadlineReason = 'the global deadline elapsed';

const parsedFailure = (reason: string) =>
  JSON.stringify({
    session_id: 'session-2',
    manifest: { run_failure: { classification: 'timeout', reason } },
  });

it.effect(
  'posts complete coverage from the first result without resuming',
  () =>
    Effect.gen(function* () {
      const result = yield* classifyRun({ first: sessionResult });

      expect(result.exitCode).toBe(0);
      expect(result.outputs.get('final')).toBe('0');
      expect(result.outputs.get('coverage_verdict')).toBe('complete');
      expect(result.coverage).toContain('ocr-result.json');
      expect(result.attempts).toEqual([]);
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect(
  'fails a missing result without coverage or a retry',
  () =>
    Effect.gen(function* () {
      const result = yield* classifyRun();

      expect(result.exitCode).toBe(0);
      expect(result.outputs.get('final')).toBe('1');
      expect(result.outputs.get('coverage_verdict')).toBe('failed');
      expect(result.coverage).toBeUndefined();
      expect(result.attempts).toEqual([]);
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect(
  'warns and fails a partial result without a session while retaining partial coverage',
  () =>
    Effect.gen(function* () {
      const result = yield* classifyRun({ first: '{}', coverage: 2 });

      expect(result.exitCode).toBe(0);
      expect(result.outputs.get('final')).toBe('1');
      expect(result.outputs.get('coverage_verdict')).toBe('partial');
      expect(result.stdout).toContain('::warning::');
      expect(result.coverage).toContain('ocr-result.json');
      expect(result.attempts).toEqual([]);
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect.each([
  { name: 'partially covered', first: providerResult, coverage: 2 },
  { name: 'wholly failed', first: classifiedResult(['provider'], 'failed'), coverage: 1 },
])(
  'retries a $name provider-only result and posts the complete retry',
  ({ first, coverage }) =>
    Effect.gen(function* () {
      const result = yield* classifyRun({ first, coverage, ocrExit: 1 });

      expect(result.exitCode).toBe(0);
      expect(result.outputs.get('final')).toBe('0');
      expect(result.outputs.get('coverage_verdict')).toBe('complete');
      expect(result.outputs.get('post_resumed')).toBe('true');
      expect(result.outputs.get('reason')).toBeUndefined();
      expect(result.coverage).toContain('ocr-resume.json');
      expect(result.unpostedCoverage).toBeUndefined();
      expect(result.outputs.get('unposted_coverage_verdict')).toBeUndefined();
      expect(result.attempts).toHaveLength(1);
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect(
  'caps a persistent provider failure at three total attempts and names its affected file',
  () =>
    Effect.gen(function* () {
      const result = yield* classifyRun({
        first: providerResult,
        coverage: 2,
        ocrExit: 1,
        resumeBody: providerResult,
        resumeCoverage: 2,
        resumeCode: 1,
      });

      expect(result.exitCode).toBe(0);
      expect(result.outputs.get('final')).toBe('1');
      expect(result.outputs.get('reason')).toMatch(/provider.*3.*src\/file1\.ts/);
      expect(result.outputs.get('coverage_verdict')).toBe('partial');
      expect(result.attempts).toHaveLength(2);
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

const classifications = ['provider', 'timeout', 'waived', 'completed'];

const pairs = classifications.flatMap((first) =>
  classifications.map((second): [string, string] => [first, second]),
);

it.effect.each(pairs)(
  'retries %s and %s exactly when all unreviewed files failed on the provider',
  ([first, second]) =>
    Effect.gen(function* () {
      const files = [first, second];
      const unreviewed = files.filter((classification) => classification !== 'completed');

      const retryable =
        unreviewed.length > 0 &&
        unreviewed.every((classification) => classification === 'provider');

      const coverage = unreviewed.length === 0 ? 0 : 2;
      const result = yield* classifyRun({ first: classifiedResult(files), coverage, ocrExit: 1 });

      expect(result.attempts).toHaveLength(Number(retryable));
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect(
  'reports each failure classification without retrying mixed failures',
  () =>
    Effect.gen(function* () {
      const result = yield* classifyRun({
        first: classifiedResult(['provider', 'timeout']),
        coverage: 2,
        ocrExit: 1,
      });

      expect(result.outputs.get('reason')).toBe('provider, timeout');
      expect(result.attempts).toEqual([]);
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect(
  'reports the coverage error when coverage rejects malformed JSON',
  () =>
    Effect.gen(function* () {
      const result = yield* classifyRun({
        first: 'not json',
        coverage: 1,
        firstUsable: false,
        ocrExit: 1,
      });

      expect(result.outputs.get('final')).toBe('1');
      expect(result.outputs.get('reason')).toContain('ocr-result.json');
      expect(result.attempts).toEqual([]);
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect(
  'does not retry a provider result rejected by the coverage command',
  () =>
    Effect.gen(function* () {
      const first = classifiedResult(['provider'], 'failed');
      const result = yield* classifyRun({ first, coverage: 1, firstUsable: false, ocrExit: 1 });

      expect(result.outputs.get('final')).toBe('1');
      expect(result.attempts).toEqual([]);
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect(
  'reports the coverage error when a provider retry is rejected',
  () =>
    Effect.gen(function* () {
      const result = yield* classifyRun({
        first: classifiedResult(['provider'], 'failed'),
        coverage: 1,
        ocrExit: 1,
        resumeUsable: false,
      });

      expect(result.outputs.get('final')).toBe('1');
      expect(result.outputs.get('reason')).toContain('ocr-resume.json');
      expect(result.outputs.get('post_resumed')).toBeUndefined();
      expect(result.attempts).toHaveLength(1);
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect.each([
  { name: 'complete', resumeCoverage: 0, final: '0' },
  { name: 'partial', resumeCoverage: 2, final: '2' },
])(
  'posts a $name budget resume after one attempt with the original arguments',
  ({ name, resumeCoverage, final }) =>
    Effect.gen(function* () {
      const result = yield* classifyRun({
        first: budgetResult,
        coverage: 2,
        resumeBody: budgetResult,
        resumeCoverage,
      });

      expect(result.exitCode).toBe(0);
      expect(result.outputs.get('final')).toBe(final);
      expect(result.outputs.get('post_resumed')).toBe('true');
      expect(result.outputs.get('coverage_verdict')).toBe(name);
      expect(result.coverage).toContain('ocr-resume.json');

      expect(result.attempts).toEqual([
        'review --from merge-base --to head-sha --resume session-1 --rule docs/stomme/ocr-rules.json --format json --audience agent --effort medium',
      ]);
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect(
  'posts the usable partial resume even when OCR exits nonzero',
  () =>
    Effect.gen(function* () {
      const result = yield* classifyRun({
        first: budgetResult,
        coverage: 2,
        resumeBody: budgetResult,
        resumeCoverage: 2,
        resumeCode: 1,
      });

      expect(result.exitCode).toBe(0);
      expect(result.outputs.get('final')).toBe('1');
      expect(result.outputs.get('reason')).toBe('budget');
      expect(result.outputs.get('post_resumed')).toBe('true');
      expect(result.coverage).toContain('ocr-resume.json');
      expect(result.attempts).toHaveLength(1);
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect.each([
  { resumeCode: 0, final: '2' },
  { resumeCode: 1, final: '1' },
])(
  'annotates the unreviewed path from the resume for verdict $final',
  ({ resumeCode, final }) =>
    Effect.gen(function* () {
      const { root, outputs } = yield* classify({
        first: budgetResult,
        coverage: 2,
        resumeBody: budgetResult,
        resumeCoverage: 2,
        resumeCode,
      });

      const script = yield* shellScript('Report the OCR result');
      const verdict = outputs.get('final') ?? '';

      const report = yield* runShell(root, script, {
        FINAL: verdict,
        REASON: outputs.get('reason') ?? '',
      });

      const result = { ...report, verdict };

      expect(result.verdict).toBe(final);
      expect(result.exitCode).toBe(1);
      expect(result.stdout).toMatch(/^::error::\.\/ocr-resume\.json:/m);
      expect(result.stdout).not.toMatch(/^::error::\.\/ocr-result\.json:/m);
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect(
  'retains the first coverage and files the failed resume coverage separately',
  () =>
    Effect.gen(function* () {
      const result = yield* classifyRun({
        first: sessionResult,
        coverage: 2,
        resumeCoverage: 1,
        resumeError: 'retry diagnostic',
      });

      expect(result.exitCode).toBe(0);
      expect(result.outputs.get('final')).toBe('1');
      expect(result.outputs.get('coverage_verdict')).toBe('partial');
      expect(result.outputs.get('unposted_coverage_verdict')).toBe('failed');
      expect(result.outputs.get('post_resumed')).toBeUndefined();
      expect(result.outputs.get('reason')).toBeTruthy();
      expect(result.outputs.get('reason')).not.toContain('retry diagnostic');
      expect(result.resumeError).toBe('retry diagnostic\n');
      expect(result.coverage).toContain('ocr-result.json');
      expect(result.unpostedCoverage).toContain('ocr-resume.json');
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect.each([
  {
    name: 'an empty retry',
    body: '',
    error: 'the provider request failed',
    expected: 'the provider request failed',
  },
  {
    name: 'a rejected retry with a parsed reason',
    body: parsedFailure(deadlineReason),
    error: '',
    expected: deadlineReason,
  },
  {
    name: 'a rejected retry with no reason',
    body: sessionResult,
    error: '',
    expected: 'ocr-resume.json',
  },
])(
  'keeps the first coverage and reports the cause of $name',
  ({ body, error, expected }) =>
    Effect.gen(function* () {
      const result = yield* classifyRun({
        first: sessionResult,
        coverage: 2,
        resumeUsable: false,
        resumeBody: body,
        resumeError: error,
      });

      expect(result.outputs.get('final')).toBe('1');
      expect(result.outputs.get('coverage_verdict')).toBe('partial');
      expect(result.outputs.get('post_resumed')).toBeUndefined();
      expect(result.outputs.get('reason')).toContain(expected);
      expect(result.coverage).toContain('ocr-result.json');
      expect(result.unpostedCoverage).toBeUndefined();
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect(
  'uses an isolated retry log for each workflow run',
  () =>
    Effect.gen(function* () {
      const [first, second] = yield* Effect.all([
        classify({ first: sessionResult, coverage: 2, resumeError: 'first-run diagnostic' }),
        classify({ first: parsedFailure(deadlineReason), coverage: 1, ocrExit: 1 }),
      ]);

      expect(first.resumeError).toBe('first-run diagnostic\n');
      expect(second.resumeError).toBeUndefined();
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect(
  'does not resume a budget partial without the OCR exit code',
  () =>
    Effect.gen(function* () {
      const result = yield* classifyRun({ first: budgetResult, coverage: 2, ocrExit: null });

      expect(result.outputs.get('final')).toBe('1');
      expect(result.attempts).toEqual([]);
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect.each([
  deadlineReason,
  'first line\nsecond line',
  'first line\nfinal=0\nroute_severity_below=low',
])(
  'keeps the run failure reason %j without changing the outcome outputs',
  (reason) =>
    Effect.gen(function* () {
      const result = yield* classifyRun({ first: parsedFailure(reason), coverage: 1, ocrExit: 1 });

      expect(result.outputs.get('final')).toBe('1');
      expect(result.outputs.get('reason')).toBe(reason);
      expect(result.outputs.has('route_severity_below')).toBe(false);
      expect(result.attempts).toEqual([]);
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);
