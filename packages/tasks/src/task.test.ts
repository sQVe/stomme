import { basename, delimiter, dirname, join } from 'node:path';

import { NodeServices } from '@effect/platform-node';
import { afterEach, expect, it, vi } from '@effect/vitest';
import { Effect, FileSystem } from 'effect';

import { writeProject } from '../../cli/tests/writeProject.ts';
import { fakeNpm } from '../tests/fakeNpm.ts';
import { searchPath } from './ocrSmoke/process.ts';
import { writePackedPackages } from './release/packedPackages.ts';
import { renderRuleTable } from './ruleTable.ts';
import { runTask } from './task.ts';

const foundationTable = 'foundation/shared/rules.md';
const syncRecord = 'docs/stomme/.sync-record.toml';

const staleRepository = {
  [foundationTable]: 'stale\n',
  'docs/stomme/shared/rules.md': 'stale\n',
  [syncRecord]: `[files]\n"shared/rules.md" = "${'0'.repeat(64)}"\n`,
};

afterEach(() => {
  vi.unstubAllEnvs();
});

// Runs the task in a repository with the files, then reads the rules table.
const run = Effect.fn('run')(function* (
  taskArguments: readonly string[],
  files: Readonly<Record<string, string>>,
) {
  const fileSystem = yield* FileSystem.FileSystem;
  const root = yield* writeProject(files);
  const result = yield* runTask(taskArguments, root);
  const table = yield* fileSystem.readFileString(join(root, foundationTable));

  return { result, table };
});

