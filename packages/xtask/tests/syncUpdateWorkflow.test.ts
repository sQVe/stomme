import { expect, it } from 'vitest';

import {
  packageCommands,
  readSyncWorkflow,
  stepLabel,
  syncWorkflowPath,
  workflowStep,
} from './syncUpdateWorkflow.ts';

const expression = (body: string) => `\${{ ${body} }}`;

it('cancels older runs only within the same repository, ref, event, actor and attempt', async () => {
  const workflow = await readSyncWorkflow();

  const contexts = [
    'github.repository',
    'github.ref',
    'github.event_name',
    'github.actor_id',
    'github.run_attempt',
  ];

  const groupSuffix = contexts.map(expression).join('-');

  expect(workflow.concurrency, `${syncWorkflowPath}: concurrency`).toEqual({
    group: `sync-update-${groupSuffix}`,
    'cancel-in-progress': true,
  });
});

it('declares an optional guides directory for callers', async () => {
  const workflow = await readSyncWorkflow();

  expect(workflow.on.workflow_call.inputs?.['guides-directory'], syncWorkflowPath).toEqual({
    required: false,
    type: 'string',
  });
});

it('gates every sync step on the required checks and inputs', async () => {
  const { jobs } = await readSyncWorkflow();
  const guarded = "steps.guard.outputs.run == 'true'";
  const checked = `${guarded} && steps.check.outputs.run == 'true'`;
  const guides = `${checked} && inputs['guides-directory'] != ''`;
  const pnpm = `${checked} && steps.lockfile.outputs.kind == 'pnpm'`;
  const bun = `${checked} && steps.lockfile.outputs.kind == 'bun'`;
  const changed = `${checked} && steps.commit.outputs.changed == 'true'`;
  const [first, ...work] = jobs.sync.steps;
  const conditions = work.map((step) => [stepLabel(step), step.if]);

  expect(first, `${syncWorkflowPath}: jobs.sync.steps[0]`).toMatchObject({
    id: 'guard',
    env: {
      EVENT_NAME: expression('github.event_name'),
      REF: expression('github.ref'),
      ACTOR_ID: expression('github.actor_id'),
    },
  });

  expect(conditions, `${syncWorkflowPath}: jobs.sync.steps`).toEqual([
    ['actions/checkout', guarded],
    ['check', guarded],
    ['actions/setup-node', checked],
    ['Install the pinned stomme', checked],
    ['Sync stomme files', checked],
    ['Check the guides directory', guides],
    ['Write the guides', guides],
    ['Check the written guides', guides],
    ['lockfile', checked],
    ['pnpm/action-setup', pnpm],
    ['Refresh the pnpm lockfile', pnpm],
    ['oven-sh/setup-bun', bun],
    ['Refresh the Bun lockfile', bun],
    ['commit', checked],
    ['upload', changed],
  ]);
});

it('finds package commands after shell separators and wrappers', () => {
  const commands = [
    'cd x && npm ci',
    'false||npm ci',
    'cd x;pnpm install',
    'echo input|yarn install',
    '(bun install)',
    'command npm ci',
    'corepack pnpm install',
    'exec npm ci',
  ];

  const name = 'Install dependencies';
  const run = [...commands, '# npm ci', 'test -f pnpm-lock.yaml'].join('\n');

  expect(packageCommands([{ name, run }])).toEqual(commands.map((line) => [name, line]));
});

it('finds install inputs on package manager setup actions', () => {
  const steps = [
    { name: 'Set up pnpm', uses: 'pnpm/action-setup@v6', with: { run_install: true } },
    { name: 'Set up Bun', uses: 'oven-sh/setup-bun@v2', with: { 'bun-version': '1.4.2' } },
  ];

  expect(packageCommands(steps)).toEqual([['Set up pnpm', 'pnpm/action-setup@v6 run_install']]);
});

