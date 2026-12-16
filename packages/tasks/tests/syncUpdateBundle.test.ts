import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { NodeServices } from '@effect/platform-node';
import { expect, it } from '@effect/vitest';
import { Effect, FileSystem } from 'effect';

import { spawnedTestTimeout } from '../../cli/tests/spawnedTestTimeout.ts';
import { writeProject } from '../../cli/tests/writeProject.ts';
import { searchPath } from '../src/ocrSmoke/process.ts';
import {
  readSyncWorkflow,
  stepScript,
  syncWorkflowPath,
  updateBranch,
} from './syncUpdateWorkflow.ts';
import { git, runScript, runWorkflowProcess } from './syncWorkflowProcess.ts';

const repository = 'test/repo';
const artifactName = 'sync-artifact.zip';

const fakeGithub = `#!/usr/bin/env bash
case "$*" in
  'api /repos/${repository}/actions/artifacts/7/zip')
    [ "$GH_TOKEN" = "runner-token" ] && cat "$ARTIFACT_FIXTURE" ;;
  'api /users/stomme%5Bbot%5D --jq .id')
    [ "$GH_TOKEN" = "app-token" ] && printf '42\\n' ;;
  *) exit 1 ;;
esac
`;

const prepareRepositories = Effect.fn('prepareRepositories')(function* () {
  const fileSystem = yield* FileSystem.FileSystem;

  const root = yield* writeProject({
    'bin/gh': fakeGithub,
    'work/src/index.ts': 'export const value = 0;\n',
  });

  const repositoryDirectory = join(root, 'work');
  const remote = join(root, 'remote.git');
  const gitConfig = join(root, 'gitconfig');
  const bin = join(root, 'bin');
  const runnerTemp = join(root, 'runner-temp');

  yield* fileSystem.chmod(join(bin, 'gh'), 0o755);
  yield* fileSystem.makeDirectory(runnerTemp);
  const remoteUrl = pathToFileURL(remote).href;

  yield* fileSystem.writeFileString(
    gitConfig,
    `[url "${remoteUrl}"]\n\tinsteadOf = https://github.com/${repository}.git\n`,
  );

  yield* git(root, ['init', '--quiet', '--bare', remote]);
  yield* git(repositoryDirectory, ['init', '--quiet']);
  yield* git(repositoryDirectory, ['add', '--', 'src/index.ts']);
  yield* git(repositoryDirectory, ['commit', '--quiet', '-m', 'Initial project']);
  const ancestor = yield* git(repositoryDirectory, ['rev-parse', 'HEAD']);

  yield* git(repositoryDirectory, ['commit', '--quiet', '--allow-empty', '-m', 'Update package']);
  const base = yield* git(repositoryDirectory, ['rev-parse', 'HEAD']);
  yield* git(repositoryDirectory, ['push', '--quiet', remote, `HEAD:${updateBranch}`]);

  const environment = {
    PATH: `${bin}:${yield* searchPath}`,
    GIT_CONFIG_GLOBAL: gitConfig,
    REPOSITORY: repository,
    EXPECTED_SHA: base,
  };

  return { root, repositoryDirectory, remote, ancestor, base, runnerTemp, environment };
});

const commitSync = Effect.fn('commitSync')(function* (directory: string, value: number) {
  const fileSystem = yield* FileSystem.FileSystem;

  yield* fileSystem.writeFileString(
    join(directory, 'src/index.ts'),
    `export const value = ${value};\n`,
  );

  yield* git(directory, ['add', '--', 'src/index.ts']);
  yield* git(directory, ['commit', '--quiet', '-m', 'chore: sync stomme files']);

  return yield* git(directory, ['rev-parse', 'HEAD']);
});

const bundleArchive = Effect.fn('bundleArchive')(function* (
  directory: string,
  work: string,
  base: string,
  otherEntries: readonly string[] = [],
) {
  const bundle = join(work, 'sync.bundle');
  const archive = join(work, artifactName);

  yield* git(directory, ['bundle', 'create', bundle, `${base}..HEAD`]);

  yield* git(directory, [
    'archive',
    '--format=zip',
    `--output=${archive}`,
    `--add-file=${bundle}`,
    ...otherEntries,
    base,
  ]);

  return archive;
});

const checkArchive = Effect.fn('checkArchive')(function* (
  script: string,
  root: string,
  work: string,
  environment: Record<string, string>,
) {
  const fileSystem = yield* FileSystem.FileSystem;
  const output = join(work, 'output');

  yield* fileSystem.writeFileString(output, '');

  const result = yield* runScript(root, script, {
    ...environment,
    WORK: work,
    GITHUB_TOKEN: 'runner-token',
    GITHUB_OUTPUT: output,
  });

  return { exitCode: result.exitCode, output: yield* fileSystem.readFileString(output) };
});

