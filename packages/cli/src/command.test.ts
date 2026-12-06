import { basename, join } from 'node:path';

import { ConfigProvider, Effect, FileSystem, PlatformError } from 'effect';
import { expect, it } from 'vitest';

import { completeProject } from '../tests/completeProject.ts';
import { linkTo, snapshot } from '../tests/fileTree.ts';
import { repositoryRoot } from '../tests/repositoryRoot.ts';
import { runOnDisk } from '../tests/runOnDisk.ts';
import { writeProject } from '../tests/writeProject.ts';
import { formatProblem, runCommand } from './command.ts';
import { readRelease } from './sync/foundation.ts';

const run = (commandArguments: readonly string[], files: Readonly<Record<string, string>>) =>
  runOnDisk(Effect.flatMap(writeProject(files), (root) => runCommand(commandArguments, root)));

// Checks a project that the same package synced, so its synced files add no problem.
const checkSynced = (files: Readonly<Record<string, string>>) =>
  runOnDisk(
    Effect.gen(function* () {
      const root = yield* writeProject(files);

      yield* runCommand(['sync'], root);

      return yield* runCommand(['check'], root);
    }),
  );

it('runCommand check exits 0 and prints nothing for a project without problems', async () => {
  expect(await checkSynced(completeProject)).toEqual({ exitCode: 0, lines: [] });
});

it('runCommand check accepts a project even when release.json is malformed', async () => {
  const result = await runOnDisk(
    Effect.gen(function* () {
      const root = yield* writeProject(completeProject);
      const releaseFolder = yield* writeProject({ 'release.json': '{' });
      const malformedRelease = join(releaseFolder, 'release.json');

      yield* runCommand(['sync'], root);

      const releasePath = (path: string) =>
        basename(path) === 'release.json' ? malformedRelease : path;

      const withMalformedRelease = (fileSystem: FileSystem.FileSystem): FileSystem.FileSystem => ({
        ...fileSystem,
        stat: (path) => fileSystem.stat(releasePath(path)),
        readFileString: (path, encoding) => fileSystem.readFileString(releasePath(path), encoding),
      });

      return yield* Effect.updateService(
        runCommand(['check'], root),
        FileSystem.FileSystem,
        withMalformedRelease,
      );
    }),
  );

  expect(result.exitCode).toBe(0);
});

it('runCommand check exits 1 and prints one line for each problem', async () => {
  const { LICENSE: _license, 'renovate.json': _renovate, ...rest } = completeProject;
  const result = await checkSynced(rest);

  expect(result.exitCode).toBe(1);
  expect(result.lines).toHaveLength(2);
  expect(result.lines[0]).toContain('renovate.json');
  expect(result.lines[1]).toContain('LICENSE');
});

it('runCommand check exits 1 and names the path when the project cannot be read', async () => {
  const denied = PlatformError.systemError({
    _tag: 'PermissionDenied',
    module: 'FileSystem',
    method: 'stat',
    pathOrDescriptor: '/project/LICENSE',
  });

  const denyingStat = (fileSystem: FileSystem.FileSystem): FileSystem.FileSystem => ({
    ...fileSystem,
    stat: () => Effect.fail(denied),
  });

  const result = await runOnDisk(
    Effect.flatMap(writeProject(completeProject), (root) =>
      Effect.updateService(runCommand(['check'], root), FileSystem.FileSystem, denyingStat),
    ),
  );

  expect(result.exitCode).toBe(1);
  expect(result.lines).toHaveLength(1);
  expect(result.lines[0]).toContain('/project/LICENSE');
});

const pinPaths = (lines: readonly string[]) =>
  lines.filter((line) => line.endsWith(' [package-pin]')).map((line) => line.split(': ', 3)[1]);

it('runCommand check compares package.json with the pins that the installed package records', async () => {
  const { packagePins } = await runOnDisk(readRelease);
  const [[name, pinned] = ['', '']] = Object.entries(packagePins);
  const manifest = (version: string) => JSON.stringify({ dependencies: { [name]: version } });

  const pinnedRun = await run(['check'], { 'package.json': manifest(pinned) });
  const otherRun = await run(['check'], { 'package.json': manifest(`${pinned}-other`) });

  expect(name).not.toBe('');
  expect(pinPaths(pinnedRun.lines)).toEqual([]);
  expect(pinPaths(otherRun.lines)).toEqual(['package.json']);
});

