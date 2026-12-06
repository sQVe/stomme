import { Effect } from 'effect';
import * as ChildProcess from 'effect/process/ChildProcess';
import { expect, it } from 'vitest';

import { runOnDisk } from '../../cli/tests/runOnDisk.ts';
import { writeProject } from '../../cli/tests/writeProject.ts';
import { runProcess } from '../src/runProcess.ts';
import { readPinnedHelper, summaryMarker } from './ocrReviewPostingHelper.ts';
import { reviewJob } from './ocrReviewRunner.ts';
import { loadWorkflow, workflowJob, workflowStep } from './ocrReviewWorkflow.ts';

const decisionGuard = "steps.decision.outputs.review == 'true'";
const reviewGuard = "inputs.pull-request != '' || !github.event.pull_request.draft";
const postingStep = 'Post the review';
const classificationStep = 'Classify and resume the review';
const postingHelperStep = 'Check out the OCR posting helper';
const installStommeStep = 'Install stomme from the project pin';
const installOcrStep = 'Install the pinned OpenCodeReview';
const coverageStep = 'Add the coverage section';

const loadReview = () => runOnDisk(reviewJob);

it('classifies with the project-pinned release without building or running tools from the change', async () => {
  const { job, caller } = await runOnDisk(
    Effect.all({
      job: reviewJob,
      caller: loadWorkflow('.github/workflows/ocr.yml'),
    }),
  );

  const install = workflowStep(job, installStommeStep);
  const classifier = workflowStep(job, classificationStep);

  expect(install.uses).toMatch(/^jdx\/mise-action@[0-9a-f]{40}$/);
  expect(install.with).toBeUndefined();
  expect(classifier.env?.STOMME).toBe('stomme');
  expect(classifier.run).toContain('"$STOMME" ocr-coverage');
  expect(workflowJob(caller, 'review').with).toBeUndefined();

  const sourceBuild = job.steps?.find((step) => /build stomme/i.test(step.name ?? ''));
  const buildAction = job.steps?.find((step) => step.uses?.includes('build-stomme') === true);
  const tokenUnset = job.steps?.find((step) => step.run?.includes('unset MODEL_TOKEN') === true);

  expect(sourceBuild).toBeUndefined();
  expect(buildAction).toBeUndefined();
  expect(tokenUnset).toBeUndefined();
});

it('runs the review itself and asks the posting helper to resolve outdated threads', async () => {
  const job = await loadReview();

  expect(
    job.steps?.some((step) => step.uses?.startsWith('alibaba/open-code-review@') === true),
  ).toBe(false);

  expect(job.env?.RESOLVE_OUTDATED).toBe('true');
});

it('installs the pinned OCR and configures the selected provider settings', async () => {
  const job = await loadReview();
  const install = workflowStep(job, installOcrStep);
  const configuration = workflowStep(job, 'Configure OCR');

  expect(job.env?.OCR_VERSION).toBe('1.14.2');
  expect(install.run).toContain(`npm install -g "@alibaba-group/open-code-review@\${OCR_VERSION}"`);
  expect(install.env?.OCR_NO_UPDATE).toBe('1');

  for (const setting of [
    'llm.url "$OCR_LLM_URL"',
    'llm.model "$OCR_LLM_MODEL"',
    'llm.protocol "openai"',
    'language "English"',
    'llm.extra_body "$OCR_EXTRA_BODY"',
  ]) {
    expect(configuration.run).toContain(`ocr config set ${setting}`);
  }
});

it('skips drafts on the full-review route and checks for a model token', async () => {
  const job = await loadReview();

  expect(job.if).toBe(`\${{ ${reviewGuard} }}`);
  expect(workflowStep(job, 'Check the model token').run).toContain('if [ -z "$MODEL_TOKEN" ]');
});

it('fetches the pull request head and base before computing the merge base', async () => {
  const job = await loadReview();
  const refs = workflowStep(job, 'Resolve the review refs');

  expect(workflowStep(job, 'Check out the pull request').with?.['fetch-depth']).toBe(0);
  expect(refs.run).toContain(`git fetch origin "pull/\${PR_NUMBER}/head"`);
  expect(refs.run).toContain('git fetch origin "$BASE_REF"');
  expect(refs.run).toContain(`git merge-base "origin/\${BASE_REF}" "$HEAD_SHA"`);
  expect(refs.run).toContain('^[0-9a-f]{40}$');
});

it('loads the posting helper declarations and stays on the commit recorded in the fixture', async () => {
  const result = await runOnDisk(
    Effect.gen(function* () {
      const job = yield* reviewJob;
      const fixture = yield* readPinnedHelper();
      const commit = /^\/\/ commit: ([0-9a-f]{40})$/m.exec(fixture)?.[1];

      const probe =
        'const helper = require(process.argv[1]); process.stdout.write(JSON.stringify({marker: helper.SUMMARY_MARKER, exports: Object.keys(helper).sort()}));';

      const root = yield* writeProject({ 'helper.cjs': fixture });

      const processResult = yield* runProcess(
        ChildProcess.make(process.execPath, ['-e', probe, './helper.cjs'], { cwd: root }),
      );

      return { ...processResult, commit, checkout: workflowStep(job, postingHelperStep).with };
    }),
  );

  expect(result.exitCode, result.stderr).toBe(0);
  expect(result.commit).toMatch(/^[a-f0-9]{40}$/);

  expect(result.checkout).toMatchObject({
    repository: 'alibaba/open-code-review',
    path: '.ocr-action',
    ref: result.commit,
  });

  expect(result.stdout).toBe(
    JSON.stringify({
      marker: summaryMarker,
      exports: [
        'SUMMARY_MARKER',
        'findSummaryIssueComment',
        'readCheckpointComment',
        'runPostReviewComments',
        'validateCheckpointPayload',
      ],
    }),
  );
});

