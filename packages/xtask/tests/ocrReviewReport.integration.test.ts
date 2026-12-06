import { Effect } from 'effect';
import { expect, it } from 'vitest';

import { runOnDisk } from '../../cli/tests/runOnDisk.ts';
import { writeProject } from '../../cli/tests/writeProject.ts';
import { runShell, shellScript } from './ocrReviewRunner.ts';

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

it('includes the failure reason only for a failed review', async () => {
  const reason = 'provider request failed';
  const failed = await report('1', reason);
  const partial = await report('2', reason);

  expect(failed.stdout).toContain(reason);
  expect(partial.stdout).not.toContain(reason);
});

it('distinguishes partial coverage from a failure without a reason', async () => {
  const partial = await report('2', '');
  const failed = await report('1', '');

  expect(partial.stdout).not.toBe(failed.stdout);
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