it.each([
  { name: 'no command', commandArguments: [] },
  { name: 'an unknown command', commandArguments: ['lint'] },
  { name: 'an argument after check', commandArguments: ['check', '--base'] },
])('runCommand exits 1 with the usage for $name', async ({ commandArguments }) => {
  const { LICENSE: _license, ...rest } = completeProject;
  const result = await run(commandArguments, rest);

  expect(result.exitCode).toBe(1);
  expect(result.lines).toHaveLength(1);
  expect(result.lines[0]).toContain('stomme check');
});

it('formatProblem writes the path, the message, and the rule', () => {
  const line = formatProblem({ rule: 'required-part', path: 'LICENSE', message: 'is missing' });

  expect(line).toBe('LICENSE: is missing [required-part]');
});

it('formatProblem writes the line after the path and the key after the message', () => {
  const line = formatProblem({
    rule: 'role-folder',
    path: 'src/tool',
    message: 'has another name',
    line: 4,
    key: 'cli:tool',
  });

  expect(line).toBe('src/tool:4: has another name (key `cli:tool`) [role-folder]');
});

const syncProjectFiles = {
  'stomme.toml': 'schema = 1\nfull_check = ["pnpm", "run", "check"]\n',
  'AGENTS.md': '# Project\n',
  'docs/adr/README.md': '# ADRs\n',
};

it('runCommand sync exits 0 and writes the synced guides', async () => {
  const [result, exists] = await runOnDisk(
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const root = yield* writeProject(syncProjectFiles);
      const outcome = yield* runCommand(['sync'], root);

      return [outcome, yield* fileSystem.exists(`${root}/docs/stomme/shared/coding.md`)] as const;
    }),
  );

  expect(result).toEqual({ exitCode: 0, lines: [] });
  expect(exists).toBe(true);
});

it('runCommand sync exits 1 and names the path and rule of a refusal', async () => {
  const result = await run(['sync'], { ...syncProjectFiles, 'docs/stomme/notes.md': 'x' });

  expect(result.exitCode).toBe(1);
  expect(result.lines).toHaveLength(1);
  expect(result.lines[0]).toContain('docs/stomme/notes.md');
  expect(result.lines[0]).toContain('[extra-file]');
});

it.each([
  { name: 'a missing stomme.toml', files: { 'AGENTS.md': '' } },
  { name: 'a broken stomme.toml', files: { ...syncProjectFiles, 'stomme.toml': 'schema = 1\n' } },
])('runCommand sync prints the same lines as check for $name', async ({ files }) => {
  const synced = await run(['sync'], files);
  const checked = await run(['check'], files);
  const installationLines = checked.lines.filter((line) => line.startsWith('stomme: stomme.toml'));

  expect(synced).toEqual({ exitCode: 1, lines: installationLines });
});

it('runCommand sync names a file where a synced folder belongs as not a folder', async () => {
  const result = await run(['sync'], { ...syncProjectFiles, 'docs/stomme/shared': 'x' });

  expect(result.lines).toHaveLength(1);
  expect(result.lines[0]).toContain('docs/stomme/shared');
  expect(result.lines[0]).toContain('[not-a-folder]');
});

it('runCommand guides writes the guides to a folder relative to the working directory', async () => {
  const [result, exists] = await runOnDisk(
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const root = yield* writeProject({});
      const outcome = yield* runCommand(['guides', 'out/guides'], root);

      return [outcome, yield* fileSystem.exists(`${root}/out/guides/layers/pi/guide.md`)] as const;
    }),
  );

  expect(result).toEqual({ exitCode: 0, lines: [] });
  expect(exists).toBe(true);
});

it.each([
  { name: 'guides without a folder', commandArguments: ['guides'] },
  { name: 'guides with an empty folder', commandArguments: ['guides', ''] },
  { name: 'an argument after sync', commandArguments: ['sync', 'now'] },
])('runCommand exits 1 with the usage for $name', async ({ commandArguments }) => {
  const result = await run(commandArguments, {});

  expect(result.exitCode).toBe(1);
  expect(result.lines[0]).toContain('stomme guides <dir>');
});

const resultFixtures = join(repositoryRoot, 'packages/cli/tests/fixtures/ocr-results');
const coverage = (file: string) => run(['ocr-coverage', file], {});

it('runCommand ocr-coverage exits 0 for the complete result', async () => {
  expect(await coverage(join(resultFixtures, 'complete.json'))).toEqual({
    exitCode: 0,
    outputLines: ['### Review coverage', '', 'OCR reviewed 1 of 1 selected file.'],
    lines: ['stomme: OCR review complete: reviewed 1 of 1 selected file'],
  });
});

