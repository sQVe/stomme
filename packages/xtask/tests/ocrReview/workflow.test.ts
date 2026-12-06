import { expect, it } from 'vitest';

import { runOnDisk } from '../../../cli/tests/runOnDisk.ts';
import { runnerShell } from './runner.ts';
import { loadWorkflow, readWorkflow, stepShell } from './workflow.ts';

const workflow = (step: string, jobDefaults = '', workflowDefaults = '') =>
  `on: workflow_call
${workflowDefaults}
jobs:
  defaults:
    runs-on: ubuntu-latest
    steps:
      - run: echo hello
  review:
    runs-on: ubuntu-latest
${jobDefaults}
    steps:
      - name: Example
${step}
      # The next step uses a different shell.
      - shell: sh
        run: echo hello
`;

it.each([
  ['double quoted', '"bash -e {0}"'],
  ['single quoted', "'bash -e {0}'"],
  ['bare template', 'bash -e {0}'],
])('reads a %s shell template', (_name, value) => {
  const definition = readWorkflow(workflow(`        shell : ${value}\n        run: echo hello`));

  expect(stepShell(definition, 'review', 'Example')).toEqual(['bash', '-e', '{0}']);
});

it('expands the built-in bash shell with pipefail', () => {
  const definition = readWorkflow(workflow('        shell: bash\n        run: echo hello'));

  expect(stepShell(definition, 'review', 'Example')).toEqual([
    'bash',
    '--noprofile',
    '--norc',
    '-eo',
    'pipefail',
    '{0}',
  ]);
});

it('uses the implicit Linux shell when defaults only set a directory', () => {
  const definition = readWorkflow(
    workflow(
      '        run: |\n          # shell: sh',
      '',
      'defaults: {run: {working-directory: .}}',
    ),
  );

  expect(stepShell(definition, 'review', 'Example')).toEqual(['bash', '-e', '{0}']);
});

it.each([
  ['workflow block default', '', 'defaults:\n  run:\n    shell: bash'],
  ['job block default', '    defaults:\n      # comment\n      run:\n        shell : bash', ''],
  ['workflow flow default', '', 'defaults: {run: {shell: "bash -euo pipefail {0}"}}'],
  ['job flow default', '    defaults: {run: {shell: bash}}', ''],
])('rejects a %s', (_name, jobDefaults, workflowDefaults) => {
  const definition = readWorkflow(
    workflow('        run: echo hello', jobDefaults, workflowDefaults),
  );

  expect(() => stepShell(definition, 'review', 'Example')).toThrow('defaults.run.shell');
});

it('runs the classifier under the same shell and flags as the workflow', async () => {
  const definition = await runOnDisk(loadWorkflow());

  expect(stepShell(definition, 'review', 'Classify and resume the review')).toEqual(runnerShell);
});
