import { join } from 'node:path';

import { Effect } from 'effect';
import * as ChildProcess from 'effect/process/ChildProcess';
import { expect, it } from 'vitest';

import { runOnDisk } from '../../cli/tests/runOnDisk.ts';
import { writeProject } from '../../cli/tests/writeProject.ts';
import { runProcess } from '../src/runProcess.ts';
import { readPinnedHelper, summaryMarker } from './ocrReviewPostingHelper.ts';
import { readOutput, reviewJob, runShell, shellScript } from './ocrReviewRunner.ts';
import {
  callInput,
  loadWorkflow,
  readRepositoryFile,
  workflowJob,
  workflowStep,
} from './ocrReviewWorkflow.ts';
import { readSyncWorkflow, stepScript } from './syncUpdateWorkflow.ts';
import { writeExecutable } from './writeExecutable.ts';

const decisionGuard = "steps.decision.outputs.review == 'true'";
const reviewGuard = "inputs.pull-request != '' || !github.event.pull_request.draft";
const postingStep = 'Post the review';
const classificationStep = 'Classify and resume the review';
const postingHelperStep = 'Check out the OCR posting helper';
const nodeStep = 'Set up Node';
const installStommeStep = 'Install stomme from the project pin';
const pnpmStep = 'Set up pnpm for the workspace stomme';
const workspaceStommeStep = 'Install the workspace stomme';
const workspaceGuard = `${decisionGuard} && inputs.workspace-cli`;
const installOcrStep = 'Install the pinned OpenCodeReview';
const coverageStep = 'Add the coverage section';

const loadReview = () => runOnDisk(reviewJob);

it('installs the pinned stomme with the sync workflow script and without the model token', async () => {
  const { job, sync } = await runOnDisk(
    Effect.all({ job: reviewJob, sync: Effect.promise(readSyncWorkflow) }),
  );

  const install = workflowStep(job, installStommeStep);
  const classifier = workflowStep(job, classificationStep);

  expect(install.run).toBe(stepScript(sync.jobs.sync.steps, 'Install the pinned stomme'));
  expect(install.uses).toBeUndefined();
  expect(install.env).toBeUndefined();
  expect(install.if).toBe(`${decisionGuard} && !inputs.workspace-cli`);
  expect(classifier.env?.STOMME).toBe('stomme');
  expect(classifier.run).toContain('"$STOMME" ocr-coverage');

  const sourceBuild = job.steps?.find((step) => /build stomme/i.test(step.name ?? ''));
  const buildAction = job.steps?.find((step) => step.uses?.includes('build-stomme') === true);
  const tokenUnset = job.steps?.find((step) => step.run?.includes('unset MODEL_TOKEN') === true);

  expect(sourceBuild).toBeUndefined();
  expect(buildAction).toBeUndefined();
  expect(tokenUnset).toBeUndefined();
});

it('runs the pinned package unless the caller asks for the workspace CLI', async () => {
  const workflow = await runOnDisk(loadWorkflow());

  expect(callInput(workflow, 'workspace-cli')).toEqual({ type: 'boolean', default: false });
});

it.each([
  { path: '.github/workflows/ocr.yml', name: 'review', workspace: true },
  { path: '.github/workflows/ocr-targeted.yml', name: 'targeted', workspace: true },
  {
    path: 'foundation/common/skeleton/files/.github/workflows/ocr.yml',
    name: 'review',
    workspace: undefined,
  },
])('passes the workspace CLI choice $workspace from $path', async ({ path, name, workspace }) => {
  const caller = await runOnDisk(loadWorkflow(path));

  expect(workflowJob(caller, name).with?.['workspace-cli']).toBe(workspace);
});

it('pins no stomme release for the review of stomme itself', async () => {
  const tools = await runOnDisk(readRepositoryFile('mise.toml'));

  expect(tools).not.toMatch(/sqve\/stomme/i);
});

it('installs the workspace dependencies only for the workspace CLI, after Node and before OCR', async () => {
  const job = await loadReview();
  const names = job.steps?.map((step) => step.name) ?? [];
  const pnpm = workflowStep(job, pnpmStep);
  const install = workflowStep(job, workspaceStommeStep);
  const order = [nodeStep, pnpmStep, workspaceStommeStep, installOcrStep];

  expect(pnpm.uses).toMatch(/^pnpm\/action-setup@[0-9a-f]{40}$/);
  expect(pnpm.if).toBe(workspaceGuard);
  expect(install.if).toBe(workspaceGuard);
  expect(install.env).toBeUndefined();

  expect(names.filter((name) => name !== undefined && order.includes(name))).toEqual(order);
});