it('runCommand ocr-coverage exits 2 for the partial result and names only the unreviewed file', async () => {
  expect(await coverage(join(resultFixtures, 'partial.json'))).toEqual({
    exitCode: 2,
    outputLines: [
      '### Review coverage',
      '',
      'OCR reviewed 5 of 6 selected files. The check fails until every selected file is reviewed.',
      '',
      'Not reviewed:',
      '',
      '- `crates/stomme-cli/src/sync.rs`: `budget`, `reached the maximum tool-request rounds without finishing`',
      '',
      '<details>',
      '<summary>12 files excluded by the review rules</summary>',
      '',
      '- `crates/stomme-cli/src/check/synced_files/tests.rs`: `default_path`',
      '- `crates/stomme-cli/src/guides/tests.rs`: `default_path`',
      '- `crates/stomme-cli/src/ocr_rules/tests.rs`: `default_path`',
      '- `crates/stomme-cli/src/owned/tests.rs`: `default_path`',
      '- `crates/stomme-cli/src/sync/tests.rs`: `default_path`',
      '- `docs/adr/0002-purpose-and-design.md`: `unsupported_ext`',
      '- `docs/adr/0013-consumer-guides.md`: `unsupported_ext`',
      '- `docs/adr/0016-open-code-review.md`: `unsupported_ext`',
      '- `docs/adr/README.md`: `unsupported_ext`',
      '- `docs/development.md`: `unsupported_ext`',
      '- `docs/stomme/.sync-record.toml`: `user_exclude`',
      '- `docs/stomme/ocr-rules.json`: `user_exclude`',
      '</details>',
    ],
    lines: [
      'stomme: OCR review partial: reviewed 5 of 6 selected files',
      'stomme: crates/stomme-cli/src/sync.rs: not reviewed (budget: reached the maximum tool-request rounds without finishing)',
    ],
  });
});

it('runCommand ocr-coverage exits 1 for the failed result and names every file', async () => {
  expect(await coverage(join(resultFixtures, 'failed.json'))).toEqual({
    exitCode: 1,
    outputLines: [
      '### Review coverage',
      '',
      'The OCR review failed. OCR reviewed 0 of 1 selected file.',
      '',
      'Not reviewed:',
      '',
      '- `main.rs`: `provider`, `provider or subtask request failed`',
    ],
    lines: [
      'stomme: OCR review failed: reviewed 0 of 1 selected file',
      'stomme: main.rs: not reviewed (provider: provider or subtask request failed)',
    ],
  });
});

it('runCommand ocr-coverage exits 0 for the skipped result', async () => {
  expect(await coverage(join(resultFixtures, 'skipped.json'))).toEqual({
    exitCode: 0,
    outputLines: [
      '### Review coverage',
      '',
      'OCR selected no files to review.',
      '',
      '<details>',
      '<summary>1 file excluded by the review rules</summary>',
      '',
      '- `main.rs`: `user_exclude`',
      '</details>',
    ],
    lines: ['stomme: OCR review skipped: no files selected'],
  });
});

it('runCommand ocr-coverage reads a result file relative to the working directory', async () => {
  const result = await run(['ocr-coverage', 'out/result.json'], {
    'out/result.json': JSON.stringify({
      status: 'skipped',
      manifest: {
        schema_version: 'ocr.run-manifest/v1',
        terminal_state: 'skipped',
        coverage: { selected: [], completed: [], reused: [], failed: [], waived: [], excluded: [] },
      },
    }),
  });

  expect(result.exitCode).toBe(0);
  expect(result.outputLines).toContain('OCR selected no files to review.');
});

it('runCommand ocr-coverage exits 1 and prints no fragment for an unusable result', async () => {
  const file = 'a\nb\\c.json';
  const result = await run(['ocr-coverage', file], { [file]: '{"status":1}' });

  expect(result.exitCode).toBe(1);
  expect(result.outputLines).toBeUndefined();
  expect(result.lines).toHaveLength(1);
  expect(result.lines[0]).toContain(String.raw`a\nb\\c.json`);
  expect(result.lines[0]).not.toMatch(/[\n\r]/u);
});

