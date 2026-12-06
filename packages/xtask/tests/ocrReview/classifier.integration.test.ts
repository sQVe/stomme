import { Effect } from 'effect';
import { expect, it } from 'vitest';

import { runOnDisk } from '../../../cli/tests/runOnDisk.ts';
import { writeProject } from '../../../cli/tests/writeProject.ts';
import { classify, sessionResult } from './classifier.ts';
import { runShell, shellScript } from './runner.ts';

const classifyRun = (...options: Parameters<typeof classify>) => runOnDisk(classify(...options));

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

it('posts complete coverage from the first result without resuming', async () => {
  const result = await classifyRun({ first: sessionResult });

  expect(result.exitCode).toBe(0);
  expect(result.outputs.get('final')).toBe('0');
  expect(result.outputs.get('coverage_verdict')).toBe('complete');
  expect(result.coverage).toContain('ocr-result.json');
  expect(result.attempts).toEqual([]);
});

it('fails a missing result without coverage or a retry', async () => {
  const result = await classifyRun();

  expect(result.exitCode).toBe(0);
  expect(result.outputs.get('final')).toBe('1');
  expect(result.outputs.get('coverage_verdict')).toBe('failed');
  expect(result.coverage).toBeUndefined();
  expect(result.attempts).toEqual([]);
});

it('warns and fails a partial result without a session while retaining partial coverage', async () => {
  const result = await classifyRun({ first: '{}', coverage: 2 });

  expect(result.exitCode).toBe(0);
  expect(result.outputs.get('final')).toBe('1');
  expect(result.outputs.get('coverage_verdict')).toBe('partial');
  expect(result.stdout).toContain('::warning::');
  expect(result.coverage).toContain('ocr-result.json');
  expect(result.attempts).toEqual([]);
});

it.each([
  { name: 'partially covered', first: providerResult, coverage: 2 },
  { name: 'wholly failed', first: classifiedResult(['provider'], 'failed'), coverage: 1 },
])(
  'retries a $name provider-only result and posts the complete retry',
  async ({ first, coverage }) => {
    const result = await classifyRun({ first, coverage, ocrExit: 1 });

    expect(result.exitCode).toBe(0);
    expect(result.outputs.get('final')).toBe('0');
    expect(result.outputs.get('coverage_verdict')).toBe('complete');
    expect(result.outputs.get('post_resumed')).toBe('true');
    expect(result.outputs.get('reason')).toBeUndefined();
    expect(result.coverage).toContain('ocr-resume.json');
    expect(result.unpostedCoverage).toBeUndefined();
    expect(result.outputs.get('unposted_coverage_verdict')).toBeUndefined();
    expect(result.attempts).toHaveLength(1);
  },
);

