import { join } from 'node:path';

import { Effect, FileSystem } from 'effect';
import { expect, it } from 'vitest';

import { runOnDisk } from '../../cli/tests/runOnDisk.ts';
import { writeProject } from '../../cli/tests/writeProject.ts';
import {
  readSyncWorkflow,
  stepScript,
  syncWorkflowPath,
  updateBranch,
} from './syncUpdateWorkflow.ts';
import { git, runScript } from './syncWorkflowProcess.ts';

const renovateActor = '29139614';
const renovateAuthor = '29139614+renovate[bot]@users.noreply.github.com';

it.each([
  { name: 'Renovate push', event: 'push', ref: updateBranch, actor: renovateActor, run: true },
  {
    name: 'dispatch',
    event: 'workflow_dispatch',
    ref: updateBranch,
    actor: renovateActor,
    run: false,
  },
  { name: 'other branch', event: 'push', ref: 'refs/heads/main', actor: renovateActor, run: false },
  { name: 'sync app push', event: 'push', ref: updateBranch, actor: '42', run: false },
])('gates a $name at the trigger check', async ({ event, ref, actor, run }) => {
  const { jobs } = await readSyncWorkflow();
  const script = stepScript(jobs.sync.steps, 'guard');

  const result = await runOnDisk(
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const root = yield* writeProject({ output: '' });
      const output = join(root, 'output');

      const process = yield* runScript(root, script, {
        EVENT_NAME: event,
        REF: ref,
        ACTOR_ID: actor,
        GITHUB_OUTPUT: output,
      });

      return { exitCode: process.exitCode, output: yield* fileSystem.readFileString(output) };
    }),
  );

  expect(result, `${syncWorkflowPath}: jobs.sync.steps.guard`).toEqual({
    exitCode: 0,
    output: `run=${run}\n`,
  });
});

it.each([
  { name: 'triggering Renovate commit', author: renovateAuthor, moved: false, run: true },
  { name: 'branch moved since the trigger', author: renovateAuthor, moved: true, run: false },
  { name: 'tip from another author', author: 'test@example.com', moved: false, run: false },
])('gates a $name at the commit check', async ({ author, moved, run }) => {
  const { jobs } = await readSyncWorkflow();
  const script = stepScript(jobs.sync.steps, 'check');

  const result = await runOnDisk(
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const root = yield* writeProject({ 'src/index.ts': 'export const value = 1;\n', output: '' });
      const output = join(root, 'output');

      yield* git(root, ['init', '--quiet']);
      yield* git(root, ['add', '--', 'src/index.ts']);
      yield* git(root, ['commit', '--quiet', '-m', 'Update package'], { GIT_AUTHOR_EMAIL: author });

      const expected = yield* git(root, ['rev-parse', 'HEAD']);

      if (moved) {
        yield* git(root, ['commit', '--quiet', '--allow-empty', '-m', 'New update'], {
          GIT_AUTHOR_EMAIL: author,
        });
      }

      const process = yield* runScript(root, script, {
        EXPECTED_SHA: expected,
        GITHUB_OUTPUT: output,
      });

      return { exitCode: process.exitCode, output: yield* fileSystem.readFileString(output) };
    }),
  );

  expect(result, `${syncWorkflowPath}: jobs.sync.steps.check`).toEqual({
    exitCode: 0,
    output: `run=${run}\n`,
  });
});

it.each([
  { destination: 'vendor/stomme', exitCode: 0 },
  { destination: '.', exitCode: 1 },
  { destination: '../outside', exitCode: 1 },
  { destination: '.git', exitCode: 1 },
  { destination: '.git/guides', exitCode: 1 },
  { destination: 'docs/stomme', exitCode: 1 },
  { destination: 'docs/stomme/guides', exitCode: 1 },
  { destination: 'nested/guides', exitCode: 1 },
  { destination: 'gitlink/guides', exitCode: 1 },
  { destination: 'ignored', rule: 'Ignored guides directory', exitCode: 1 },
  {
    destination: 'ignored-subtree/guides',
    rule: 'Ignored guides directory',
    exitCode: 1,
  },
  { destination: 'link/guides', resolvedDestination: '../symlink-target/guides', exitCode: 1 },
])(
  'checks the guides destination $destination before writing',
  async ({ destination, resolvedDestination, rule, exitCode }) => {
    const { jobs } = await readSyncWorkflow();
    const script = stepScript(jobs.sync.steps, 'Check the guides directory');

    const result = await runOnDisk(
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;

        const fixture = yield* writeProject({
          'project/.gitignore': '/ignored/\n/ignored-subtree/\n',
          'project/nested/src/index.ts': 'export const value = 1;\n',
        });

        const root = yield* fileSystem.realPath(join(fixture, 'project'));
        const expectedPath = join(root, resolvedDestination ?? destination);

        yield* git(root, ['init', '--quiet']);
        yield* git(join(root, 'nested'), ['init', '--quiet']);

        yield* git(root, [
          'update-index',
          '--add',
          '--cacheinfo',
          `160000,${'1'.repeat(40)},gitlink`,
        ]);

        yield* fileSystem.makeDirectory(join(fixture, 'symlink-target'));
        yield* fileSystem.symlink('../symlink-target', join(root, 'link'));

        const before = yield* fileSystem.readDirectory(fixture, { recursive: true });
        const process = yield* runScript(root, script, { GUIDES_DIRECTORY: destination });
        const after = yield* fileSystem.readDirectory(fixture, { recursive: true });

        return { process, expectedPath, before, after };
      }),
    );

    const { process, expectedPath, before, after } = result;
    const annotation = /^::error(?: title=(?<rule>[^:]+))?::[^\n]+: (?<path>.+)$/mu;
    const reported = annotation.exec(process.stdout)?.groups;
    const path = exitCode === 1 ? expectedPath : undefined;
    const step = `${syncWorkflowPath}: jobs.sync.steps.Check the guides directory`;

    expect(
      {
        exitCode: process.exitCode,
        path: reported?.path,
        rule: reported?.rule,
        stderr: process.stderr,
      },
      step,
    ).toEqual({ exitCode, path, rule, stderr: '' });

    expect(after.toSorted(), `${step}: ${destination}`).toEqual(before.toSorted());
  },
);

it.each([
  {
    name: 'an ignored guide',
    ignore: '/vendor/stomme/shared/\n',
    exitCode: 1,
    paths: ['vendor/stomme/shared/coding.md'],
  },
  { name: 'no ignored guides', ignore: '', exitCode: 0, paths: [] },
])('checks written guides with $name', async ({ ignore, exitCode, paths }) => {
  const { jobs } = await readSyncWorkflow();
  const script = stepScript(jobs.sync.steps, 'Check the written guides');

  const result = await runOnDisk(
    Effect.gen(function* () {
      const root = yield* writeProject({
        '.gitignore': ignore,
        'vendor/stomme/coding.md': '# Coding\n',
        'vendor/stomme/shared/coding.md': '# Shared coding\n',
      });

      yield* git(root, ['init', '--quiet']);

      return yield* runScript(root, script, { GUIDES_DIRECTORY: 'vendor/stomme' });
    }),
  );

  const reportedPaths = result.stdout.split('\n').filter((line) => line.startsWith('vendor/'));

  expect({ exitCode: result.exitCode, paths: reportedPaths }, syncWorkflowPath).toEqual({
    exitCode,
    paths,
  });
});