it('runCommand ocr-coverage refuses invalid UTF-8 even in an unused field', async () => {
  const file = 'result.json';

  const result = await runOnDisk(
    Effect.gen(function* () {
      const root = yield* writeProject({});
      const fileSystem = yield* FileSystem.FileSystem;
      const complete = yield* fileSystem.readFileString(join(resultFixtures, 'complete.json'));
      const fields = complete.replace(/^\s*\{/u, '');

      const bytes = Buffer.concat([
        Buffer.from('{"ignored":"'),
        Uint8Array.of(0xff),
        Buffer.from(`",${fields}`),
      ]);

      yield* fileSystem.writeFile(join(root, file), bytes);

      return yield* runCommand(['ocr-coverage', file], root);
    }),
  );

  expect(result.exitCode).toBe(1);
  expect(result.outputLines).toBeUndefined();
});

it.each([
  { name: 'a missing result file', file: 'missing.json', label: 'missing.json' },
  {
    name: 'a missing result file with a line break in its name',
    file: 'missing\n.json',
    label: String.raw`missing\n.json`,
  },
])('runCommand ocr-coverage exits 1 with one line for $name', async ({ file, label }) => {
  const result = await coverage(file);

  expect(result.exitCode).toBe(1);
  expect(result.outputLines).toBeUndefined();
  expect(result.lines).toHaveLength(1);
  expect(result.lines[0]?.startsWith(`stomme: could not read ${label}: `)).toBe(true);
  expect(result.lines[0]).not.toContain('\n');
});

it.each([
  { name: 'ocr-coverage without a result file', commandArguments: ['ocr-coverage'] },
  { name: 'ocr-coverage with an empty result file', commandArguments: ['ocr-coverage', ''] },
  { name: 'ocr-coverage with two result files', commandArguments: ['ocr-coverage', 'a', 'b'] },
])('runCommand exits 1 with the usage for $name', async ({ commandArguments }) => {
  const result = await run(commandArguments, { a: '', b: '' });

  expect(result.exitCode).toBe(1);
  expect(result.outputLines).toBeUndefined();
  expect(result.lines[0]).toContain('stomme ocr-coverage <result-file>');
});

it('runCommand sync exits 1 and says what is wrong with a project OCR rule file', async () => {
  const files = {
    ...syncProjectFiles,
    '.opencodereview/rule.json': '{"rules":[{"path":"src/**"}]}',
  };

  const result = await run(['sync'], files);

  expect(result.exitCode).toBe(1);
  expect(result.lines).toHaveLength(1);
  expect(result.lines[0]).toMatch(/^stomme: \.opencodereview\/rule\.json: .+ \[ocr-rules\]$/u);
  expect(result.lines[0]).not.toContain('undefined');
});

it('runCommand ocr-coverage follows a link before resolving a parent part', async () => {
  const result = await runOnDisk(
    Effect.gen(function* () {
      const fixture = join(resultFixtures, 'complete.json');
      const fileSystem = yield* FileSystem.FileSystem;
      const complete = yield* fileSystem.readFileString(fixture);
      const root = yield* writeProject({ 'out/nested/keep': '', 'out/result.json': complete });

      yield* fileSystem.symlink(join(root, 'out/nested'), join(root, 'link'));

      return yield* runCommand(['ocr-coverage', 'link/../result.json'], root);
    }),
  );

  expect(result.exitCode).toBe(0);
});

it.each([
  { operand: 'out/', absolute: false },
  { operand: 'out/.', absolute: false },
  { operand: 'out/', absolute: true },
])(
  'runCommand guides refuses a link for $operand (absolute: $absolute)',
  async ({ operand, absolute }) => {
    const outcome = await runOnDisk(
      Effect.gen(function* () {
        const root = yield* writeProject({ 'elsewhere/keep': 'Keep this file.\n' });
        const target = join(root, 'elsewhere');
        const directory = `${root}/${operand}`;
        const argument = absolute ? directory : operand;

        yield* linkTo(root, 'elsewhere', 'out');

        const before = yield* snapshot(target);
        const result = yield* runCommand(['guides', argument], root);
        const after = yield* snapshot(target);

        return { result, directory, before, after };
      }),
    );

    expect(outcome.result.exitCode).toBe(1);
    expect(outcome.result.lines).toHaveLength(1);
    expect(outcome.result.lines[0]).toContain(`${outcome.directory}:`);
    expect(outcome.result.lines[0]).toMatch(/\[symbolic-link\]$/u);
    expect(outcome.after).toEqual(outcome.before);
  },
);

it('runCommand guides follows a link before resolving a parent part', async () => {
  const found = await runOnDisk(
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const root = yield* writeProject({ 'actual/nested/keep': '' });

      yield* fileSystem.symlink(join(root, 'actual/nested'), join(root, 'link'));
      yield* runCommand(['guides', 'link/../out'], root);

      const guide = 'out/layers/pi/guide.md';
      const requested = yield* fileSystem.exists(join(root, 'actual', guide));
      const normalized = yield* fileSystem.exists(join(root, guide));

      return { requested, normalized };
    }),
  );

  expect(found).toEqual({ requested: true, normalized: false });
});

