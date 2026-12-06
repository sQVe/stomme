import { basename } from 'node:path';

import type { Effect, FileSystem, PlatformError, Schema, Scope } from 'effect';
import type { ChildProcessSpawner } from 'effect/process/ChildProcessSpawner';

import { longestBacktickRun } from '../../../cli/src/longestBacktickRun.ts';

export type Outcome =
  | { readonly kind: 'passed' }
  | { readonly kind: 'failed'; readonly step: string; readonly output: string };

export type Gate = Effect.Effect<
  Outcome,
  PlatformError.PlatformError | Schema.SchemaError,
  FileSystem.FileSystem | ChildProcessSpawner | Scope.Scope
>;

export const passed: Outcome = { kind: 'passed' };

export const failedAt = (step: string, output: string): Outcome => ({
  kind: 'failed',
  step,
  output,
});

const shortestFence = 3;

// The fence is longer than any run of backticks in the output, so the output cannot close it.
const textBlock = (output: string) => {
  const fence = '`'.repeat(Math.max(shortestFence, longestBacktickRun(output) + 1));
  const body = output.replace(/\n+$/u, '');

  return [`${fence}text`, ...body.split('\n'), fence];
};

// The report is Markdown, because the release workflow appends it to the job summary.
export const reportLines = (folder: string, outcome: Outcome): string[] => {
  const heading = `### ${basename(folder)}`;

  if (outcome.kind === 'passed') {
    return [heading, 'Passed'];
  }

  return [heading, `Failed at ${outcome.step}`, ...textBlock(outcome.output)];
};

export const exitCodeOf = (outcome: Outcome): number => (outcome.kind === 'passed' ? 0 : 1);
