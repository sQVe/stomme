import { join } from 'node:path';

import { NodeServices } from '@effect/platform-node';
import { expect, it } from '@effect/vitest';
import { Effect, FileSystem, Schema } from 'effect';

import { spawnedTestTimeout } from '../../cli/tests/spawnedTestTimeout.ts';
import { repositoryRoot } from '../src/repositoryRoot.ts';
import {
  mergeBase,
  otherHead,
  postingHelperPath,
  summaryMarker,
} from './ocrReviewPostingHelper.ts';
import { readOutput, runGithubStep } from './ocrReviewRunner.ts';

interface PostRun {
  readonly contents?: string;
  readonly resultPath?: string;
  readonly stderrPath?: string;
  readonly targeted?: boolean;
  readonly liveBase?: string;
}

const finding = (content: string, severity?: string) => ({
  path: 'src/add.ts',
  start_line: 3,
  end_line: 3,
  content,
  severity,
});

const comments = [
  finding('critical finding', 'critical'),
  finding('high finding', 'high'),
  finding('medium finding', 'medium'),
  finding('low finding', 'low'),
  finding('shouted low', ' LOW '),
  finding('unrated finding'),
];

const severityResult = JSON.stringify({
  session_id: 'session-1',
  message: 'Found 6 issues.',
  comments,
});

const helperRecorder = `
const fs = require('node:fs');
exports.runPostReviewComments = async (options) => {
  const record = {};
  for (const [name, value] of Object.entries(options)) {
    record[name] = typeof value === 'object' ? typeof value : value;
  }
  fs.writeFileSync('post-options.json', JSON.stringify(record));
};
`;

const optionsSchema = Schema.fromJsonString(
  Schema.StructWithRest(Schema.Struct({ resultPath: Schema.String }), [
    Schema.Record(Schema.String, Schema.Unknown),
  ]),
);

const postedSchema = Schema.fromJsonString(
  Schema.Struct({
    session_id: Schema.optional(Schema.String),
    message: Schema.String,
    comments: Schema.Array(Schema.Struct({ content: Schema.String })),
  }),
);

const decodeOptions = Schema.decodeUnknownSync(optionsSchema);
const decodePosted = Schema.decodeUnknownSync(postedSchema);

const post = Effect.fn('post')(function* (run: PostRun = {}) {
  const resultPath = run.resultPath ?? 'ocr-result.json';
  const files: Record<string, string> = { [postingHelperPath]: helperRecorder };

  if (run.contents !== undefined) {
    files[resultPath] = run.contents;
  }

  const variables: Record<string, string> = {
    RESULT_PATH: resultPath,
    STDERR_PATH: run.stderrPath ?? 'ocr-stderr.log',
    PR_NUMBER: '7',
    OCR_STICKY_SUMMARY: 'true',
    OCR_INCREMENTAL: 'true',
    RESOLVE_OUTDATED: 'true',
    OCR_APP_SLUG: 'github-actions',
  };

  if (run.targeted === true) {
    Object.assign(variables, {
      PR_NUMBER: '11',
      BASE_REF: 'main',
      LIVE_PULL: JSON.stringify({ base: { ref: run.liveBase ?? 'main' } }),
      REVIEW_FROM: mergeBase,
      REVIEW_TO: otherHead,
      COVERAGE_VERDICT: 'complete',
      GITHUB_SERVER_URL: 'https://github.com',
      GITHUB_REPOSITORY: 'owner/repository',
      GITHUB_RUN_ID: '102',
    });
  }

  const result = yield* runGithubStep('Post the review', { files, variables });
  const record = yield* readOutput(result.root, 'post-options.json');
  const options = record === undefined ? undefined : decodeOptions(record);
  const original = yield* readOutput(result.root, resultPath);

  const posted =
    options === undefined ? undefined : yield* readOutput(result.root, options.resultPath);

  return { ...result, options, original, posted };
});