it('installs stomme alone and refreshes lockfiles without installing the project dependencies', async () => {
  const { jobs } = await readSyncWorkflow();

  const lines = packageCommands(jobs.sync.steps).map(([, line]) => line);

  expect(lines, `${syncWorkflowPath}: jobs.sync.steps`).toEqual([
    'npm install --prefix "$directory" --ignore-scripts --no-audit --no-fund "@sqve/stomme@$pin"',
    'pnpm install --lockfile-only',
    'bun install --lockfile-only',
  ]);
});

it('runs stomme sync with the installed command', async () => {
  const { jobs } = await readSyncWorkflow();
  const sync = workflowStep(jobs.sync.steps, 'Sync stomme files');

  expect(sync.run, syncWorkflowPath).toBe('stomme sync');
});

it('passes the destination to each guides step through the environment', async () => {
  const { jobs } = await readSyncWorkflow();
  const labels = ['Check the guides directory', 'Write the guides', 'Check the written guides'];
  const steps = labels.map((label) => workflowStep(jobs.sync.steps, label));

  expect(
    steps.map((step) => step.env),
    syncWorkflowPath,
  ).toEqual(labels.map(() => ({ GUIDES_DIRECTORY: expression("inputs['guides-directory']") })));

  expect(steps[1]?.run, syncWorkflowPath).toBe('stomme guides "$GUIDES_DIRECTORY"');
});

it('checks out the triggering ref with no stored credentials', async () => {
  const { jobs } = await readSyncWorkflow();
  const checkout = workflowStep(jobs.sync.steps, 'actions/checkout');

  expect(checkout.with, syncWorkflowPath).toMatchObject({
    ref: expression('github.ref'),
    'persist-credentials': false,
  });

  expect(checkout.with, syncWorkflowPath).not.toHaveProperty('token');
});

it('hands off the commit and artifact only when the sync produced changes', async () => {
  const { jobs } = await readSyncWorkflow();

  expect(jobs.sync.outputs, `${syncWorkflowPath}: jobs.sync.outputs`).toMatchObject({
    changed: expression('steps.commit.outputs.changed'),
    commit: expression('steps.commit.outputs.commit'),
    artifact: expression('steps.upload.outputs.artifact-id'),
  });

  expect(jobs.push, `${syncWorkflowPath}: jobs.push`).toMatchObject({
    needs: 'sync',
    if: "needs.sync.outputs.changed == 'true'",
  });
});

it('keeps App token creation and secrets in the push job', async () => {
  const { jobs } = await readSyncWorkflow();
  const tokenAccess = /actions\/create-github-app-token|steps\.token\b|app-id|app-private-key/u;

  const jobsWithAccess = Object.entries(jobs)
    .filter(([, job]) => tokenAccess.test(JSON.stringify(job)))
    .map(([name]) => name);

  const token = workflowStep(jobs.push.steps, 'token');

  expect(jobsWithAccess, `${syncWorkflowPath}: jobs`).toEqual(['push']);

  expect(token, `${syncWorkflowPath}: jobs.push.steps.token`).toMatchObject({
    uses: /^actions\/create-github-app-token@[0-9a-f]{40}$/u,
    with: {
      'app-id': expression("secrets['app-id']"),
      'private-key': expression("secrets['app-private-key']"),
      'permission-contents': 'write',
    },
  });
});

it('keeps each job on a read-only runner token', async () => {
  const workflow = await readSyncWorkflow();

  expect(workflow.permissions, `${syncWorkflowPath}: permissions`).toEqual({ contents: 'read' });

  expect(workflow.jobs.sync.permissions, `${syncWorkflowPath}: jobs.sync.permissions`).toEqual({
    contents: 'read',
  });

  expect(workflow.jobs.push.permissions, `${syncWorkflowPath}: jobs.push.permissions`).toEqual({
    contents: 'read',
    actions: 'read',
  });
});