it('caps a persistent provider failure at three total attempts and names its affected file', async () => {
  const result = await classifyRun({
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
});

const classifications = ['provider', 'timeout', 'waived', 'completed'];
const pairs = classifications.flatMap((first) => classifications.map((second) => [first, second]));

it.each(pairs)(
  'retries %s and %s exactly when all unreviewed files failed on the provider',
  async (first, second) => {
    const files = [first, second];
    const unreviewed = files.filter((classification) => classification !== 'completed');

    const retryable =
      unreviewed.length > 0 && unreviewed.every((classification) => classification === 'provider');

    const coverage = unreviewed.length === 0 ? 0 : 2;
    const result = await classifyRun({ first: classifiedResult(files), coverage, ocrExit: 1 });

    expect(result.attempts).toHaveLength(Number(retryable));
  },
);

it('reports each failure classification without retrying mixed failures', async () => {
  const result = await classifyRun({
    first: classifiedResult(['provider', 'timeout']),
    coverage: 2,
    ocrExit: 1,
  });

  expect(result.outputs.get('reason')).toBe('provider, timeout');
  expect(result.attempts).toEqual([]);
});

it('reports the coverage error when coverage rejects malformed JSON', async () => {
  const result = await classifyRun({
    first: 'not json',
    coverage: 1,
    firstUsable: false,
    ocrExit: 1,
  });

  expect(result.outputs.get('final')).toBe('1');
  expect(result.outputs.get('reason')).toContain('ocr-result.json');
  expect(result.attempts).toEqual([]);
});

it('does not retry a provider result rejected by the coverage command', async () => {
  const first = classifiedResult(['provider'], 'failed');
  const result = await classifyRun({ first, coverage: 1, firstUsable: false, ocrExit: 1 });

  expect(result.outputs.get('final')).toBe('1');
  expect(result.attempts).toEqual([]);
});

it('reports the coverage error when a provider retry is rejected', async () => {
  const result = await classifyRun({
    first: classifiedResult(['provider'], 'failed'),
    coverage: 1,
    ocrExit: 1,
    resumeUsable: false,
  });

  expect(result.outputs.get('final')).toBe('1');
  expect(result.outputs.get('reason')).toContain('ocr-resume.json');
  expect(result.outputs.get('post_resumed')).toBeUndefined();
  expect(result.attempts).toHaveLength(1);
});

it.each([
  { name: 'complete', resumeCoverage: 0, final: '0' },
  { name: 'partial', resumeCoverage: 2, final: '2' },
])(
  'posts a $name budget resume after one attempt with the original arguments',
  async ({ name, resumeCoverage, final }) => {
    const result = await classifyRun({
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
  },
);

it('posts the usable partial resume even when OCR exits nonzero', async () => {
  const result = await classifyRun({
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
});

it('retains the first coverage and files the failed resume coverage separately', async () => {
  const result = await classifyRun({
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
});

it.each([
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
])('keeps the first coverage and reports the cause of $name', async ({ body, error, expected }) => {
  const result = await classifyRun({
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
});

it('uses an isolated retry log for each workflow run', async () => {
  const [first, second] = await runOnDisk(
    Effect.all([
      classify({ first: sessionResult, coverage: 2, resumeError: 'first-run diagnostic' }),
      classify({ first: parsedFailure(deadlineReason), coverage: 1, ocrExit: 1 }),
    ]),
  );

  expect(first.resumeError).toBe('first-run diagnostic\n');
  expect(second.resumeError).toBeUndefined();
});

it('does not resume a budget partial without the OCR exit code', async () => {
  const result = await classifyRun({ first: budgetResult, coverage: 2, ocrExit: null });

  expect(result.outputs.get('final')).toBe('1');
  expect(result.attempts).toEqual([]);
});

it.each([
  deadlineReason,
  'first line\nsecond line',
  'first line\nfinal=0\nroute_severity_below=low',
])('keeps the run failure reason %j without changing the outcome outputs', async (reason) => {
  const result = await classifyRun({ first: parsedFailure(reason), coverage: 1, ocrExit: 1 });

  expect(result.outputs.get('final')).toBe('1');
  expect(result.outputs.get('reason')).toBe(reason);
  expect(result.outputs.has('route_severity_below')).toBe(false);
  expect(result.attempts).toEqual([]);
});

const report = (final: string, reason: string, files: Readonly<Record<string, string>> = {}) =>
  runOnDisk(
    Effect.gen(function* () {
      const script = yield* shellScript('Report the OCR result');
      const root = yield* writeProject(files);

      return yield* runShell(root, script, { FINAL: final, REASON: reason });
    }),
  );

it.each([
  { final: '0', reason: '', exit: 0 },
  { final: '2', reason: '', exit: 1 },
  { final: '1', reason: '', exit: 1 },
  { final: '1', reason: 'provider', exit: 1 },
])('reports exit $exit for verdict $final and reason $reason', async ({ final, reason, exit }) => {
  const result = await report(final, reason);
  const lines = result.stdout.trimEnd().split('\n');

  expect(result.exitCode).toBe(exit);
  expect(lines).toHaveLength(1);
  expect(result.stdout.startsWith('::error::')).toBe(exit === 1);
});

it.each([
  { reason: 'provider 50%0A', encoded: 'provider 50%250A' },
  {
    reason: 'provider 50%0A\r\n::warning::forged',
    encoded: 'provider 50%250A%0D%0A::warning::forged',
  },
])('encodes runner control characters in the failure reason %j', async ({ reason, encoded }) => {
  const result = await report('1', reason);

  expect(result.stdout).toContain(encoded);
});

it('escapes a percent in an unreviewed file path before annotating it', async () => {
  const result = await report('1', '', {
    'ocr-coverage.err': 'stomme: 50%0A.ts: not reviewed (demo)\n',
  });

  expect(result.exitCode).toBe(1);
  expect(result.stdout).toContain('::error::50%250A.ts:');
});
