import { NodeServices } from '@effect/platform-node';
import { expect, it } from '@effect/vitest';
import { Effect } from 'effect';

import { linkTo, removeFolder } from '../tests/fileTree.ts';
import { writeProject } from '../tests/writeProject.ts';
import type { Problem } from './rule/problem.ts';
import { checkWorkflowPins, findWorkflowPinProblems } from './workflowPin.ts';

const commit = '0123456789abcdef0123456789abcdef01234567';
const workflow = 'sQVe/stomme/.github/workflows/ocr-review.yml';
const path = '.github/workflows/ci.yml';

const found = (problems: readonly Problem[]) =>
  problems.map((problem) => [problem.path, problem.rule, problem.line]);

const reportedFor = (line: string, version = '1.2.3') =>
  found(findWorkflowPinProblems(path, `jobs:\n  job:\n    steps:\n      ${line}\n`, version));

it.each([
  { name: 'a tag', line: `- uses: ${workflow}@v0.2.0` },
  { name: 'a branch with a version comment', line: `- uses: ${workflow}@main # v1.2.3` },
  { name: 'no reference', line: `- uses: ${workflow}` },
  { name: 'no reference and a version comment', line: `- uses: ${workflow} # v1.2.3` },
  { name: 'a short commit', line: `- uses: ${workflow}@0123456 # v1.2.3` },
  { name: 'an uppercase commit', line: `- uses: ${workflow}@${commit.toUpperCase()} # v1.2.3` },
  { name: 'a commit without a comment', line: `- uses: ${workflow}@${commit}` },
  { name: 'a comment that is no version', line: `- uses: ${workflow}@${commit} # notes` },
  { name: 'the version of another release', line: `- uses: ${workflow}@${commit} # v1.2.2` },
  { name: 'a version with an empty core', line: `- uses: ${workflow}@${commit} # v-rc1` },
  { name: 'a version with a letter in its core', line: `- uses: ${workflow}@${commit} # v1.2x3` },
  { name: 'a version with an empty suffix', line: `- uses: ${workflow}@${commit} # v1.2.3-` },
  {
    name: 'a version with an underscore in its suffix',
    line: `- uses: ${workflow}@${commit} # v1.2.3-rc_1`,
  },
  { name: 'text after the version', line: `- uses: ${workflow}@${commit} # v1.2.3 for now` },
  { name: 'double quotes', line: `- uses: "${workflow}@${commit}" # v1.2.3` },
  { name: 'single quotes', line: `- uses: '${workflow}@${commit}' # v1.2.3` },
  { name: 'quotes and no reference', line: `- uses: "${workflow}" # v1.2.3` },
  {
    name: 'an owner in another letter case',
    line: `- uses: sqve/stomme/.github/workflows/ocr-review.yml@${commit} # v1.2.3`,
  },
  { name: 'a job-level key', line: `uses: ${workflow}@v0.2.0` },
  { name: 'several spaces after the dash', line: `-   uses: ${workflow}@v0.2.0` },
  { name: 'a carriage return at the line end', line: `- uses: ${workflow}@v0.2.0\r` },
])('findWorkflowPinProblems reports a stomme workflow called with $name', ({ line }) => {
  expect(reportedFor(line)).toEqual([[path, 'workflow-pin', 4]]);
});

it('findWorkflowPinProblems reports each call on its own line', () => {
  const text = `jobs:\n  one:\n    uses: ${workflow}@v1\n  two:\n    uses: ${workflow}@${commit} # v1.2.3\n  three:\n    uses: ${workflow}@main\n`;

  expect(found(findWorkflowPinProblems(path, text, '1.2.3'))).toEqual([
    [path, 'workflow-pin', 3],
    [path, 'workflow-pin', 7],
  ]);
});

it.each([
  { name: 'a release commit and the version', line: `- uses: ${workflow}@${commit} # v1.2.3` },
  { name: 'no space after the hash', line: `- uses: ${workflow}@${commit} #v1.2.3` },
  { name: 'a carriage return at the line end', line: `- uses: ${workflow}@${commit} # v1.2.3\r` },
])('findWorkflowPinProblems accepts a stomme workflow pinned with $name', ({ line }) => {
  expect(reportedFor(line)).toEqual([]);
});

