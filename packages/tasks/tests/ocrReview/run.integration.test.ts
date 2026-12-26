import { join } from 'node:path';

import { NodeServices } from '@effect/platform-node';
import { expect, it } from '@effect/vitest';
import { Effect } from 'effect';

import { spawnedTestTimeout } from '../../../cli/tests/spawnedTestTimeout.ts';
import { writeProject } from '../../../cli/tests/writeProject.ts';
import { writeExecutable } from '../writeExecutable.ts';
import { githubOutputs, readOutput, runShell, shellScript } from './runner.ts';

const fakeOcr = `#!/usr/bin/env bash
printf '%s\\n' "$@" > arguments
printf '%s\\n' '{"session_id":"session-1"}'
printf '%s\\n' 'provider diagnostic' >&2
exit "$REVIEW_EXIT"
`;

const review = Effect.fn('review')(function* (
  exit: string,
  range: Readonly<Record<string, string>> = {},
) {
  const script = yield* shellScript('Run the review');
  const root = yield* writeProject({});
  yield* writeExecutable(join(root, 'bin/ocr'), fakeOcr);

  const result = yield* runShell(root, script, {
    GITHUB_ENV: 'environment',
    GITHUB_OUTPUT: 'output',
    MERGE_BASE: 'merge-base',
    HEAD_SHA: 'head-sha',
    REVIEW_EXIT: exit,
    OCR_RULE: 'docs/stomme/ocr-rules.json',
    ...range,
  });

  const output = yield* readOutput(root, 'output');
  const environment = yield* readOutput(root, 'environment');
  const argumentsLog = yield* readOutput(root, 'arguments');
  const diagnostics = yield* readOutput(root, 'ocr-stderr.log');
  const json = yield* readOutput(root, 'ocr-result.json');

  return {
    ...result,
    output: githubOutputs(output ?? ''),
    environment: githubOutputs(environment ?? ''),
    arguments: argumentsLog?.trimEnd().split('\n'),
    diagnostics,
    json,
  };
});

it.effect(
  'runs OCR for the entire merge-base range under the project rules',
  () =>
    Effect.gen(function* () {
      const result = yield* review('0');

      expect(result.exitCode, result.stderr).toBe(0);

      expect(result.arguments).toEqual([
        'review',
        '--from',
        'merge-base',
        '--to',
        'head-sha',
        '--rule',
        'docs/stomme/ocr-rules.json',
        '--format',
        'json',
        '--audience',
        'agent',
        '--effort',
        'low',
        '--timeout',
        '15',
      ]);

      expect(result.output.get('exit_code')).toBe('0');
      expect(result.json).toBe('{"session_id":"session-1"}\n');
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect(
  'uses the selected range for a targeted review',
  () =>
    Effect.gen(function* () {
      const result = yield* review('0', { REVIEW_FROM: 'target-start', REVIEW_TO: 'target-end' });

      expect(result.arguments?.slice(1, 5)).toEqual([
        '--from',
        'target-start',
        '--to',
        'target-end',
      ]);
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect(
  'records the provider exit code for classification without failing the review step',
  () =>
    Effect.gen(function* () {
      const result = yield* review('12');

      expect(result.exitCode, result.stderr).toBe(0);
      expect(result.output.get('exit_code')).toBe('12');
      expect(result.environment.get('OCR_EXIT_CODE')).toBe('12');
      expect(result.diagnostics).toBe('provider diagnostic\n');
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);
