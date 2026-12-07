import { NodeServices } from '@effect/platform-node';
import { expect, it } from '@effect/vitest';
import { Effect } from 'effect';

import { spawnedTestTimeout } from '../../cli/tests/spawnedTestTimeout.ts';
import { writeProject } from '../../cli/tests/writeProject.ts';
import { runShell, shellScript } from './ocrReviewRunner.ts';

const report = Effect.fn('report')(function* (
  final: string,
  reason: string,
  files: Readonly<Record<string, string>> = {},
) {
  const script = yield* shellScript('Report the OCR result');
  const root = yield* writeProject(files);

  return yield* runShell(root, script, { FINAL: final, REASON: reason });
});

it.effect.each([
  { final: '0', reason: '', exit: 0 },
  { final: '2', reason: '', exit: 1 },
  { final: '1', reason: '', exit: 1 },
  { final: '1', reason: 'provider', exit: 1 },
])(
  'reports exit $exit for verdict $final and reason $reason',
  ({ final, reason, exit }) =>
    Effect.gen(function* () {
      const result = yield* report(final, reason);
      const lines = result.stdout.trimEnd().split('\n');

      expect(result.exitCode).toBe(exit);
      expect(lines).toHaveLength(1);
      expect(result.stdout.startsWith('::error::')).toBe(exit === 1);
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect(
  'includes the failure reason only for a failed review',
  () =>
    Effect.gen(function* () {
      const reason = 'provider request failed';
      const failed = yield* report('1', reason);
      const partial = yield* report('2', reason);

      expect(failed.stdout).toContain(reason);
      expect(partial.stdout).not.toContain(reason);
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect(
  'distinguishes partial coverage from a failure without a reason',
  () =>
    Effect.gen(function* () {
      const partial = yield* report('2', '');
      const failed = yield* report('1', '');

      expect(partial.stdout).not.toBe(failed.stdout);
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect.each([
  { reason: 'provider 50%0A', encoded: 'provider 50%250A' },
  {
    reason: 'provider 50%0A\r\n::warning::forged',
    encoded: 'provider 50%250A%0D%0A::warning::forged',
  },
])(
  'encodes runner control characters in the failure reason %j',
  ({ reason, encoded }) =>
    Effect.gen(function* () {
      const result = yield* report('1', reason);

      expect(result.stdout).toContain(encoded);
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect(
  'escapes a percent in an unreviewed file path before annotating it',
  () =>
    Effect.gen(function* () {
      const result = yield* report('1', '', {
        'ocr-coverage.err': 'stomme: 50%0A.ts: not reviewed (demo)\n',
      });

      expect(result.exitCode).toBe(1);
      expect(result.stdout).toContain('::error::50%250A.ts:');
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);