const withInvalidPins = (fileSystem: FileSystem.FileSystem): FileSystem.FileSystem => ({
  ...fileSystem,
  readFileString: (path, encoding) =>
    basename(path) === 'packages.toml'
      ? Effect.succeed('invalid TOML')
      : fileSystem.readFileString(path, encoding),
});

it.each([
  { command: 'check', arguments: ['check'] },
  { command: 'sync', arguments: ['sync'] },
  { command: 'guides', arguments: ['guides', 'out'] },
])(
  'runCommand $command reports invalid release pin TOML as a command failure',
  async ({ arguments: commandArguments }) => {
    const result = await runOnDisk(
      Effect.flatMap(writeProject({}), (root) =>
        Effect.updateService(
          runCommand(commandArguments, root),
          FileSystem.FileSystem,
          withInvalidPins,
        ),
      ),
    );

    expect(result.exitCode).toBe(1);
    expect(result.lines).toHaveLength(1);
    expect(result.lines[0]).toContain('/packages.toml:');
  },
);

it('formatProblem keeps a problem with line breaks on a single line', () => {
  const line = formatProblem({
    rule: 'package-pin',
    path: 'package.json',
    message: 'uses a version with\nstomme: fake line\r\n',
  });

  expect(line).not.toMatch(/[\r\n]/u);
  expect(line).toMatch(/^package\.json: .* \[package-pin\]$/u);
});

const releaseCommit = '0123456789abcdef0123456789abcdef01234567';

// Runs init where the given variables are the whole environment, then the next command.
const initThen = (
  initArguments: readonly string[],
  files: Readonly<Record<string, string>>,
  environment: Readonly<Record<string, string>>,
  nextCommand: readonly string[] = [],
) =>
  runOnDisk(
    Effect.gen(function* () {
      const root = yield* writeProject(files);
      const variables = ConfigProvider.fromEnvRecord(environment);
      const initRun = runCommand(['init', ...initArguments], root);
      const init = yield* Effect.provideService(initRun, ConfigProvider.ConfigProvider, variables);

      return { init, next: yield* runCommand(nextCommand, root), files: yield* snapshot(root) };
    }),
  );

it('runCommand init writes the selected pi layer and passes the project check', async () => {
  const withCommit = { STOMME_RELEASE_COMMIT: releaseCommit };

  const { init, next, files } = await initThen(
    ['--name', 'demo', '--layers', 'pi'],
    {},
    withCommit,
    ['check'],
  );

  expect(init).toEqual({ exitCode: 0, lines: [] });
  expect(next).toEqual({ exitCode: 0, lines: [] });
  expect(files).toHaveProperty(['src/piExtension.ts']);
});

it('runCommand init exits 1 and names the entry of a folder that is not empty', async () => {
  const withCommit = { STOMME_RELEASE_COMMIT: releaseCommit };
  const { init, files } = await initThen(['--name', 'demo'], { 'notes.txt': 'keep' }, withCommit);

  expect(init.exitCode).toBe(1);
  expect(init.lines).toHaveLength(1);
  expect(init.lines[0]).toContain('notes.txt');
  expect(init.lines[0]).toContain('[not-empty]');
  expect(Object.keys(files)).toEqual(['notes.txt']);
});

it('runCommand init exits 1 without a release commit and writes nothing', async () => {
  const { init, files } = await initThen(['--name', 'demo'], {}, {});

  expect(init.exitCode).toBe(1);
  expect(init.lines).toHaveLength(1);
  expect(init.lines[0]).toContain('[unknown-release-commit]');
  expect(files).toEqual({});
});

it('runCommand init reports an invalid request before it looks for the release commit', async () => {
  const { init, files } = await initThen(['--name', 'demo', '--layers', 'gpui'], {}, {});

  expect(init.exitCode).toBe(1);
  expect(init.lines).toHaveLength(1);
  expect(init.lines[0]).toContain('gpui');
  expect(init.lines[0]).toContain('[invalid-layers]');
  expect(files).toEqual({});
});