it('keeps checkout, branch setup and artifact extraction actions out of the trusted job', async () => {
  const { jobs } = await readSyncWorkflow();

  const branchSetup =
    /actions\/checkout@|actions\/download-artifact@|npm install|pnpm\/action-setup@|actions\/setup-node@|oven-sh\/setup-bun@|stomme (?:sync|guides)/u;

  expect(JSON.stringify(jobs.push), `${syncWorkflowPath}: jobs.push`).not.toMatch(branchSetup);
});

it('fetches and validates the bundle before creating the App token', async () => {
  const { jobs } = await readSyncWorkflow();
  const { steps } = jobs.push;

  expect(steps.map(stepLabel), `${syncWorkflowPath}: jobs.push.steps`).toEqual([
    'artifact',
    'bundle',
    'token',
    'Push the sync',
  ]);

  expect(workflowStep(steps, 'artifact').env, syncWorkflowPath).toMatchObject({
    GH_TOKEN: expression('github.token'),
    REPOSITORY: expression('github.repository'),
    ARTIFACT_ID: expression('needs.sync.outputs.artifact'),
  });

  const bundle = workflowStep(steps, 'bundle');
  const bundlePath = `${syncWorkflowPath}: jobs.push.steps.bundle`;

  expect(bundle, bundlePath).not.toHaveProperty('if');
  expect(bundle, bundlePath).not.toHaveProperty('continue-on-error');

  expect(bundle.env, bundlePath).toMatchObject({
    WORK: expression('steps.artifact.outputs.directory'),
    GITHUB_TOKEN: expression('github.token'),
    REPOSITORY: expression('github.repository'),
    EXPECTED_SHA: expression('github.sha'),
    EXPECTED_COMMIT: expression('needs.sync.outputs.commit'),
  });

  const token = workflowStep(steps, 'token');

  expect(token, `${syncWorkflowPath}: jobs.push.steps.token`).not.toHaveProperty('if');
});

it('checks the branch tip against the triggering commit', async () => {
  const { jobs } = await readSyncWorkflow();
  const check = workflowStep(jobs.sync.steps, 'check');

  expect(check.env, `${syncWorkflowPath}: jobs.sync.steps.check`).toMatchObject({
    EXPECTED_SHA: expression('github.sha'),
  });
});

it('pushes the validated tip with the App token and disables hooks', async () => {
  const { jobs } = await readSyncWorkflow();
  const push = workflowStep(jobs.push.steps, 'Push the sync');

  expect(push.env, syncWorkflowPath).toEqual({
    WORK: expression('steps.artifact.outputs.directory'),
    GH_TOKEN: expression('steps.token.outputs.token'),
    APP_SLUG: expression('steps.token.outputs.app-slug'),
    REPOSITORY: expression('github.repository'),
    EXPECTED_SHA: expression('github.sha'),
    TIP: expression('steps.bundle.outputs.tip'),
  });

  expect(push.run, syncWorkflowPath).toContain('git -c core.hooksPath=/dev/null');
  expect(push.run, syncWorkflowPath).toContain('http.https://github.com/.extraheader=$auth');
});

it('uploads the bundle through a commit-pinned action', async () => {
  const { jobs } = await readSyncWorkflow();
  const upload = workflowStep(jobs.sync.steps, 'upload');

  expect(upload, `${syncWorkflowPath}: jobs.sync.steps.upload`).toMatchObject({
    uses: /^actions\/upload-artifact@[0-9a-f]{40}$/u,
    with: {
      name: 'sync-bundle',
      path: 'sync.bundle',
      'if-no-files-found': 'error',
    },
  });

  expect(JSON.stringify(jobs), syncWorkflowPath).not.toContain('actions/download-artifact@');
});

it('sets up Node 24 without a package manager cache, so a caller without a lockfile still installs stomme', async () => {
  const { jobs } = await readSyncWorkflow();

  const node = jobs.sync.steps.find(
    (step) => step.uses?.startsWith('actions/setup-node@') === true,
  );

  expect(node?.with).toEqual({ 'node-version': 24, 'package-manager-cache': false });
});
