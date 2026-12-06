import { expect, it } from 'vitest';

import { exitCodeOf, failedAt, passed, reportLines } from './releaseOutcome.ts';

it('reportLines names the folder and a passed outcome', () => {
  expect(reportLines('/projects/example', passed)).toEqual(['### example', 'Passed']);
});

it('reportLines names the failed step and shows its output as a text block', () => {
  const outcome = failedAt('pin', 'stomme: x\nstomme: y\n\n');

  expect(reportLines('/projects/example/', outcome)).toEqual([
    '### example',
    'Failed at pin',
    '```text',
    'stomme: x',
    'stomme: y',
    '```',
  ]);
});

it('reportLines fences output that holds a fence with a longer fence', () => {
  const lines = reportLines('/projects/example', failedAt('check', 'before\n```\nafter'));

  expect(lines).toEqual([
    '### example',
    'Failed at check',
    '````text',
    'before',
    '```',
    'after',
    '````',
  ]);
});

it('exitCodeOf is 0 for a passed outcome and 1 for a failed one', () => {
  expect([exitCodeOf(passed), exitCodeOf(failedAt('pin', ''))]).toEqual([0, 1]);
});