it('puts a stomme command on the path that runs the CLI of the checkout', async () => {
  const result = await runOnDisk(
    Effect.gen(function* () {
      const script = yield* shellScript(workspaceStommeStep);

      const root = yield* writeProject({
        'packages/cli/src/main.ts': 'console.log(JSON.stringify(process.argv.slice(2)));\n',
        'temporary/.keep': '',
        path: '',
      });

      yield* writeExecutable(
        join(root, 'bin/pnpm'),
        '#!/bin/sh\nprintf \'%s\\n\' "$PWD" "$*" > pnpm\n',
      );

      const install = yield* runShell(root, script, {
        GITHUB_WORKSPACE: root,
        GITHUB_PATH: 'path',
        RUNNER_TEMP: join(root, 'temporary'),
      });

      const searchPath = (yield* readOutput(root, 'path'))?.trimEnd() ?? '';

      const stomme = yield* runProcess(
        ChildProcess.make(join(searchPath, 'stomme'), ['ocr-coverage', 'result file.json'], {
          cwd: join(root, 'temporary'),
        }),
      );

      return { root, install, searchPath, stomme, pnpm: yield* readOutput(root, 'pnpm') };
    }),
  );

  expect(result.install.exitCode, result.install.stderr).toBe(0);
  expect(result.pnpm).toBe(`${result.root}\ninstall --frozen-lockfile --ignore-scripts\n`);
  expect(result.searchPath).toMatch(new RegExp(`^${result.root}/temporary/stomme\\.[^/]+$`));
  expect(result.stomme.exitCode, result.stomme.stderr).toBe(0);
  expect(result.stomme.stdout).toBe('["ocr-coverage","result file.json"]\n');
});

it('installs the caller dependencies only on the workspace CLI route', async () => {
  const job = await loadReview();

  const packageCommands = (job.steps ?? []).flatMap((step) =>
    (step.run ?? '')
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => /^(?:npm|npx|pnpm|bun|yarn)\b/.test(line))
      .map((line) => [step.name, line]),
  );

  expect(packageCommands).toEqual([
    [
      installStommeStep,
      'npm install --prefix "$directory" --ignore-scripts --no-audit --no-fund "@sqve/stomme@$pin"',
    ],
    [workspaceStommeStep, 'pnpm install --frozen-lockfile --ignore-scripts'],
    [installOcrStep, `npm install -g "@alibaba-group/open-code-review@\${OCR_VERSION}"`],
  ]);
});

it('sets up Node 24 before it installs stomme or OCR', async () => {
  const job = await loadReview();
  const names = job.steps?.map((step) => step.name) ?? [];
  const node = workflowStep(job, nodeStep);

  expect(node.uses).toMatch(/^actions\/setup-node@[0-9a-f]{40}$/);
  expect(node.with).toEqual({ 'node-version': 24 });

  for (const name of [installStommeStep, installOcrStep]) {
    expect(names.indexOf(name), name).toBeGreaterThan(names.indexOf(nodeStep));
  }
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

it('uploads the review result with upload-artifact v7 pinned by commit', async () => {
  const { job, source } = await runOnDisk(
    Effect.all({ job: reviewJob, source: readRepositoryFile() }),
  );

  const pins = [
    ...source.matchAll(/uses: actions\/upload-artifact@(?<commit>\S+) # (?<version>\S+)/g),
  ].map((match) => match.groups);

  const [pin, ...others] = pins;

  expect(others).toEqual([]);
  expect(pin?.commit).toMatch(/^[0-9a-f]{40}$/);
  expect(pin?.version).toMatch(/^v7\.\d+\.\d+$/);

  expect(workflowStep(job, 'Upload the review result').uses).toBe(
    `actions/upload-artifact@${pin?.commit}`,
  );
});

it('runs the live completion-label decision before checking the token or installing tools', async () => {
  const job = await loadReview();
  const names = job.steps?.map((step) => step.name) ?? [];
  const decision = names.indexOf('Decide whether to review');

  expect(decision).toBeGreaterThanOrEqual(0);

  for (const name of [
    'Check the model token',
    nodeStep,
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
