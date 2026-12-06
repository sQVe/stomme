import { expect, it } from 'vitest';

import { runOnDisk } from '../../cli/tests/runOnDisk.ts';
import { head, mergeBase, otherHead } from './ocrReviewPostingHelper.ts';
import { runGithubStep } from './ocrReviewRunner.ts';

const decide = (variables: Readonly<Record<string, string>>) =>
  runOnDisk(runGithubStep('Decide whether to review', { variables }));

it.each([
  { attempt: 1, reviewed: false, liveHead: head, decision: 'true' },
  { attempt: 1, reviewed: true, liveHead: head, decision: undefined },
  { attempt: 2, reviewed: true, liveHead: head, decision: 'true' },
  { attempt: 2, reviewed: true, liveHead: otherHead, decision: undefined },
  { attempt: 2, reviewed: false, liveHead: otherHead, decision: undefined },
])(
  'uses live labels on attempt $attempt with reviewed=$reviewed and head $liveHead',
  async ({ attempt, reviewed, liveHead, decision }) => {
    const labels = reviewed ? [{ name: 'ocr-reviewed' }] : [];

    const result = await decide({
      EVENT_HEAD: head,
      GITHUB_RUN_ATTEMPT: String(attempt),
      OCR_REVIEWED_LABEL: 'ocr-reviewed',
      LIVE_PULL: JSON.stringify({
        head: { sha: liveHead },
        labels,
      }),
    });

    expect(result.exitCode, result.stderr).toBe(0);
    expect(result.observation.output.review).toBe(decision);
  },
);

it('selects a targeted range even after a complete full review', async () => {
  const baseSha = 'b'.repeat(40);

  const result = await decide({
    TARGET_PR: '7',
    TARGET_COMMITS: `${mergeBase}..${otherHead}`.toUpperCase(),
    LIVE_PULL: JSON.stringify({
      number: 7,
      state: 'open',
      head: { sha: head, repo: { full_name: 'owner/repository' } },
      base: { ref: 'main', sha: baseSha, repo: { full_name: 'owner/repository' } },
      labels: [{ name: 'ocr-reviewed' }],
    }),
  });

  expect(result.exitCode, result.stderr).toBe(0);

  expect(result.observation.output).toEqual({
    review: 'true',
    head,
    from: mergeBase,
    to: otherHead,
    pull_request: '7',
    base_ref: 'main',
    base_sha: baseSha,
  });
});