it('routes both first and resumed review results through one posting step', async () => {
  const job = await loadReview();
  const post = workflowStep(job, postingStep);

  const postingSteps = job.steps?.filter(
    (step) =>
      typeof step.with?.script === 'string' && step.with.script.includes('runPostReviewComments('),
  );

  expect(postingSteps?.map((step) => step.id)).toEqual(['post']);

  expect(post.env?.RESULT_PATH).toBe(
    `\${{ steps.outcome.outputs.post_resumed == 'true' && '/tmp/ocr-resume.json' || '/tmp/ocr-result.json' }}`,
  );

  expect(post.env?.STDERR_PATH).toBe(
    `\${{ steps.outcome.outputs.post_resumed == 'true' && '/tmp/ocr-resume.err' || '/tmp/ocr-stderr.log' }}`,
  );
});

it('adds coverage to the one comment posted by this run', async () => {
  const job = await loadReview();
  const insert = workflowStep(job, coverageStep);

  expect(insert.env?.COMMENT_URL).toBe(`\${{ steps.post.outputs.summary_comment_url }}`);
  expect(insert.with?.script).not.toContain('findSummaryIssueComment');
});

it('passes the posted and unposted coverage verdicts into the coverage step', async () => {
  const job = await loadReview();

  expect(workflowStep(job, coverageStep).env).toMatchObject({
    COVERAGE_VERDICT: `\${{ steps.outcome.outputs.coverage_verdict }}`,
    UNPOSTED_COVERAGE_VERDICT: `\${{ steps.outcome.outputs.unposted_coverage_verdict }}`,
  });

  expect(workflowStep(job, 'Report the OCR result').env).toMatchObject({
    FINAL: `\${{ steps.outcome.outputs.final }}`,
    REASON: `\${{ steps.outcome.outputs.reason }}`,
  });
});

it('uploads the original and resumed results and logs after classification', async () => {
  const job = await loadReview();
  const upload = workflowStep(job, 'Upload the review result');
  const names = job.steps?.map((step) => step.name) ?? [];

  expect(names.indexOf(upload.name)).toBeGreaterThan(names.indexOf(classificationStep));
  expect(upload.if).toBe(`always() && ${decisionGuard}`);

  expect(upload.with?.path).toBe(
    [
      '/tmp/ocr-result.json',
      '/tmp/ocr-stderr.log',
      '/tmp/ocr-resume.json',
      '/tmp/ocr-resume.err',
      '',
    ].join('\n'),
  );
});

it('runs the live completion-label decision before checking the token or installing tools', async () => {
  const job = await loadReview();
  const names = job.steps?.map((step) => step.name) ?? [];
  const decision = names.indexOf('Decide whether to review');

  expect(decision).toBeGreaterThanOrEqual(0);

  for (const name of [
    'Check the model token',
    installStommeStep,
    installOcrStep,
    'Run the review',
    classificationStep,
  ]) {
    expect(names.indexOf(name)).toBeGreaterThan(decision);
    expect(workflowStep(job, name).if).toBe(decisionGuard);
  }

  expect(job.concurrency?.['cancel-in-progress']).toBe(false);
});

it('marks a full review complete only after complete coverage and a successful post with a comment', async () => {
  const job = await loadReview();
  const mark = workflowStep(job, 'Mark the pull request reviewed');

  expect(mark.if).toBe(
    "inputs.pull-request == '' && steps.outcome.outputs.coverage_verdict == 'complete' && steps.post.outcome == 'success' && steps.post.outputs.summary_comment_url != ''",
  );
});

it('checks out the posting helper only for a full review that runs', async () => {
  const job = await loadReview();

  expect(workflowStep(job, postingHelperStep).if).toBe(
    `${decisionGuard} && inputs.pull-request == ''`,
  );
});

it('posts a successful review, a resumed result, or a targeted partial result when reviewing', async () => {
  const job = await loadReview();
  const post = workflowStep(job, postingStep);

  const eligibleResults = [
    "steps.review.outputs.exit_code == '0'",
    "steps.outcome.outputs.post_resumed == 'true'",
    "(inputs.pull-request != '' && steps.outcome.outputs.coverage_verdict == 'partial')",
  ].join(' || ');

  expect(post.if).toBe(`${decisionGuard} && (${eligibleResults})`);
});

it('groups targeted requests by run while grouping full reviews by pull request', async () => {
  const job = await loadReview();

  expect(job.concurrency?.group).toBe(
    `\${{ inputs.pull-request != '' && format('ocr-targeted-{0}', github.run_id) || format('ocr-review-{0}', github.event.pull_request.number) }}`,
  );
});

it.each([
  { path: '.github/workflows/ocr.yml', name: 'review', contents: 'write' },
  {
    path: 'foundation/common/skeleton/files/.github/workflows/ocr.yml',
    name: 'review',
    contents: 'write',
  },
  { path: '.github/workflows/ocr-targeted.yml', name: 'targeted', contents: 'read' },
])('inherits the permissions from $path', async ({ path, name, contents }) => {
  const { caller, job } = await runOnDisk(
    Effect.all({ caller: loadWorkflow(path), job: reviewJob }),
  );

  expect(workflowJob(caller, name).permissions).toEqual({ contents, 'pull-requests': 'write' });
  expect(job.permissions).toBeUndefined();
});