it.effect(
  'drops low findings before the helper reads the result and leaves the artifact untouched',
  () =>
    Effect.gen(function* () {
      const result = yield* post({ contents: severityResult });
      const posted = decodePosted(result.posted);

      expect(result.exitCode, result.stderr).toBe(0);
      expect(posted.session_id).toBe('session-1');

      expect(posted.comments.map((comment) => comment.content)).toEqual([
        'critical finding',
        'high finding',
        'medium finding',
        'unrated finding',
      ]);

      expect(result.original).toBe(severityResult);
      expect(result.options?.resultPath).toBe('ocr-result.posted.json');
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect(
  'replaces the finding count when all findings were low',
  () =>
    Effect.gen(function* () {
      const contents = JSON.stringify({
        message: 'Found 2 issues.',
        comments: comments.slice(3, 5),
      });

      const result = yield* post({ contents });
      const posted = decodePosted(result.posted);

      expect(posted.comments).toEqual([]);
      expect(posted.message).toBe('No medium-or-higher findings.');
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect(
  'keeps the original review message when the filter drops nothing',
  () =>
    Effect.gen(function* () {
      const result = yield* post({ contents: '{"message":"Looks good."}' });

      expect(decodePosted(result.posted).message).toBe('Looks good.');
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect(
  'writes the dropped count only to the job summary',
  () =>
    Effect.gen(function* () {
      const result = yield* post({ contents: severityResult });

      expect(result.observation.summary).toMatch(/\b2 low findings\b/);
      expect(result.posted).not.toContain('2 low findings');
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect.each([
  'not json',
  '{"comments":{"path":"src/add.ts","severity":"low"}}',
  '{"comments":"none"}',
  '[{"path":"src/add.ts","severity":"low"}]',
])(
  'passes an unreadable or unknown result %j through unchanged',
  (contents) =>
    Effect.gen(function* () {
      const result = yield* post({ contents });

      expect(result.exitCode, result.stderr).toBe(0);
      expect(result.options?.resultPath).toBe('ocr-result.json');
      expect(result.posted).toBe(contents);
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect.each([
  { resultPath: 'ocr-result.json', stderrPath: 'ocr-stderr.log' },
  { resultPath: 'ocr-resume.json', stderrPath: 'ocr-resume.err' },
])(
  'passes the posting helper its options for $resultPath',
  ({ resultPath, stderrPath }) =>
    Effect.gen(function* () {
      const result = yield* post({ resultPath, stderrPath });

      expect(result.exitCode, result.stderr).toBe(0);

      expect(result.options).toEqual({
        github: 'object',
        context: 'object',
        core: 'object',
        fs: 'object',
        prNumber: 7,
        resultPath,
        stderrPath,
        stickySummary: true,
        incremental: true,
        resolveOutdated: 'true',
        appSlug: 'github-actions',
      });
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect(
  'posts a separate targeted summary with the selected range and no low findings or full-review marker',
  () =>
    Effect.gen(function* () {
      const targetedComments = [...comments, finding(`quoted ${summaryMarker}`)];

      const result = yield* post({
        contents: JSON.stringify({ comments: targetedComments }),
        targeted: true,
      });

      const [comment] = result.observation.created;

      expect(result.exitCode, result.stderr).toBe(0);
      expect(comment?.issue_number).toBe(11);
      expect(comment?.body).toContain(`${mergeBase}..${otherHead}`);
      expect(comment?.body).toContain('medium finding');
      expect(comment?.body).toContain('https://github.com/owner/repository/actions/runs/102');
      expect(comment?.body).not.toMatch(/low finding|shouted low|<!-- ocr-summary -->/);
      expect(result.options).toBeUndefined();
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect(
  'reports that OCR skipped the targeted range',
  () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;

      const result = yield* fileSystem.readFileString(
        join(repositoryRoot, 'packages/cli/tests/fixtures/ocr-results/skipped.json'),
      );

      const posted = yield* post({ contents: result, targeted: true });
      const [comment] = posted.observation.created;
      const { message } = decodePosted(result);

      expect(comment?.body).toContain('Coverage: skipped.');
      expect(comment?.body).toContain(message);
      expect(comment?.body).not.toContain('Coverage: complete');
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect(
  'includes warned files in the targeted summary',
  () =>
    Effect.gen(function* () {
      const warnings = [
        { file: 'src/add.ts', message: 'tool request limit reached', type: 'review_limit_reached' },
      ];

      const result = yield* post({ contents: JSON.stringify({ warnings }), targeted: true });

      expect(result.observation.created[0]?.body).toContain(
        'src/add.ts: tool request limit reached',
      );
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect(
  'includes a file-level finding without adding a line number',
  () =>
    Effect.gen(function* () {
      const fileFinding = { ...finding('file-level finding'), start_line: 0, end_line: 0 };

      const result = yield* post({
        contents: JSON.stringify({ comments: [fileFinding] }),
        targeted: true,
      });

      const [comment] = result.observation.created;

      expect(comment?.body).toContain('#### `src/add.ts`');
      expect(comment?.body).toContain('file-level finding');
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect(
  'refuses to post a targeted summary after a base branch change',
  () =>
    Effect.gen(function* () {
      const result = yield* post({ contents: severityResult, targeted: true, liveBase: 'release' });

      expect(result.exitCode).toBe(1);
      expect(result.observation.created).toEqual([]);
      expect(result.options).toBeUndefined();
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);
