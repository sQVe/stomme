import { delimiter, dirname, join } from 'node:path';

import { NodeServices } from '@effect/platform-node';
import { expect, it } from '@effect/vitest';
import { Effect, FileSystem } from 'effect';
import type { PlatformError, Scope } from 'effect';
import type { ChildProcessSpawner } from 'effect/process/ChildProcessSpawner';

import { spawnedTestTimeout } from '../../cli/tests/spawnedTestTimeout.ts';
import { writeProject } from '../../cli/tests/writeProject.ts';
import { searchPath } from '../src/ocrSmoke/process.ts';
import { fakeTool } from './fakeTool.ts';
import {
  readSyncWorkflow,
  stepScript,
  syncWorkflowPath,
  updateBranch,
  workflowStep,
} from './syncUpdateWorkflow.ts';
import { git, runScript, runWorkflowProcess } from './syncWorkflowProcess.ts';

interface PinnedInstall {
  readonly exitCode: number;
  readonly stdout: string;
  readonly temporary: string;
  readonly npm: readonly string[] | undefined;
  readonly searchPath: string;
}

const renovateActor = '29139614';
const renovateAuthor = '29139614+renovate[bot]@users.noreply.github.com';

it.effect.each([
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
])(
  'gates a $name at the trigger check',
  ({ event, ref, actor, run }) =>
    Effect.gen(function* () {
      const { jobs } = yield* readSyncWorkflow();
      const script = stepScript(jobs.sync.steps, 'guard');

      const fileSystem = yield* FileSystem.FileSystem;
      const root = yield* writeProject({ output: '' });
      const output = join(root, 'output');

      const process = yield* runScript(root, script, {
        EVENT_NAME: event,
        REF: ref,
        ACTOR_ID: actor,
        GITHUB_OUTPUT: output,
      });

      const result = {
        exitCode: process.exitCode,
        output: yield* fileSystem.readFileString(output),
      };

      expect(result, `${syncWorkflowPath}: jobs.sync.steps.guard`).toEqual({
        exitCode: 0,
        output: `run=${run}\n`,
      });
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect.each([
  { name: 'triggering Renovate commit', author: renovateAuthor, moved: false, run: true },
  { name: 'branch moved since the trigger', author: renovateAuthor, moved: true, run: false },
  { name: 'tip from another author', author: 'test@example.com', moved: false, run: false },
])(
  'gates a $name at the commit check',
  ({ author, moved, run }) =>
    Effect.gen(function* () {
      const { jobs } = yield* readSyncWorkflow();
      const script = stepScript(jobs.sync.steps, 'check');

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

      const result = {
        exitCode: process.exitCode,
        output: yield* fileSystem.readFileString(output),
      };

      expect(result, `${syncWorkflowPath}: jobs.sync.steps.check`).toEqual({
        exitCode: 0,
        output: `run=${run}\n`,
      });
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect.each([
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
  ({ destination, resolvedDestination, rule, exitCode }) =>
    Effect.gen(function* () {
      const { jobs } = yield* readSyncWorkflow();
      const script = stepScript(jobs.sync.steps, 'Check the guides directory');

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
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect.each([
  {
    name: 'an ignored guide',
    ignore: '/vendor/stomme/shared/\n',
    exitCode: 1,
    paths: ['vendor/stomme/shared/coding.md'],
  },
  { name: 'no ignored guides', ignore: '', exitCode: 0, paths: [] },
])(
  'checks written guides with $name',
  ({ ignore, exitCode, paths }) =>
    Effect.gen(function* () {
      const { jobs } = yield* readSyncWorkflow();
      const script = stepScript(jobs.sync.steps, 'Check the written guides');

      const root = yield* writeProject({
        '.gitignore': ignore,
        'vendor/stomme/coding.md': '# Coding\n',
        'vendor/stomme/shared/coding.md': '# Shared coding\n',
      });

      yield* git(root, ['init', '--quiet']);

      const result = yield* runScript(root, script, { GUIDES_DIRECTORY: 'vendor/stomme' });

      const reportedPaths = result.stdout.split('\n').filter((line) => line.startsWith('vendor/'));

      expect({ exitCode: result.exitCode, paths: reportedPaths }, syncWorkflowPath).toEqual({
        exitCode,
        paths,
      });
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

const installStep = 'Install the pinned stomme';
const recordingNpm = 'printf \'%s\\n\' "$PWD" "$*" > "$NPM_LOG"';

const manifest = (devDependencies: Readonly<Record<string, string>>) =>
  `${JSON.stringify({ name: 'project', devDependencies })}\n`;

const installPinnedStomme = Effect.fn('installPinnedStomme')(function* (
  script: string,
  files: Readonly<Record<string, string>>,
): Effect.fn.Return<
  PinnedInstall,
  PlatformError.PlatformError,
  FileSystem.FileSystem | ChildProcessSpawner | Scope.Scope
> {
  const fileSystem = yield* FileSystem.FileSystem;
  const root = yield* writeProject(files);
  const state = yield* writeProject({ path: '', 'temporary/.keep': '' });
  const npm = yield* fakeTool(recordingNpm, 'npm');
  const log = join(state, 'npm');

  const run = yield* runScript(root, script, {
    PATH: [dirname(npm), yield* searchPath].join(delimiter),
    RUNNER_TEMP: join(state, 'temporary'),
    GITHUB_PATH: join(state, 'path'),
    NPM_LOG: log,
  });

  const called = yield* fileSystem.exists(log);
  const recorded = called ? yield* fileSystem.readFileString(log) : undefined;

  return {
    exitCode: run.exitCode,
    stdout: run.stdout,
    temporary: join(state, 'temporary'),
    npm: recorded?.trimEnd().split('\n'),
    searchPath: yield* fileSystem.readFileString(join(state, 'path')),
  };
});

it.effect.each(['0.3.1', '10.20.30', '0.3.0-rc.1'])(
  'installs the pinned stomme %s alone and outside the checkout',
  (version) =>
    Effect.gen(function* () {
      const script = stepScript((yield* readSyncWorkflow()).jobs.sync.steps, installStep);

      const result = yield* installPinnedStomme(script, {
        'package.json': manifest({ '@sqve/stomme': version, typescript: '7.0.2' }),
      });

      const [directory, command] = result.npm ?? [];
      const step = `${syncWorkflowPath}: jobs.sync.steps.${installStep}`;

      expect(result.exitCode, result.stdout).toBe(0);
      expect(directory, step).toMatch(new RegExp(`^${result.temporary}/stomme\\.[^/]+$`, 'u'));

      expect(command, step).toBe(
        `install --prefix ${directory} --ignore-scripts --no-audit --no-fund @sqve/stomme@${version}`,
      );

      expect(result.searchPath, step).toBe(`${directory}/node_modules/.bin\n`);
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

const refusals = [
  {
    name: 'no package.json',
    files: {},
    error: 'Could not read package.json, so the stomme version is unknown.',
  },
  {
    name: 'a package.json that is not JSON',
    files: { 'package.json': '{ "devDependencies": ' },
    error: 'Could not read package.json, so the stomme version is unknown.',
  },
  {
    name: 'a package.json with two JSON values',
    files: { 'package.json': `${manifest({ '@sqve/stomme': '0.3.0' }).trimEnd()}{}` },
    error: 'Could not read package.json, so the stomme version is unknown.',
  },
  {
    name: 'no development dependencies',
    files: { 'package.json': '{ "name": "project" }\n' },
    error: 'package.json names no @sqve/stomme under devDependencies.',
  },
  {
    name: 'stomme only as a runtime dependency',
    files: {
      'package.json': `${JSON.stringify({
        dependencies: { '@sqve/stomme': '0.3.1' },
        devDependencies: { '@sqve/stomme-style': '0.3.1' },
      })}\n`,
    },
    error: 'package.json names no @sqve/stomme under devDependencies.',
  },
  {
    name: 'a pin with a trailing newline',
    files: { 'package.json': manifest({ '@sqve/stomme': '0.3.0\n' }) },
    error: 'package.json must pin @sqve/stomme to an exact version, such as 0.3.0, not: "0.3.0\\n"',
  },
  {
    name: 'a pin with an embedded newline',
    files: { 'package.json': manifest({ '@sqve/stomme': '0.3.0\n::warning::x' }) },
    error:
      'package.json must pin @sqve/stomme to an exact version, such as 0.3.0, not: "0.3.0\\n::warning::x"',
  },
  ...[
    '^0.3.1',
    '~0.3.1',
    '>=0.3.1',
    '0.3',
    '0.3.x',
    'v0.3.1',
    '0.3.1 || 0.4.0',
    'latest',
    'workspace:*',
    'https://example.com/stomme-0.3.1.tgz',
  ].map((pin) => ({
    name: `the pin ${pin}`,
    files: { 'package.json': manifest({ '@sqve/stomme': pin }) },
    error: `package.json must pin @sqve/stomme to an exact version, such as 0.3.0, not: ${JSON.stringify(pin)}`,
  })),
];

it.effect.each(refusals)(
  'refuses to install stomme with $name',
  ({ files, error }) =>
    Effect.gen(function* () {
      const script = stepScript((yield* readSyncWorkflow()).jobs.sync.steps, installStep);

      const fileSystem = yield* FileSystem.FileSystem;
      const install = yield* installPinnedStomme(script, files);
      const created = yield* fileSystem.readDirectory(install.temporary);

      const result = { ...install, created };

      expect(
        {
          exitCode: result.exitCode,
          stdout: result.stdout,
          npm: result.npm,
          searchPath: result.searchPath,
          created: result.created,
        },
        `${syncWorkflowPath}: jobs.sync.steps.${installStep}`,
      ).toEqual({
        exitCode: 1,
        stdout: `::error::${error}\n`,
        npm: undefined,
        searchPath: '',
        created: ['.keep'],
      });
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect(
  'commits the files the after-sync command writes',
  () =>
    Effect.gen(function* () {
      const { jobs } = yield* readSyncWorkflow();
      const afterSync = workflowStep(jobs.sync.steps, 'Run the after-sync command');
      const commit = stepScript(jobs.sync.steps, 'commit');

      const root = yield* writeProject({ 'src/index.ts': 'export const value = 0;\n' });
      yield* git(root, ['init', '--quiet']);
      yield* git(root, ['add', '--', 'src/index.ts']);
      yield* git(root, ['commit', '--quiet', '-m', 'Update package']);
      const expected = yield* git(root, ['rev-parse', 'HEAD']);

      const ran = yield* runScript(root, afterSync.run ?? '', {
        AFTER_SYNC: 'mkdir -p docs/rules && printf "rendered\\n" > docs/rules/rules.md',
      });

      const committed = yield* runScript(root, commit, {
        EXPECTED_SHA: expected,
        GITHUB_OUTPUT: join(root, 'output'),
      });

      const result = {
        ran: ran.exitCode,
        committed: committed.exitCode,
        files: yield* git(root, ['show', '--name-only', '--format=', 'HEAD']),
        text: (yield* runWorkflowProcess(root, 'git', ['show', 'HEAD:docs/rules/rules.md'])).stdout,
      };

      expect(afterSync.env, syncWorkflowPath).toEqual({
        AFTER_SYNC: `\${{ inputs['after-sync'] }}`,
      });

      expect(result, `${syncWorkflowPath}: jobs.sync.steps`).toEqual({
        ran: 0,
        committed: 0,
        files: 'docs/rules/rules.md',
        text: 'rendered\n',
      });
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect(
  'fails the sync when the after-sync command fails',
  () =>
    Effect.gen(function* () {
      const { jobs } = yield* readSyncWorkflow();
      const afterSync = stepScript(jobs.sync.steps, 'Run the after-sync command');
      const root = yield* writeProject({ output: '' });

      const ran = yield* runScript(root, afterSync, { AFTER_SYNC: 'exit 3' });
      const piped = yield* runScript(root, afterSync, { AFTER_SYNC: 'false | true' });

      expect([ran.exitCode, piped.exitCode], syncWorkflowPath).toEqual([3, 1]);
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect(
  'refreshes the lockfile when a staged change pins a package',
  () =>
    Effect.gen(function* () {
      const { jobs } = yield* readSyncWorkflow();
      const script = stepScript(jobs.sync.steps, 'lockfile');
      const fileSystem = yield* FileSystem.FileSystem;

      const root = yield* writeProject({
        'package.json': '{ "devDependencies": { "@sqve/stomme": "0.5.0" } }\n',
        'pnpm-lock.yaml': "lockfileVersion: '9.0'\n",
      });

      yield* git(root, ['init', '--quiet']);
      yield* git(root, ['add', '--all']);
      yield* git(root, ['commit', '--quiet', '-m', 'Update package']);

      yield* fileSystem.writeFileString(
        join(root, 'package.json'),
        '{ "devDependencies": { "@sqve/stomme": "0.5.1" } }\n',
      );

      yield* git(root, ['add', '--', 'package.json']);
      const output = join(root, 'output');
      const process = yield* runScript(root, script, { GITHUB_OUTPUT: output });

      const result = {
        exitCode: process.exitCode,
        output: yield* fileSystem.readFileString(output),
      };

      expect(result, `${syncWorkflowPath}: jobs.sync.steps.lockfile`).toEqual({
        exitCode: 0,
        output: 'kind=pnpm\n',
      });
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect(
  'refreshes the lockfile when a new package manifest is untracked',
  () =>
    Effect.gen(function* () {
      const { jobs } = yield* readSyncWorkflow();
      const script = stepScript(jobs.sync.steps, 'lockfile');
      const fileSystem = yield* FileSystem.FileSystem;

      const root = yield* writeProject({
        'package.json': '{ "devDependencies": { "@sqve/stomme": "0.5.0" } }\n',
        'pnpm-lock.yaml': "lockfileVersion: '9.0'\n",
      });

      yield* git(root, ['init', '--quiet']);
      yield* git(root, ['add', '--all']);
      yield* git(root, ['commit', '--quiet', '-m', 'Update package']);

      yield* fileSystem.makeDirectory(join(root, 'packages/docs'), { recursive: true });

      yield* fileSystem.writeFileString(
        join(root, 'packages/docs/package.json'),
        '{ "dependencies": { "react": "19.0.0" } }\n',
      );

      const output = join(root, 'output');
      const process = yield* runScript(root, script, { GITHUB_OUTPUT: output });

      const result = {
        exitCode: process.exitCode,
        output: yield* fileSystem.readFileString(output),
      };

      expect(result, `${syncWorkflowPath}: jobs.sync.steps.lockfile`).toEqual({
        exitCode: 0,
        output: 'kind=pnpm\n',
      });
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect(
  'refreshes the lockfile when a workspace package manifest changes',
  () =>
    Effect.gen(function* () {
      const { jobs } = yield* readSyncWorkflow();
      const script = stepScript(jobs.sync.steps, 'lockfile');
      const fileSystem = yield* FileSystem.FileSystem;

      const root = yield* writeProject({
        'package.json': '{ "devDependencies": { "@sqve/stomme": "0.5.0" } }\n',
        'packages/site/package.json': '{ "dependencies": { "react": "19.0.0" } }\n',
        'pnpm-lock.yaml': "lockfileVersion: '9.0'\n",
      });

      yield* git(root, ['init', '--quiet']);
      yield* git(root, ['add', '--all']);
      yield* git(root, ['commit', '--quiet', '-m', 'Update package']);

      yield* fileSystem.writeFileString(
        join(root, 'packages/site/package.json'),
        '{ "dependencies": { "react": "19.1.0" } }\n',
      );

      const output = join(root, 'output');
      const process = yield* runScript(root, script, { GITHUB_OUTPUT: output });

      const result = {
        exitCode: process.exitCode,
        output: yield* fileSystem.readFileString(output),
      };

      expect(result, `${syncWorkflowPath}: jobs.sync.steps.lockfile`).toEqual({
        exitCode: 0,
        output: 'kind=pnpm\n',
      });
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);
