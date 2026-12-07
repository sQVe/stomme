import { NodeServices } from '@effect/platform-node';
import { expect, it } from '@effect/vitest';
import { Effect } from 'effect';

import { spawnedTestTimeout } from '../../cli/tests/spawnedTestTimeout.ts';
import {
  head,
  otherHead,
  postingHelperPath,
  readPinnedHelper,
  summaryMarker,
} from './ocrReviewPostingHelper.ts';
import { runGithubStep } from './ocrReviewRunner.ts';

interface CoverageRun {
  readonly coverage?: string | null;
  readonly unposted?: string;
  readonly body?: string;
  readonly commentId?: string;
  readonly verdict?: string;
  readonly unpostedVerdict?: string;
  readonly sha?: string;
}

const start = '<!-- ocr-coverage:start -->';
const end = '<!-- ocr-coverage:end -->';

const runTag = '<!-- ocr-summary-run: 123 -->';
const reviewed = 'Covered: src/add.ts';

const block = (section: string, verdict = 'complete', sha = head) =>
  [start, `<!-- stomme-ocr-coverage-verdict: ${verdict} head=${sha} -->`, section, end].join('\n');

const insert = Effect.fn('insert')(function* (run: CoverageRun = {}) {
  const helper = yield* readPinnedHelper();
  const files: Record<string, string> = { [postingHelperPath]: helper };

  if (run.coverage !== null) {
    files['ocr-coverage.md'] = run.coverage ?? reviewed;
  }

  if (run.unposted !== undefined) {
    files['ocr-unposted-coverage.md'] = run.unposted;
  }

  const commentUrl =
    run.commentId === ''
      ? ''
      : `https://github.com/owner/repository/pull/7#issuecomment-${run.commentId ?? '42'}`;

  return yield* runGithubStep('Add the coverage section', {
    files,
    variables: {
      COMMENT_URL: commentUrl,
      COMMENT_BODY: run.body ?? `${summaryMarker}\nSummary`,
      HEAD_SHA: run.sha ?? head,
      COVERAGE_VERDICT: run.verdict ?? 'complete',
      UNPOSTED_COVERAGE_VERDICT: run.unpostedVerdict ?? '',
    },
  });
});

it.effect.each([summaryMarker, `${summaryMarker}\n${runTag}`])(
  'inserts coverage directly after the header %j',
  (header) =>
    Effect.gen(function* () {
      const result = yield* insert({ body: `${header}\nSummary` });

      expect(result.exitCode, result.stderr).toBe(0);

      expect(result.observation.updated).toEqual([
        { comment_id: 42, body: `${header}\n${block(reviewed)}\nSummary` },
      ]);
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect.each([
  { name: 'ordinary lines', ending: '\n', trailing: '' },
  { name: 'CRLF lines', ending: '\r\n', trailing: '' },
  { name: 'trailing whitespace', ending: '\n', trailing: '  ' },
  { name: 'trailing whitespace before CRLF', ending: '\r\n', trailing: '  ' },
])(
  'replaces an existing block with $name',
  ({ ending, trailing }) =>
    Effect.gen(function* () {
      const first = `${summaryMarker}${ending}`;
      const last = `${trailing}${ending}Summary`;
      const body = first + [start, 'old', end].join(ending) + last;
      const result = yield* insert({ body });

      expect(result.exitCode, result.stderr).toBe(0);
      expect(result.observation.updated[0]?.body).toBe(first + block(reviewed) + last);
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

const quotedMarker = `- src/${end}.ts`;

it.effect.each(['Summary', `Findings name ${quotedMarker}`])(
  'replaces the full block around a quoted end marker before %j',
  (after) =>
    Effect.gen(function* () {
      const body = [summaryMarker, block(quotedMarker, 'partial', otherHead), after].join('\n');
      const result = yield* insert({ body, verdict: 'partial' });

      expect(result.observation.updated[0]?.body).toBe(
        [summaryMarker, block(reviewed, 'partial'), after].join('\n'),
      );
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect.each([
  { verdict: 'partial', sha: head, expected: 'partial' },
  { verdict: '', sha: otherHead, expected: 'failed' },
])(
  'records the verdict $expected and the reviewed head $sha',
  ({ verdict, sha, expected }) =>
    Effect.gen(function* () {
      const result = yield* insert({ verdict, sha });

      expect(result.observation.updated[0]?.body).toContain(block(reviewed, expected, sha));
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect(
  'refuses a short head before it reads or writes a comment or summary',
  () =>
    Effect.gen(function* () {
      const result = yield* insert({ sha: head.slice(0, 7) });

      expect(result.exitCode).toBe(1);
      expect(result.stderr).toContain('HEAD_SHA');
      expect(result.observation.summary).toBe('');
      expect(result.observation.fetched).toEqual([]);
      expect(result.observation.updated).toEqual([]);
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect.each(['42', '43'])(
  'edits only the comment this run posted (%s)',
  (commentId) =>
    Effect.gen(function* () {
      const result = yield* insert({ commentId });

      expect(result.observation.fetched).toEqual([Number(commentId)]);

      expect(result.observation.updated.map((comment) => comment.comment_id)).toEqual([
        Number(commentId),
      ]);
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect(
  'keeps unposted resume coverage out of the pull request comment',
  () =>
    Effect.gen(function* () {
      const result = yield* insert({ unposted: 'resume coverage', verdict: 'partial' });
      const comment = result.observation.updated[0]?.body;
      const { summary } = result.observation;

      expect(comment).toBe([summaryMarker, block(reviewed, 'partial'), 'Summary'].join('\n'));

      expect(summary).toMatch(
        /^Covered: src\/add\.ts[\s\S]*### Unposted resume[\s\S]*resume coverage$/,
      );

      expect(summary).not.toContain('stomme-ocr-coverage-verdict');
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect.each([
  ['partial', 'partial'],
  ['', 'failed'],
] as const)(
  'reports unposted resume verdict %j as %s without touching a comment',
  ([unpostedVerdict, verdict]) =>
    Effect.gen(function* () {
      const result = yield* insert({ commentId: '', unposted: 'resume coverage', unpostedVerdict });

      expect(result.observation.summary).toContain('### Unposted resume');
      expect(result.observation.summary).toContain(verdict);
      expect(result.observation.summary).toContain('resume coverage');
      expect(result.observation.fetched).toEqual([]);
      expect(result.observation.updated).toEqual([]);
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect(
  'writes coverage only to the summary when no comment was posted',
  () =>
    Effect.gen(function* () {
      const result = yield* insert({ commentId: '' });

      expect(result.exitCode).toBe(0);
      expect(result.observation.summary).toBe(reviewed);
      expect(result.observation.fetched).toEqual([]);
      expect(result.observation.updated).toEqual([]);
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect.each([null, ' \n'])(
  'leaves the comment alone when coverage is %j',
  (coverage) =>
    Effect.gen(function* () {
      const result = yield* insert({ coverage });

      expect(result.exitCode).toBe(0);
      expect(result.observation.summary).toBe('');
      expect(result.observation.fetched).toEqual([]);
      expect(result.observation.updated).toEqual([]);
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect(
  'warns without editing a comment that lacks the summary marker',
  () =>
    Effect.gen(function* () {
      const result = yield* insert({ body: 'No marker here' });

      expect(result.exitCode).toBe(0);
      expect(result.observation.fetched).toEqual([42]);
      expect(result.observation.updated).toEqual([]);
      expect(result.observation.warnings).toHaveLength(1);
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);