it('findWorkflowPinProblems accepts a release candidate version', () => {
  const line = `- uses: ${workflow}@${commit} # v1.2.3-rc.1`;

  expect(reportedFor(line, '1.2.3-rc.1')).toEqual([]);
});

it.each([
  { name: 'a local workflow', line: 'uses: ./.github/workflows/ocr-review.yml' },
  { name: 'a workflow of another repository', line: 'uses: octo/tools/.github/workflows/a.yml@v1' },
  { name: 'an action of the stomme repository', line: 'uses: sQVe/stomme/actions/setup@v1' },
  { name: 'a call inside a run value', line: `- run: echo "uses: ${workflow}@v0.2.0"` },
  { name: 'a call in a comment', line: `# uses: ${workflow}@v0.2.0` },
  { name: 'a dash with no space before the key', line: `-uses: ${workflow}@v0.2.0` },
  { name: 'a key that ends with uses', line: `reuses: ${workflow}@v0.2.0` },
])('findWorkflowPinProblems ignores $name', ({ line }) => {
  expect(reportedFor(line)).toEqual([]);
});

const movingCall = `jobs:\n  review:\n    uses: ${workflow}@v0.2.0\n`;

const check = (files: Readonly<Record<string, string>>) =>
  Effect.flatMap(writeProject(files), (root) =>
    Effect.map(checkWorkflowPins(root, '1.2.3'), found),
  );

it.effect(
  'checkWorkflowPins reads the .yml and .yaml files of the workflows folder in name order',
  () =>
    Effect.gen(function* () {
      const problems = yield* check({
        '.github/workflows/b.yaml': movingCall,
        '.github/workflows/a.yml': `\n${movingCall}`,
        '.github/workflows/notes.txt': movingCall,
        '.github/workflows/nested/c.yml': movingCall,
        '.github/actions/d.yml': movingCall,
        'workflows/e.yml': movingCall,
      });

      expect(problems).toEqual([
        ['.github/workflows/a.yml', 'workflow-pin', 4],
        ['.github/workflows/b.yaml', 'workflow-pin', 3],
      ]);
    }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('checkWorkflowPins reports nothing for a project without a workflows folder', () =>
  Effect.gen(function* () {
    const result = yield* check({ '.github/README.md': '' });

    expect(result).toEqual([]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect.each([
  { name: 'the .github folder', link: '.github' },
  { name: 'the workflows folder', link: '.github/workflows' },
  { name: 'a workflow file', link: '.github/workflows/ci.yml' },
])('checkWorkflowPins skips a symbolic link in place of $name', ({ link }) =>
  Effect.gen(function* () {
    const root = yield* writeProject({
      'outside/.github/workflows/ci.yml': movingCall,
      '.github/workflows/ci.yml': '',
    });

    yield* removeFolder(root, link);
    yield* linkTo(root, `outside/${link}`, link);

    const problems = found(yield* checkWorkflowPins(root, '1.2.3'));

    expect(problems).toEqual([]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.each(['|', '>2-', '|+ # script'])(
  'findWorkflowPinProblems skips a uses line inside a %s block scalar',
  (scalar) => {
    const text = `jobs:\n  job:\n    steps:\n      - run: ${scalar}\n          uses: ${workflow}@ignored\n\n        uses: ${workflow}@main\n`;

    expect(found(findWorkflowPinProblems(path, text, '1.2.3'))).toEqual([
      [path, 'workflow-pin', 7],
    ]);
  },
);

it.each(['"run"', "'run'"])(
  'findWorkflowPinProblems skips a block scalar after the quoted key %s and a space',
  (key) => {
    const text = `jobs:\n  job:\n    steps:\n      - name: Example\n        ${key} : |\n          uses: ${workflow}@ignored\n        uses: ${workflow}@main\n`;

    expect(found(findWorkflowPinProblems(path, text, '1.2.3'))).toEqual([
      [path, 'workflow-pin', 7],
    ]);
  },
);