it.effect(
  'fetches a ZIP and reads only its bundle entry',
  () =>
    Effect.gen(function* () {
      const { jobs } = yield* readSyncWorkflow();
      const fetch = stepScript(jobs.push.steps, 'artifact');
      const check = stepScript(jobs.push.steps, 'bundle');

      const fileSystem = yield* FileSystem.FileSystem;
      const fixture = yield* prepareRepositories();
      const tip = yield* commitSync(fixture.repositoryDirectory, 1);
      const artifactFixture = yield* fileSystem.makeTempDirectoryScoped();
      const extras = ['--add-virtual-file=.git/config:[user]\nname = fixture\n'];

      const archive = yield* bundleArchive(
        fixture.repositoryDirectory,
        artifactFixture,
        fixture.base,
        extras,
      );

      const fetchOutput = join(fixture.root, 'fetch-output');

      yield* fileSystem.writeFileString(fetchOutput, '');

      const fetched = yield* runScript(fixture.root, fetch, {
        ...fixture.environment,
        GH_TOKEN: 'runner-token',
        ARTIFACT_ID: '7',
        RUNNER_TEMP: fixture.runnerTemp,
        ARTIFACT_FIXTURE: archive,
        GITHUB_OUTPUT: fetchOutput,
      });

      const fetchText = yield* fileSystem.readFileString(fetchOutput);
      const match = /^directory=(.+)\n$/u.exec(fetchText);
      const work = match?.[1];

      if (work === undefined) {
        throw new Error(`${syncWorkflowPath}: jobs.push.steps.artifact did not return a directory`);
      }

      const entries = yield* fileSystem.readDirectory(work);

      const checked = yield* checkArchive(check, fixture.root, work, {
        ...fixture.environment,
        EXPECTED_COMMIT: tip,
      });

      const sourceExtracted = yield* fileSystem.exists(join(work, 'src/index.ts'));

      const repositoryName = yield* runWorkflowProcess(work, 'git', [
        'config',
        '--local',
        '--get',
        'user.name',
      ]);

      const result = {
        work,
        runnerTemp: fixture.runnerTemp,
        fetchExit: fetched.exitCode,
        entries,
        checked,
        tip,
        sourceExtracted,
        repositoryConfigExtracted: repositoryName.exitCode === 0,
      };

      expect(result.fetchExit, `${syncWorkflowPath}: jobs.push.steps.artifact`).toBe(0);
      expect(dirname(result.work), syncWorkflowPath).toBe(result.runnerTemp);
      expect(result.entries, syncWorkflowPath).toEqual([artifactName]);

      expect(result.checked, `${syncWorkflowPath}: jobs.push.steps.bundle`).toEqual({
        exitCode: 0,
        output: `tip=${result.tip}\n`,
      });

      expect(result.sourceExtracted, syncWorkflowPath).toBe(false);
      expect(result.repositoryConfigExtracted, syncWorkflowPath).toBe(false);
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect.each([
  { name: 'missing', archiveOptions: [] },
  { name: 'directory', archiveOptions: ['--prefix=sync.bundle/'] },
  { name: 'empty', archiveOptions: ['--add-virtual-file=sync.bundle:'] },
])(
  'refuses a $name sync.bundle archive entry before initializing Git',
  ({ archiveOptions }) =>
    Effect.gen(function* () {
      const { jobs } = yield* readSyncWorkflow();
      const script = stepScript(jobs.push.steps, 'bundle');

      const fileSystem = yield* FileSystem.FileSystem;
      const fixture = yield* prepareRepositories();
      const work = yield* fileSystem.makeTempDirectoryScoped();
      const archive = join(work, artifactName);

      yield* git(fixture.repositoryDirectory, [
        'archive',
        '--format=zip',
        `--output=${archive}`,
        ...archiveOptions,
        fixture.base,
      ]);

      const checked = yield* checkArchive(script, fixture.root, work, fixture.environment);
      const initialized = yield* fileSystem.exists(join(work, '.git'));

      const result = { ...checked, initialized };

      expect(result, `${syncWorkflowPath}: jobs.push.steps.bundle`).toEqual({
        exitCode: 1,
        output: '',
        initialized: false,
      });
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect.each([
  { name: 'reported commit differs', sibling: false, extraCommit: false, correctReport: false },
  { name: 'bundle adds two commits', sibling: false, extraCommit: true, correctReport: true },
  {
    name: 'bundle tip has a different parent',
    sibling: true,
    extraCommit: false,
    correctReport: true,
  },
])(
  'refuses a bundle when the $name',
  ({ sibling, extraCommit, correctReport }) =>
    Effect.gen(function* () {
      const { jobs } = yield* readSyncWorkflow();
      const script = stepScript(jobs.push.steps, 'bundle');

      const fileSystem = yield* FileSystem.FileSystem;
      const fixture = yield* prepareRepositories();
      const directory = fixture.repositoryDirectory;
      const work = yield* fileSystem.makeTempDirectoryScoped();

      if (sibling) {
        yield* git(directory, ['reset', '--quiet', '--hard', fixture.ancestor]);
      }

      if (extraCommit) {
        yield* commitSync(directory, 1);
      }

      const tip = yield* commitSync(directory, 2);
      const expectedCommit = correctReport ? tip : fixture.base;

      yield* bundleArchive(directory, work, fixture.base);

      const result = yield* checkArchive(script, fixture.root, work, {
        ...fixture.environment,
        EXPECTED_COMMIT: expectedCommit,
      });

      expect(result, `${syncWorkflowPath}: jobs.push.steps.bundle`).toEqual({
        exitCode: 1,
        output: '',
      });
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

const pushSync = (
  script: string,
  fixture: Effect.Success<ReturnType<typeof prepareRepositories>>,
  tip: string,
) =>
  runScript(fixture.root, script, {
    ...fixture.environment,
    WORK: fixture.repositoryDirectory,
    GH_TOKEN: 'app-token',
    APP_SLUG: 'stomme',
    TIP: tip,
  });

it.effect(
  'pushes the verified tree as one App-authored commit on the triggering tip',
  () =>
    Effect.gen(function* () {
      const { jobs } = yield* readSyncWorkflow();
      const script = stepScript(jobs.push.steps, 'Push the sync');

      const fixture = yield* prepareRepositories();
      const directory = fixture.repositoryDirectory;
      const tip = yield* commitSync(directory, 1);
      const pushed = yield* pushSync(script, fixture, tip);
      const remoteTip = yield* git(fixture.remote, ['rev-parse', updateBranch]);
      const parent = yield* git(fixture.remote, ['rev-parse', `${remoteTip}^`]);
      const tree = yield* git(fixture.remote, ['rev-parse', `${remoteTip}^{tree}`]);
      const expectedTree = yield* git(directory, ['rev-parse', `${tip}^{tree}`]);
      const author = yield* git(fixture.remote, ['log', '-1', '--format=%ae', remoteTip]);
      const message = yield* git(fixture.remote, ['log', '-1', '--format=%B', remoteTip]);
      const expectedMessage = yield* git(directory, ['log', '-1', '--format=%B', tip]);

      const result = {
        exitCode: pushed.exitCode,
        remoteTip,
        tip,
        parent,
        base: fixture.base,
        tree,
        expectedTree,
        author,
        message,
        expectedMessage,
      };

      expect(result.exitCode, syncWorkflowPath).toBe(0);
      expect(result.remoteTip, updateBranch).not.toBe(result.tip);
      expect(result.parent, updateBranch).toBe(result.base);
      expect(result.tree, updateBranch).toBe(result.expectedTree);
      expect(result.author, updateBranch).toBe('42+stomme[bot]@users.noreply.github.com');
      expect(result.message, updateBranch).toBe(result.expectedMessage);
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect.each(['advanced', 'rewound'])(
  'refuses to push when the remote branch has %s',
  (movement) =>
    Effect.gen(function* () {
      const { jobs } = yield* readSyncWorkflow();
      const script = stepScript(jobs.push.steps, 'Push the sync');

      const fixture = yield* prepareRepositories();
      const directory = fixture.repositoryDirectory;
      const tip = yield* commitSync(directory, 1);

      const movedTo = movement === 'advanced' ? yield* commitSync(directory, 2) : fixture.ancestor;

      yield* git(directory, [
        'push',
        '--quiet',
        '--force',
        fixture.remote,
        `${movedTo}:${updateBranch}`,
      ]);

      const pushed = yield* pushSync(script, fixture, tip);
      const remoteTip = yield* git(fixture.remote, ['rev-parse', updateBranch]);

      const result = { exitCode: pushed.exitCode, remoteTip, movedTo };

      expect(result.exitCode, syncWorkflowPath).toBe(1);
      expect(result.remoteTip, updateBranch).toBe(result.movedTo);
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);