it.effect('runTask rules writes the rules table, exits 0, and prints nothing', () =>
  Effect.gen(function* () {
    const { result, table } = yield* run(['rules'], staleRepository);

    expect(result).toEqual({ exitCode: 0, lines: [] });
    expect(table).toBe(renderRuleTable());
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('runTask package-pins writes local package versions into packages.toml', () =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;

    const root = yield* writeProject({
      'packages.toml': '"@sqve/stomme-style" = "5.0.3"\n"@sqve/mutation" = "0.3.0"\n',
      'packages/cli/package.json': '{ "name": "@sqve/stomme", "version": "0.10.0" }\n',
      'packages/style/package.json': '{ "name": "@sqve/stomme-style", "version": "5.1.0" }\n',
    });

    const result = yield* runTask(['package-pins'], root);
    const pins = yield* fileSystem.readFileString(join(root, 'packages.toml'));

    expect(result).toEqual({ exitCode: 0, lines: [] });
    expect(pins).toBe('"@sqve/stomme-style" = "5.1.0"\n"@sqve/mutation" = "0.3.0"\n');
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('runTask package-pins exits 1 and names packages.toml when it is not valid TOML', () =>
  Effect.gen(function* () {
    const root = yield* writeProject({
      'packages.toml': '"unclosed',
      'packages/style/package.json': '{ "name": "@sqve/stomme-style", "version": "5.1.0" }\n',
    });

    const result = yield* runTask(['package-pins'], root);

    expect(result.exitCode).toBe(1);
    expect(result.lines).toHaveLength(1);
    expect(result.lines[0]).toContain('packages.toml');
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('the usage runs every task through pnpm task', () =>
  Effect.gen(function* () {
    const { result } = yield* run(['unknown'], staleRepository);

    const commandLines = (result.lines[0] ?? '')
      .split('\n')
      .filter((line) => line.startsWith('  pnpm '));

    const staleLines = commandLines.filter((line) => !line.startsWith('  pnpm task '));

    expect(commandLines).toHaveLength(7);
    expect(staleLines).toEqual([]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect(
  'runTask rules exits 1 and names the sync record when it has no entry for the table',
  () =>
    Effect.gen(function* () {
      const { result, table } = yield* run(['rules'], {
        ...staleRepository,
        [syncRecord]: '[files]\n',
      });

      expect(result.exitCode).toBe(1);
      expect(result.lines).toHaveLength(1);
      expect(result.lines[0]).toContain(syncRecord);
      expect(table).toBe('stale\n');
    }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('runTask rules exits 1 and names the sync record when it cannot be read', () =>
  Effect.gen(function* () {
    const { [syncRecord]: _removed, ...rest } = staleRepository;
    const { result } = yield* run(['rules'], rest);

    expect(result.exitCode).toBe(1);
    expect(result.lines).toHaveLength(1);
    expect(result.lines[0]).toContain(syncRecord);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect.each([
  { name: 'no task', taskArguments: [] },
  { name: 'an unknown task', taskArguments: ['mutation'] },
  { name: 'an argument after rules', taskArguments: ['rules', '--check'] },
  { name: 'an argument after ocr-smoke', taskArguments: ['ocr-smoke', '--extra'] },
  { name: 'an argument after package-pins', taskArguments: ['package-pins', '--extra'] },
])('runTask exits 1 with the usage and writes nothing for $name', ({ taskArguments }) =>
  Effect.gen(function* () {
    const { result, table } = yield* run(taskArguments, staleRepository);

    expect(result.exitCode).toBe(1);
    expect(result.lines).toHaveLength(1);
    expect(result.lines[0]).toContain('pnpm task rules');
    expect(table).toBe('stale\n');
  }).pipe(Effect.provide(NodeServices.layer)),
);

const commit = '0123456789abcdef0123456789abcdef01234567';
const commitArguments = ['--commit', commit];
const pinCommitArguments = (task: string) => (task === 'release-pin' ? commitArguments : []);

const packages = {
  'packages/cli/package.json': '{ "name": "@sqve/stomme", "version": "1.2.3" }\n',
};

// Runs a release task in a repository with the packages. `{output}` in an argument stands for
// an empty folder, and `{tarballs}` for a folder that lists the tarballs of a release.
const runRelease = Effect.fn('runRelease')(function* (
  taskArguments: readonly string[],
  listed: readonly string[] = [],
  published: readonly string[] = [],
) {
  const fileSystem = yield* FileSystem.FileSystem;
  const root = yield* writeProject(packages);
  const output = yield* writeProject({});
  const tarballs = yield* writeProject({});

  const list = listed.map((name) => ({
    name,
    version: '1.2.3',
    file: `${name}.tgz`,
    publish: true,
  }));

  yield* writePackedPackages(tarballs, list);

  const resolved = taskArguments.map((argument) =>
    argument.replace('{output}', output).replace('{tarballs}', tarballs),
  );

  const npm = yield* fakeNpm(published);
  const toolPath = [dirname(npm), yield* searchPath].join(delimiter);

  vi.stubEnv('PATH', toolPath);

  const result = yield* runTask(resolved, root);

  return {
    result,
    output,
    outputEntries: (yield* fileSystem.readDirectory(output)).toSorted(),
  };
});

it.effect('runTask release-pack packs the release, exits 0 and prints each tarball', () =>
  Effect.gen(function* () {
    const { result, outputEntries } = yield* runRelease([
      'release-pack',
      '--tag',
      'v1.2.3',
      '--commit',
      commit,
      '{output}',
    ]);

    expect(result).toEqual({
      exitCode: 0,
      lines: [],
      outputLines: ['@sqve/stomme 1.2.3: sqve-stomme-1.2.3.tgz'],
    });

    expect(outputEntries).toEqual(['packages.json', 'sqve-stomme-1.2.3.tgz']);
  }).pipe(Effect.provide(NodeServices.layer)),
);

const publishedCli = ['@sqve/stomme@1.2.3'];

it.effect('runTask release-pack packs the CLI even when npm has it', () =>
  Effect.gen(function* () {
    const taskArguments = ['release-pack', '--tag', 'v1.2.3', '--commit', commit, '{output}'];
    const { result, outputEntries } = yield* runRelease(taskArguments, [], publishedCli);

    expect(result.exitCode).toBe(0);
    expect(outputEntries).toEqual(['packages.json', 'sqve-stomme-1.2.3.tgz']);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('runTask release-pack --all packs a version that npm has without a tag', () =>
  Effect.gen(function* () {
    const taskArguments = ['release-pack', '--all', '--commit', commit, '{output}'];
    const { result, outputEntries } = yield* runRelease(taskArguments, [], publishedCli);

    expect(result.exitCode).toBe(0);
    expect(outputEntries).toEqual(['packages.json', 'sqve-stomme-1.2.3.tgz']);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('runTask release-pack --all shows usage and packs nothing when given a tag', () =>
  Effect.gen(function* () {
    const taskArguments = [
      'release-pack',
      '--all',
      '--tag',
      'v1.2.3',
      '--commit',
      commit,
      '{output}',
    ];

    const { result, outputEntries } = yield* runRelease(taskArguments, [], publishedCli);

    expect(result.lines).toEqual([expect.stringContaining('Usage:')]);
    expect(outputEntries).toEqual([]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect.each(['release-pin', 'release-gate'])(
  'runTask %s exits 1 with the usage for `--all`',
  (task) =>
    Effect.gen(function* () {
      const { result } = yield* runRelease([
        task,
        '--all',
        '--tarballs',
        '{tarballs}',
        ...pinCommitArguments(task),
        '{output}',
      ]);

      expect(result.exitCode).toBe(1);
      expect(result.lines).toHaveLength(1);
      expect(result.lines[0]).toContain(`pnpm task ${task}`);
    }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect(
  'runTask release-pack exits 1, names the tag and packs nothing for a tag of another version',
  () =>
    Effect.gen(function* () {
      const { result, outputEntries } = yield* runRelease([
        'release-pack',
        '--tag',
        'v9.9.9',
        '--commit',
        commit,
        '{output}',
      ]);

      expect(result.exitCode).toBe(1);
      expect(result.lines).toHaveLength(1);
      expect(result.lines[0]).toContain('v9.9.9');
      expect(outputEntries).toEqual([]);
    }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect.each(['release-pin', 'release-gate'])(
  'runTask %s exits 1 and reports the failed step on standard output',
  (task) =>
    Effect.gen(function* () {
      const { result, output } = yield* runRelease(
        [task, '--tarballs', '{tarballs}', ...pinCommitArguments(task), '{output}'],
        ['@sqve/stomme-style'],
      );

      expect(result.exitCode).toBe(1);
      expect(result.lines).toEqual([]);

      const heading = `### ${basename(output)}`;

      expect(result.outputLines?.slice(0, 2)).toEqual([heading, 'Failed at candidate']);
    }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect.each(['release-pin', 'release-gate'])(
  'runTask %s exits 1 and names the folder whose list of tarballs cannot be read',
  (task) =>
    Effect.gen(function* () {
      const { result } = yield* runRelease([
        task,
        '--tarballs',
        '{output}',
        ...pinCommitArguments(task),
        '{output}',
      ]);

      expect(result.exitCode).toBe(1);
      expect(result.lines).toHaveLength(1);
      expect(result.lines[0]).toContain('packages.json');
      expect(result.outputLines).toBeUndefined();
    }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('runTask release-gate checks a project without a commit argument', () =>
  Effect.gen(function* () {
    const { result, output } = yield* runRelease(
      ['release-gate', '--tarballs', '{tarballs}', '{output}'],
      ['@sqve/stomme-style'],
    );

    expect(result.outputLines?.slice(0, 2)).toEqual([
      `### ${basename(output)}`,
      'Failed at candidate',
    ]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('runTask release-gate shows usage for a commit argument', () =>
  Effect.gen(function* () {
    const { result } = yield* runRelease([
      'release-gate',
      '--tarballs',
      '{tarballs}',
      '--commit',
      commit,
      '{output}',
    ]);

    expect(result.lines).toEqual([expect.stringContaining('Usage:')]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

const tasksWithCommit = [
  { task: 'release-pack', flag: '--tag', value: 'v1.2.3' },
  { task: 'release-pin', flag: '--tarballs', value: '{tarballs}' },
];

const releaseTasks = [
  ...tasksWithCommit,
  { task: 'release-gate', flag: '--tarballs', value: '{tarballs}' },
];

it.effect.each([
  { name: 'shorter', value: '0123456789abcdef0123456789abcdef0123456' },
  { name: 'longer', value: '0123456789abcdef0123456789abcdef012345678' },
  { name: 'uppercase', value: '0123456789ABCDEF0123456789ABCDEF01234567' },
  { name: 'not hex at the end', value: '0123456789abcdef0123456789abcdef0123456g' },
])('runTask release-pack exits 1 and packs nothing for a commit that is $name', ({ value }) =>
  Effect.gen(function* () {
    const { result, outputEntries } = yield* runRelease([
      'release-pack',
      '--tag',
      'v1.2.3',
      '--commit',
      value,
      '{output}',
    ]);

    expect(result.exitCode).toBe(1);
    expect(result.lines).toHaveLength(1);
    expect(result.lines[0]).toContain('--commit');
    expect(outputEntries).toEqual([]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect.each(tasksWithCommit)(
  'runTask $task exits 1 and names `--commit` for a commit that is not a full commit ID',
  ({ task, flag, value }) =>
    Effect.gen(function* () {
      const { result } = yield* runRelease([task, flag, value, '--commit', 'main', '{output}']);

      expect(result.exitCode).toBe(1);
      expect(result.lines).toHaveLength(1);
      expect(result.lines[0]).toContain('--commit');
      expect(result.outputLines).toBeUndefined();
    }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect.each(releaseTasks)(
  'runTask $task exits 1 and writes nothing for a folder argument that is not valid UTF-8',
  ({ task, flag, value }) =>
    Effect.gen(function* () {
      const flags = task === 'release-gate' ? [] : commitArguments;

      const { result, outputEntries } = yield* runRelease([
        task,
        flag,
        value,
        ...flags,
        '{output}/bad\uFFFDname',
      ]);

      expect(result.exitCode).toBe(1);
      expect(result.lines).toHaveLength(1);
      expect(result.lines[0]).toContain('UTF-8');
      expect(result.outputLines).toBeUndefined();
      expect(outputEntries).toEqual([]);
    }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect.each(['release-pin', 'release-gate'])(
  'runTask %s exits 1 and names `--tarballs` for a tarball folder that is not valid UTF-8',
  (task) =>
    Effect.gen(function* () {
      const { result } = yield* runRelease([
        task,
        '--tarballs',
        '{tarballs}/bad\uFFFDname',
        ...pinCommitArguments(task),
        '{output}',
      ]);

      expect(result.exitCode).toBe(1);
      expect(result.lines).toHaveLength(1);
      expect(result.lines[0]).toContain('--tarballs');
      expect(result.outputLines).toBeUndefined();
    }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect.each(releaseTasks)(
  'runTask $task exits 1 with the usage for a misspelled flag',
  ({ task, flag, value }) =>
    Effect.gen(function* () {
      const flags = task === 'release-gate' ? [] : commitArguments;
      const { result } = yield* runRelease([task, `${flag}-x`, value, ...flags, '{output}']);

      expect(result.exitCode).toBe(1);
      expect(result.lines).toHaveLength(1);
      expect(result.lines[0]).toContain(`pnpm task ${task}`);
    }).pipe(Effect.provide(NodeServices.layer)),
);
