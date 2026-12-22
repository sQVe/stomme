import { basename, join } from 'node:path';

import { NodeServices } from '@effect/platform-node';
import { expect, it } from '@effect/vitest';
import { ConfigProvider, Effect, FileSystem, Layer, PlatformError } from 'effect';

import { completeProject, minimalConfigText } from '../tests/completeProject.ts';
import { linkTo, snapshot } from '../tests/fileTree.ts';
import { commitAll, git, initRepository } from '../tests/gitRepository.ts';
import { repositoryRoot } from '../tests/repositoryRoot.ts';
import { writeProject } from '../tests/writeProject.ts';
import { formatProblem, runCommand } from './command.ts';
import { directoryEntriesLayer } from './init/directoryEntries.ts';
import { layers } from './layer.ts';
import { readRelease } from './sync/foundation.ts';

const services = Layer.merge(NodeServices.layer, directoryEntriesLayer);

const run = (commandArguments: readonly string[], files: Readonly<Record<string, string>>) =>
  Effect.flatMap(writeProject(files), (root) => runCommand(commandArguments, root));

// Checks a project that the same package synced, so its synced files add no problem.
const checkSynced = Effect.fn('checkSynced')(function* (files: Readonly<Record<string, string>>) {
  const root = yield* writeProject(files);

  yield* runCommand(['sync'], root);

  return yield* runCommand(['check'], root);
});

it.effect('runCommand check exits 0 and prints nothing for a project without problems', () =>
  Effect.gen(function* () {
    const result = yield* checkSynced(completeProject);

    expect(result).toEqual({ exitCode: 0, lines: [] });
  }).pipe(Effect.provide(services)),
);

it.effect('runCommand check accepts a private project without a LICENSE', () =>
  Effect.gen(function* () {
    const { LICENSE: _license, ...files } = completeProject;
    const result = yield* checkSynced({ ...files, 'package.json': '{"private":true}' });

    expect(result).toEqual({ exitCode: 0, lines: [] });
  }).pipe(Effect.provide(services)),
);

it.effect('runCommand check accepts a project even when release.json is malformed', () =>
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

    const result = yield* Effect.updateService(
      runCommand(['check'], root),
      FileSystem.FileSystem,
      withMalformedRelease,
    );

    expect(result.exitCode).toBe(0);
  }).pipe(Effect.provide(services)),
);

it.effect('runCommand check exits 1 and prints one line for each problem', () =>
  Effect.gen(function* () {
    const { LICENSE: _license, 'renovate.json': _renovate, ...rest } = completeProject;
    const result = yield* checkSynced(rest);

    expect(result.exitCode).toBe(1);
    expect(result.lines).toHaveLength(2);
    expect(result.lines[0]).toContain('renovate.json');
    expect(result.lines[1]).toContain('LICENSE');
  }).pipe(Effect.provide(services)),
);

it.effect('runCommand check exits 1 and names the path when the project cannot be read', () =>
  Effect.gen(function* () {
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

    const root = yield* writeProject(completeProject);

    const result = yield* Effect.updateService(
      runCommand(['check'], root),
      FileSystem.FileSystem,
      denyingStat,
    );

    expect(result.exitCode).toBe(1);
    expect(result.lines).toHaveLength(1);
    expect(result.lines[0]).toContain('/project/LICENSE');
  }).pipe(Effect.provide(services)),
);

const pinPaths = (lines: readonly string[]) =>
  lines.filter((line) => line.endsWith(' [package-pin]')).map((line) => line.split(': ', 3)[1]);

it.effect(
  'runCommand check compares package.json with the pins that the installed package records',
  () =>
    Effect.gen(function* () {
      const { packagePins } = yield* readRelease;
      const [[name, pinned] = ['', '']] = Object.entries(packagePins);
      const manifest = (version: string) => JSON.stringify({ dependencies: { [name]: version } });

      const pinnedRun = yield* run(['check'], { 'package.json': manifest(pinned) });
      const otherRun = yield* run(['check'], { 'package.json': manifest(`${pinned}-other`) });

      expect(name).not.toBe('');
      expect(pinPaths(pinnedRun.lines)).toEqual([]);
      expect(pinPaths(otherRun.lines)).toEqual(['package.json']);
    }).pipe(Effect.provide(services)),
);

it.effect(
  'runCommand check reports a drifted vite-plus version and sync pins it when declared',
  () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const { packagePins } = yield* readRelease;
      const pinnedVitePlus = packagePins['vite-plus'];

      const manifest = JSON.stringify({
        devDependencies: { 'vite-plus': `${pinnedVitePlus}-other` },
      });

      const root = yield* writeProject({ ...completeProject, 'package.json': `${manifest}\n` });

      const before = yield* runCommand(['check'], root);
      const synced = yield* runCommand(['sync'], root);
      const after = yield* runCommand(['check'], root);
      const updated = yield* fileSystem.readFileString(join(root, 'package.json'));

      expect(pinnedVitePlus).toBeDefined();
      expect(pinPaths(before.lines)).toEqual(['package.json']);
      expect(synced).toEqual({ exitCode: 0, lines: [] });
      expect(after).toEqual({ exitCode: 0, lines: [] });
      expect(JSON.parse(updated)).toEqual({ devDependencies: { 'vite-plus': pinnedVitePlus } });
    }).pipe(Effect.provide(services)),
);

it.effect.each([
  { name: 'no command', commandArguments: [] },
  { name: 'an unknown command', commandArguments: ['lint'] },
  { name: 'a --base without a ref after check', commandArguments: ['check', '--base'] },
  { name: 'an empty --base ref after check', commandArguments: ['check', '--base', ''] },
  { name: 'an unknown argument after check', commandArguments: ['check', '--json'] },
  { name: 'two refs after check', commandArguments: ['check', '--base', 'a', 'b'] },
  { name: 'a flag as the --base ref', commandArguments: ['check', '--base', '--json'] },
  { name: 'an unknown argument after signals', commandArguments: ['signals', '--xml'] },
])('runCommand exits 1 with the usage for $name', ({ commandArguments }) =>
  Effect.gen(function* () {
    const { LICENSE: _license, ...rest } = completeProject;
    const result = yield* run(commandArguments, rest);

    expect(result.exitCode).toBe(1);
    expect(result.lines).toHaveLength(1);
    expect(result.lines[0]).toContain('stomme check');
  }).pipe(Effect.provide(services)),
);

const tarballFamily = {
  'src/github/tarball.ts': '',
  'src/github/tarballBlocks.ts': '',
  'src/github/tarballDownload.ts': '',
  'src/github/tarballHeader.ts': '',
};

it.effect('runCommand signals --json prints each noun family and exits 0 without stomme.toml', () =>
  Effect.gen(function* () {
    const result = yield* run(['signals', '--json'], tarballFamily);
    const output: unknown = JSON.parse((result.outputLines ?? []).join('\n'));

    expect(result.exitCode).toBe(0);

    expect(output).toEqual({
      signals: [
        {
          signal: 'noun-family',
          folder: 'src/github',
          noun: 'tarball',
          files: Object.keys(tarballFamily),
        },
      ],
    });
  }).pipe(Effect.provide(services)),
);

it.effect('runCommand signals prints one line for each noun family and exits 0', () =>
  Effect.gen(function* () {
    const result = yield* run(['signals'], { ...tarballFamily, 'src/other.ts': '' });

    expect(result).toEqual({
      exitCode: 0,
      lines: [],
      outputLines: [
        'src/github: 4 files share the noun `tarball`: tarball.ts, tarballBlocks.ts, tarballDownload.ts, tarballHeader.ts [noun-family]',
      ],
    });
  }).pipe(Effect.provide(services)),
);

it.effect('runCommand signals names each file of a family at the project root', () =>
  Effect.gen(function* () {
    const rootPaths = Object.keys(tarballFamily).map((path) => path.replace('src/github/', ''));
    const atRoot = Object.fromEntries(rootPaths.map((path) => [path, '']));

    const result = yield* run(['signals'], atRoot);

    expect(result.outputLines?.[0]).toContain(': tarball.ts, tarballBlocks.ts,');
  }).pipe(Effect.provide(services)),
);

it.effect('runCommand signals prints nothing for a project without signals', () =>
  Effect.gen(function* () {
    const result = yield* run(['signals'], { 'src/report.ts': '' });

    expect(result).toEqual({ exitCode: 0, lines: [], outputLines: [] });
  }).pipe(Effect.provide(services)),
);

it('formatProblem writes the path, the message, and the rule', () => {
  const line = formatProblem({ rule: 'required-part', path: 'LICENSE', message: 'is missing' });

  expect(line).toBe('LICENSE: is missing [required-part]');
});

it('formatProblem writes the line after the path and the key after the message', () => {
  const line = formatProblem({
    rule: 'role-path',
    path: 'src/tool',
    message: 'has another name',
    line: 4,
    key: 'cli:tool',
  });

  expect(line).toBe('src/tool:4: has another name (key `cli:tool`) [role-path]');
});

const syncProjectFiles = {
  'stomme.toml': 'schema = 1\nfull_check = ["pnpm", "run", "check"]\n',
  'AGENTS.md': '# Project\n',
  'docs/adr/README.md': '# ADRs\n',
};

it.effect('runCommand sync exits 0 and writes the synced guides', () =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const root = yield* writeProject(syncProjectFiles);
    const result = yield* runCommand(['sync'], root);
    const exists = yield* fileSystem.exists(`${root}/docs/stomme/shared/coding.md`);

    expect(result).toEqual({ exitCode: 0, lines: [] });
    expect(exists).toBe(true);
  }).pipe(Effect.provide(services)),
);

it.effect('runCommand sync exits 1 and names the path and rule of a refusal', () =>
  Effect.gen(function* () {
    const result = yield* run(['sync'], { ...syncProjectFiles, 'docs/stomme/notes.md': 'x' });

    expect(result.exitCode).toBe(1);
    expect(result.lines).toHaveLength(1);
    expect(result.lines[0]).toContain('docs/stomme/notes.md');
    expect(result.lines[0]).toContain('[extra-file]');
  }).pipe(Effect.provide(services)),
);

it.effect.each([
  { name: 'a missing stomme.toml', files: { 'AGENTS.md': '' } },
  { name: 'a broken stomme.toml', files: { ...syncProjectFiles, 'stomme.toml': 'schema = 1\n' } },
])('runCommand sync prints the same lines as check for $name', ({ files }) =>
  Effect.gen(function* () {
    const synced = yield* run(['sync'], files);
    const checked = yield* run(['check'], files);

    const installationLines = checked.lines.filter((line) =>
      line.startsWith('stomme: stomme.toml'),
    );

    expect(synced).toEqual({ exitCode: 1, lines: installationLines });
  }).pipe(Effect.provide(services)),
);

it.effect('runCommand sync names a file where a synced folder belongs as not a folder', () =>
  Effect.gen(function* () {
    const result = yield* run(['sync'], { ...syncProjectFiles, 'docs/stomme/shared': 'x' });

    expect(result.lines).toHaveLength(1);
    expect(result.lines[0]).toContain('docs/stomme/shared');
    expect(result.lines[0]).toContain('[not-a-folder]');
  }).pipe(Effect.provide(services)),
);

it.effect('runCommand guides writes the guides to a folder relative to the working directory', () =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const root = yield* writeProject({});
    const result = yield* runCommand(['guides', 'out/guides'], root);
    const exists = yield* fileSystem.exists(`${root}/out/guides/layers/react/guide.md`);

    expect(result).toEqual({ exitCode: 0, lines: [] });
    expect(exists).toBe(true);
  }).pipe(Effect.provide(services)),
);

it.effect(
  'runCommand guides refuses docs/stomme in a synced project and leaves check passing',
  () =>
    Effect.gen(function* () {
      const root = yield* writeProject(completeProject);

      yield* runCommand(['sync'], root);

      const before = yield* snapshot(join(root, 'docs/stomme'));
      const refused = yield* runCommand(['guides', 'docs/stomme'], root);
      const after = yield* snapshot(join(root, 'docs/stomme'));
      const checked = yield* runCommand(['check'], root);

      expect(refused.exitCode).toBe(1);
      expect(refused.lines).toHaveLength(1);
      expect(refused.lines[0]).toContain('stomme sync');
      expect(refused.lines[0]).toMatch(/\[project-synced-folder\]$/u);
      expect(after).toEqual(before);
      expect(checked).toEqual({ exitCode: 0, lines: [] });
    }).pipe(Effect.provide(services)),
);

it.effect(
  'runCommand sync advises removing only the edited managed block in AGENTS.md and recovers without losing other text',
  () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;

      const root = yield* writeProject({
        ...completeProject,
        'AGENTS.md': '# Project\n\nKeep this note.\n',
      });

      yield* runCommand(['sync'], root);

      const agentsPath = join(root, 'AGENTS.md');
      const syncedAgents = yield* fileSystem.readFileString(agentsPath);
      const editedAgents = syncedAgents.replace('## Shared rules', '## Edited rules');

      yield* fileSystem.writeFileString(agentsPath, editedAgents);

      const blockRefusal = yield* runCommand(['sync'], root);

      const withoutBlock = editedAgents.replace(
        /<!-- stomme:start -->[\s\S]*?<!-- stomme:end -->\n?/u,
        '',
      );

      yield* fileSystem.writeFileString(agentsPath, withoutBlock);

      const recovered = yield* runCommand(['sync'], root);
      const checked = yield* runCommand(['check'], root);
      const finalAgents = yield* fileSystem.readFileString(agentsPath);

      expect(blockRefusal.exitCode).toBe(1);

      expect(blockRefusal.lines).toEqual([
        'stomme: AGENTS.md: has a managed block that differs from the synced text; undo the edit or remove only the marked block, then run `stomme sync` again [edited-block]',
      ]);

      expect(recovered).toEqual({ exitCode: 0, lines: [] });
      expect(checked).toEqual({ exitCode: 0, lines: [] });
      expect(finalAgents).toContain('# Project\n\nKeep this note.\n');
    }).pipe(Effect.provide(services)),
);

it.effect('runCommand sync keeps the whole-file refusal message for an edited synced file', () =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const root = yield* writeProject(completeProject);

    yield* runCommand(['sync'], root);

    const codingPath = join(root, 'docs/stomme/shared/coding.md');

    yield* fileSystem.writeFileString(codingPath, 'edited\n');

    const fileRefusal = yield* runCommand(['sync'], root);

    expect(fileRefusal.exitCode).toBe(1);

    expect(fileRefusal.lines).toEqual([
      'stomme: docs/stomme/shared/coding.md: differs from the synced text; undo the edit or remove the file [edited]',
    ]);
  }).pipe(Effect.provide(services)),
);

it.effect.each([
  { name: 'guides without a folder', commandArguments: ['guides'] },
  { name: 'guides with an empty folder', commandArguments: ['guides', ''] },
  { name: 'an argument after sync', commandArguments: ['sync', 'now'] },
])('runCommand exits 1 with the usage for $name', ({ commandArguments }) =>
  Effect.gen(function* () {
    const result = yield* run(commandArguments, {});

    expect(result.exitCode).toBe(1);
    expect(result.lines[0]).toContain('stomme guides <dir>');
  }).pipe(Effect.provide(services)),
);

const resultFixtures = join(repositoryRoot, 'packages/cli/tests/fixtures/ocr-results');
const coverage = (file: string) => run(['ocr-coverage', file], {});

it.effect('runCommand ocr-coverage exits 0 for the complete result', () =>
  Effect.gen(function* () {
    const result = yield* coverage(join(resultFixtures, 'complete.json'));

    expect(result).toEqual({
      exitCode: 0,
      outputLines: ['### Review coverage', '', 'OCR reviewed 1 of 1 selected file.'],
      lines: ['stomme: OCR review complete: reviewed 1 of 1 selected file'],
    });
  }).pipe(Effect.provide(services)),
);

it.effect(
  'runCommand ocr-coverage exits 2 for the partial result and names only the unreviewed file',
  () =>
    Effect.gen(function* () {
      const result = yield* coverage(join(resultFixtures, 'partial.json'));

      expect(result).toEqual({
        exitCode: 2,
        outputLines: [
          '### Review coverage',
          '',
          'OCR reviewed 5 of 6 selected files. The check fails until every selected file is reviewed.',
          '',
          'Not reviewed:',
          '',
          '- `packages/cli/src/sync.ts`: `budget`, `reached the maximum tool-request rounds without finishing`',
          '',
          '<details>',
          '<summary>12 files excluded by the review rules</summary>',
          '',
          '- `docs/adr/0002-purpose-and-design.md`: `unsupported_ext`',
          '- `docs/adr/0013-consumer-guides.md`: `unsupported_ext`',
          '- `docs/adr/0016-open-code-review.md`: `unsupported_ext`',
          '- `docs/adr/README.md`: `unsupported_ext`',
          '- `docs/development.md`: `unsupported_ext`',
          '- `docs/stomme/.sync-record.toml`: `user_exclude`',
          '- `docs/stomme/ocr-rules.json`: `user_exclude`',
          '- `packages/cli/src/check/syncedFiles.test.ts`: `default_path`',
          '- `packages/cli/src/guides.test.ts`: `default_path`',
          '- `packages/cli/src/ocrRules.test.ts`: `default_path`',
          '- `packages/cli/src/owned.test.ts`: `default_path`',
          '- `packages/cli/src/sync.test.ts`: `default_path`',
          '</details>',
        ],
        lines: [
          'stomme: OCR review partial: reviewed 5 of 6 selected files',
          'stomme: packages/cli/src/sync.ts: not reviewed (budget: reached the maximum tool-request rounds without finishing)',
        ],
      });
    }).pipe(Effect.provide(services)),
);

it.effect('runCommand ocr-coverage exits 1 for the failed result and names every file', () =>
  Effect.gen(function* () {
    const result = yield* coverage(join(resultFixtures, 'failed.json'));

    expect(result).toEqual({
      exitCode: 1,
      outputLines: [
        '### Review coverage',
        '',
        'The OCR review failed. OCR reviewed 0 of 1 selected file.',
        '',
        'Not reviewed:',
        '',
        '- `main.ts`: `provider`, `provider or subtask request failed`',
      ],
      lines: [
        'stomme: OCR review failed: reviewed 0 of 1 selected file',
        'stomme: main.ts: not reviewed (provider: provider or subtask request failed)',
      ],
    });
  }).pipe(Effect.provide(services)),
);

it.effect('runCommand ocr-coverage exits 0 for the skipped result', () =>
  Effect.gen(function* () {
    const result = yield* coverage(join(resultFixtures, 'skipped.json'));

    expect(result).toEqual({
      exitCode: 0,
      outputLines: [
        '### Review coverage',
        '',
        'OCR selected no files to review.',
        '',
        '<details>',
        '<summary>1 file excluded by the review rules</summary>',
        '',
        '- `main.ts`: `user_exclude`',
        '</details>',
      ],
      lines: ['stomme: OCR review skipped: no files selected'],
    });
  }).pipe(Effect.provide(services)),
);

it.effect('runCommand ocr-coverage reads a result file relative to the working directory', () =>
  Effect.gen(function* () {
    const result = yield* run(['ocr-coverage', 'out/result.json'], {
      'out/result.json': JSON.stringify({
        status: 'skipped',
        manifest: {
          schema_version: 'ocr.run-manifest/v1',
          terminal_state: 'skipped',
          coverage: {
            selected: [],
            completed: [],
            reused: [],
            failed: [],
            waived: [],
            excluded: [],
          },
        },
      }),
    });

    expect(result.exitCode).toBe(0);
    expect(result.outputLines).toContain('OCR selected no files to review.');
  }).pipe(Effect.provide(services)),
);

it.effect('runCommand ocr-coverage exits 1 and prints no fragment for an unusable result', () =>
  Effect.gen(function* () {
    const file = 'a\nb\\c.json';
    const result = yield* run(['ocr-coverage', file], { [file]: '{"status":1}' });

    expect(result.exitCode).toBe(1);
    expect(result.outputLines).toBeUndefined();
    expect(result.lines).toHaveLength(1);
    expect(result.lines[0]).toContain(String.raw`a\nb\\c.json`);
    expect(result.lines[0]).not.toMatch(/[\n\r]/u);
  }).pipe(Effect.provide(services)),
);

it.effect('runCommand ocr-coverage refuses invalid UTF-8 even in an unused field', () =>
  Effect.gen(function* () {
    const file = 'result.json';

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

    const result = yield* runCommand(['ocr-coverage', file], root);

    expect(result.exitCode).toBe(1);
    expect(result.outputLines).toBeUndefined();
  }).pipe(Effect.provide(services)),
);

it.effect.each([
  { name: 'a missing result file', file: 'missing.json', label: 'missing.json' },
  {
    name: 'a missing result file with a line break in its name',
    file: 'missing\n.json',
    label: String.raw`missing\n.json`,
  },
])('runCommand ocr-coverage exits 1 with one line for $name', ({ file, label }) =>
  Effect.gen(function* () {
    const result = yield* coverage(file);

    expect(result.exitCode).toBe(1);
    expect(result.outputLines).toBeUndefined();
    expect(result.lines).toHaveLength(1);
    expect(result.lines[0]?.startsWith(`stomme: could not read ${label}: `)).toBe(true);
    expect(result.lines[0]).not.toContain('\n');
  }).pipe(Effect.provide(services)),
);

it.effect.each([
  { name: 'ocr-coverage without a result file', commandArguments: ['ocr-coverage'] },
  { name: 'ocr-coverage with an empty result file', commandArguments: ['ocr-coverage', ''] },
  { name: 'ocr-coverage with two result files', commandArguments: ['ocr-coverage', 'a', 'b'] },
])('runCommand exits 1 with the usage for $name', ({ commandArguments }) =>
  Effect.gen(function* () {
    const result = yield* run(commandArguments, { a: '', b: '' });

    expect(result.exitCode).toBe(1);
    expect(result.outputLines).toBeUndefined();
    expect(result.lines[0]).toContain('stomme ocr-coverage <result-file>');
  }).pipe(Effect.provide(services)),
);

it.effect('runCommand sync exits 1 and says what is wrong with a project OCR rule file', () =>
  Effect.gen(function* () {
    const files = {
      ...syncProjectFiles,
      '.opencodereview/rule.json': '{"rules":[{"path":"src/**"}]}',
    };

    const result = yield* run(['sync'], files);

    expect(result.exitCode).toBe(1);
    expect(result.lines).toHaveLength(1);
    expect(result.lines[0]).toMatch(/^stomme: \.opencodereview\/rule\.json: .+ \[ocr-rules\]$/u);
    expect(result.lines[0]).not.toContain('undefined');
  }).pipe(Effect.provide(services)),
);

it.effect('runCommand ocr-coverage follows a link before resolving a parent part', () =>
  Effect.gen(function* () {
    const fixture = join(resultFixtures, 'complete.json');
    const fileSystem = yield* FileSystem.FileSystem;
    const complete = yield* fileSystem.readFileString(fixture);
    const root = yield* writeProject({ 'out/nested/keep': '', 'out/result.json': complete });

    yield* fileSystem.symlink(join(root, 'out/nested'), join(root, 'link'));

    const result = yield* runCommand(['ocr-coverage', 'link/../result.json'], root);

    expect(result.exitCode).toBe(0);
  }).pipe(Effect.provide(services)),
);

it.effect.each([
  { operand: 'out/', absolute: false },
  { operand: 'out/.', absolute: false },
  { operand: 'out/', absolute: true },
])('runCommand guides refuses a link for $operand (absolute: $absolute)', ({ operand, absolute }) =>
  Effect.gen(function* () {
    const root = yield* writeProject({ 'elsewhere/keep': 'Keep this file.\n' });
    const target = join(root, 'elsewhere');
    const directory = `${root}/${operand}`;
    const argument = absolute ? directory : operand;

    yield* linkTo(root, 'elsewhere', 'out');

    const before = yield* snapshot(target);
    const result = yield* runCommand(['guides', argument], root);
    const after = yield* snapshot(target);

    const outcome = { result, directory, before, after };

    expect(outcome.result.exitCode).toBe(1);
    expect(outcome.result.lines).toHaveLength(1);
    expect(outcome.result.lines[0]).toContain(`${outcome.directory}:`);
    expect(outcome.result.lines[0]).toMatch(/\[symbolic-link\]$/u);
    expect(outcome.after).toEqual(outcome.before);
  }).pipe(Effect.provide(services)),
);

it.effect('runCommand guides follows a link before resolving a parent part', () =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const root = yield* writeProject({ 'actual/nested/keep': '' });

    yield* fileSystem.symlink(join(root, 'actual/nested'), join(root, 'link'));
    yield* runCommand(['guides', 'link/../out'], root);

    const guide = 'out/layers/react/guide.md';
    const requested = yield* fileSystem.exists(join(root, 'actual', guide));
    const normalized = yield* fileSystem.exists(join(root, guide));

    const found = { requested, normalized };

    expect(found).toEqual({ requested: true, normalized: false });
  }).pipe(Effect.provide(services)),
);

const withInvalidPins = (fileSystem: FileSystem.FileSystem): FileSystem.FileSystem => ({
  ...fileSystem,
  readFileString: (path, encoding) =>
    basename(path) === 'packages.toml'
      ? Effect.succeed('invalid TOML')
      : fileSystem.readFileString(path, encoding),
});

it.effect.each([
  { command: 'check', arguments: ['check'] },
  { command: 'sync', arguments: ['sync'] },
  { command: 'guides', arguments: ['guides', 'out'] },
])(
  'runCommand $command reports invalid release pin TOML as a command failure',
  ({ arguments: commandArguments }) =>
    Effect.gen(function* () {
      const result = yield* Effect.flatMap(writeProject({}), (root) =>
        Effect.updateService(
          runCommand(commandArguments, root),
          FileSystem.FileSystem,
          withInvalidPins,
        ),
      );

      expect(result.exitCode).toBe(1);
      expect(result.lines).toHaveLength(1);
      expect(result.lines[0]).toContain('/packages.toml:');
    }).pipe(Effect.provide(services)),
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
const initThen = Effect.fn('initThen')(function* (
  initArguments: readonly string[],
  files: Readonly<Record<string, string>>,
  environment: Readonly<Record<string, string>>,
  nextCommand: readonly string[] = [],
) {
  const root = yield* writeProject(files);
  const variables = ConfigProvider.fromEnvRecord(environment);
  const initRun = runCommand(['init', ...initArguments], root);
  const init = yield* Effect.provideService(initRun, ConfigProvider.ConfigProvider, variables);

  return { init, next: yield* runCommand(nextCommand, root), files: yield* snapshot(root) };
});

it.effect('runCommand init writes the selected react layer and passes the project check', () =>
  Effect.gen(function* () {
    const withCommit = { STOMME_RELEASE_COMMIT: releaseCommit };

    const { init, next, files } = yield* initThen(
      ['--name', 'demo', '--layers', 'react'],
      {},
      withCommit,
      ['check'],
    );

    expect(init).toEqual({ exitCode: 0, lines: [] });
    expect(next).toEqual({ exitCode: 0, lines: [] });
    expect(files).toHaveProperty(['src/App.tsx']);
  }).pipe(Effect.provide(services)),
);

it.effect('runCommand init exits 1 and names the entry of a folder that is not empty', () =>
  Effect.gen(function* () {
    const withCommit = { STOMME_RELEASE_COMMIT: releaseCommit };

    const { init, files } = yield* initThen(
      ['--name', 'demo'],
      { 'notes.txt': 'keep' },
      withCommit,
    );

    expect(init.exitCode).toBe(1);
    expect(init.lines).toHaveLength(1);
    expect(init.lines[0]).toContain('notes.txt');
    expect(init.lines[0]).toContain('[not-empty]');
    expect(Object.keys(files)).toEqual(['notes.txt']);
  }).pipe(Effect.provide(services)),
);

it.effect('runCommand init exits 1 without a release commit and writes nothing', () =>
  Effect.gen(function* () {
    const { init, files } = yield* initThen(['--name', 'demo'], {}, {});

    expect(init.exitCode).toBe(1);
    expect(init.lines).toHaveLength(1);
    expect(init.lines[0]).toContain('[unknown-release-commit]');
    expect(files).toEqual({});
  }).pipe(Effect.provide(services)),
);

it.effect('runCommand init reports an invalid request before it looks for the release commit', () =>
  Effect.gen(function* () {
    const { init, files } = yield* initThen(['--name', 'demo', '--layers', 'vue'], {}, {});

    expect(init.exitCode).toBe(1);
    expect(init.lines).toHaveLength(1);
    expect(init.lines[0]).toContain('vue');
    expect(init.lines[0]).toContain('[invalid-layers]');
    expect(files).toEqual({});
  }).pipe(Effect.provide(services)),
);

const recordedConfig = `${minimalConfigText}
[[violations]]
path = "stomme.toml"
rule = "module-row-path"
key = "a:src/a.ts"

[modules.a]
path = "src/a.ts"
`;

// A synced project in a repository whose only commit records no violation, with a recorded
// violation in the working tree.
const growingRepository = Effect.fn('growingRepository')(function* () {
  const root = yield* writeProject(completeProject);

  yield* runCommand(['sync'], root);
  yield* initRepository(root);
  const commit = yield* commitAll(root, 'target');
  yield* git(root, ['update-ref', 'refs/remotes/origin/release', commit]);
  yield* git(root, ['update-ref', 'refs/tags/target', commit]);

  const fileSystem = yield* FileSystem.FileSystem;
  yield* fileSystem.writeFileString(join(root, 'stomme.toml'), recordedConfig);

  return root;
});

const growthLines = (lines: readonly string[]) =>
  lines.filter((line) => line.endsWith('[violation-growth]'));

it.effect('runCommand check --base compares the recorded violations with that revision', () =>
  Effect.gen(function* () {
    const root = yield* growingRepository();
    const result = yield* runCommand(['check', '--base', 'target'], root);

    expect(growthLines(result.lines)).toEqual([
      'stomme: stomme.toml: records rule `module-row-path` at `stomme.toml` with key `a:src/a.ts`, which `target` does not record; fix the break instead of recording it [violation-growth]',
    ]);
  }).pipe(Effect.provide(services)),
);

it.effect('runCommand check compares with the branch that GITHUB_BASE_REF names', () =>
  Effect.gen(function* () {
    const root = yield* growingRepository();
    const variables = ConfigProvider.fromEnvRecord({ GITHUB_BASE_REF: 'release' });
    const check = runCommand(['check'], root);
    const result = yield* Effect.provideService(check, ConfigProvider.ConfigProvider, variables);

    expect(growthLines(result.lines)).toEqual([
      'stomme: stomme.toml: records rule `module-row-path` at `stomme.toml` with key `a:src/a.ts`, which `refs/remotes/origin/release` does not record; fix the break instead of recording it [violation-growth]',
    ]);
  }).pipe(Effect.provide(services)),
);

// A synced project whose working tree deletes a test case, skips another and adds a suppression,
// against a target branch at the reference.
const deletingRepository = Effect.fn('deletingRepository')(function* (
  reference = 'refs/remotes/origin/main',
) {
  const fileSystem = yield* FileSystem.FileSystem;

  const root = yield* writeProject({
    ...completeProject,
    'src/a.ts': '',
    'src/b.ts': '',
    'src/a.test.ts': "it('gone', f);\n",
    'src/b.test.ts': "it('kept', f);\n",
    'src/c.ts': 'export const c = 1;\n',
  });

  yield* runCommand(['sync'], root);
  yield* initRepository(root);
  const commit = yield* commitAll(root, 'target');
  yield* git(root, ['update-ref', reference, commit]);
  yield* fileSystem.writeFileString(join(root, 'src/a.test.ts'), '');
  yield* fileSystem.writeFileString(join(root, 'src/b.test.ts'), "it.skip('kept', f);\n");
  yield* fileSystem.writeFileString(join(root, 'src/c.ts'), '// @ts-ignore\nexport const c = 1;\n');

  return root;
});

const markerLines = [
  'stomme: src/b.test.ts:1: adds the test skip `it.skip(`; keep the test running [weakened-test]',
  'stomme: src/c.ts:1: adds the suppression `// @ts-ignore`; fix the finding instead of hiding it [weakened-test]',
];

const weakenedLines = (lines: readonly string[]) =>
  lines.filter((line) => line.endsWith('[weakened-test]'));

const checkDeletion = Effect.fn('checkDeletion')(function* (environment: Record<string, string>) {
  const root = yield* deletingRepository();

  yield* git(root, ['restore', 'src/b.test.ts', 'src/c.ts']);
  yield* git(root, ['add', 'src/a.test.ts']);

  const variables = ConfigProvider.fromEnvRecord(environment);
  const check = runCommand(['check'], root);

  return yield* Effect.provideService(check, ConfigProvider.ConfigProvider, variables);
});

const unreadableLine =
  'stomme: notice: cannot read the pull request event in `GITHUB_EVENT_PATH`, so no label approves a change';

const deletionLine =
  'src/a.test.ts: deletes the test case `gone` declared on line 1 where the change forked from `refs/remotes/origin/main`; keep the case, or label the pull request `stomme:deleted-tests` when its behavior is gone [weakened-test]';

it.effect('runCommand check allows a staged deletion locally with a notice', () =>
  Effect.gen(function* () {
    expect(yield* checkDeletion({})).toEqual({
      exitCode: 0,
      lines: [`stomme: notice: ${deletionLine}`],
    });
  }).pipe(Effect.provide(services)),
);

it.effect('runCommand check requires the deletion label in a pull request', () =>
  Effect.gen(function* () {
    const folder = yield* writeProject({ 'event.json': '{"pull_request":{"labels":[]}}' });

    const result = yield* checkDeletion({
      GITHUB_EVENT_NAME: 'pull_request',
      GITHUB_EVENT_PATH: join(folder, 'event.json'),
    });

    expect(result).toEqual({ exitCode: 1, lines: [`stomme: ${deletionLine}`] });
  }).pipe(Effect.provide(services)),
);

it.effect('runCommand check passes a deletion with the pull request label', () =>
  Effect.gen(function* () {
    const folder = yield* writeProject({
      'event.json': '{"pull_request":{"labels":[{"name":"stomme:deleted-tests"}]}}',
    });

    const result = yield* checkDeletion({
      GITHUB_EVENT_NAME: 'pull_request',
      GITHUB_EVENT_PATH: join(folder, 'event.json'),
    });

    expect(result).toEqual({ exitCode: 0, lines: [] });
  }).pipe(Effect.provide(services)),
);

it.effect('runCommand check fails on a deletion when the pull request payload is malformed', () =>
  Effect.gen(function* () {
    const folder = yield* writeProject({ 'event.json': '{' });

    const result = yield* checkDeletion({
      GITHUB_EVENT_NAME: 'pull_request_target',
      GITHUB_EVENT_PATH: join(folder, 'event.json'),
    });

    expect(result).toEqual({ exitCode: 1, lines: [`stomme: ${deletionLine}`, unreadableLine] });
  }).pipe(Effect.provide(services)),
);

const checkWithEvent = Effect.fn('checkWithEvent')(function* (labels: readonly string[]) {
  const root = yield* deletingRepository();
  const names = labels.map((name) => ({ name }));
  const event = JSON.stringify({ pull_request: { labels: names } });
  const eventFolder = yield* writeProject({ 'event.json': event });

  const variables = ConfigProvider.fromEnvRecord({
    GITHUB_EVENT_PATH: join(eventFolder, 'event.json'),
  });

  const check = runCommand(['check'], root);
  const result = yield* Effect.provideService(check, ConfigProvider.ConfigProvider, variables);

  return weakenedLines(result.lines);
});

it.effect('runCommand check reports a deleted test case in a pull request without the label', () =>
  Effect.gen(function* () {
    expect(yield* checkWithEvent(['bug'])).toEqual([...markerLines, `stomme: ${deletionLine}`]);
  }).pipe(Effect.provide(services)),
);

it.effect(
  'runCommand check accepts a deleted test case but no skip or suppression with the label',
  () =>
    Effect.gen(function* () {
      expect(yield* checkWithEvent(['stomme:deleted-tests'])).toEqual(markerLines);
    }).pipe(Effect.provide(services)),
);

it.effect('runCommand check --base compares the test cases with that revision', () =>
  Effect.gen(function* () {
    const root = yield* deletingRepository('refs/tags/target');
    const variables = ConfigProvider.fromEnvRecord({});
    const check = runCommand(['check', '--base', 'target'], root);
    const result = yield* Effect.provideService(check, ConfigProvider.ConfigProvider, variables);

    expect(result.exitCode).toBe(1);

    expect(weakenedLines(result.lines)).toEqual([
      ...markerLines,
      'stomme: notice: src/a.test.ts: deletes the test case `gone` declared on line 1 where the change forked from `target`; keep the case, or label the pull request `stomme:deleted-tests` when its behavior is gone [weakened-test]',
    ]);
  }).pipe(Effect.provide(services)),
);

it.effect('runCommand check reports a deleted test case when the event file is missing', () =>
  Effect.gen(function* () {
    const root = yield* deletingRepository();

    const variables = ConfigProvider.fromEnvRecord({
      GITHUB_EVENT_NAME: 'pull_request',
      GITHUB_EVENT_PATH: join(root, 'missing.json'),
    });

    const check = runCommand(['check'], root);
    const result = yield* Effect.provideService(check, ConfigProvider.ConfigProvider, variables);

    expect(weakenedLines(result.lines)).toEqual([...markerLines, `stomme: ${deletionLine}`]);
  }).pipe(Effect.provide(services)),
);

// A synced project whose staged change edits a law, against a target branch.
const lawRepository = Effect.fn('lawRepository')(function* () {
  const fileSystem = yield* FileSystem.FileSystem;

  const root = yield* writeProject({
    ...completeProject,
    'verification/README.md': '# Verification\n',
    'verification/laws/keep-files.md': 'Never delete user files.\n',
  });

  yield* runCommand(['sync'], root);
  yield* initRepository(root);
  const commit = yield* commitAll(root, 'target');
  yield* git(root, ['update-ref', 'refs/remotes/origin/main', commit]);

  yield* fileSystem.writeFileString(
    join(root, 'verification/laws/keep-files.md'),
    'Sometimes delete user files.\n',
  );

  yield* git(root, ['add', '--all']);

  return root;
});

const lawLine =
  'verification/laws/keep-files.md: changes a law where the change forked from `refs/remotes/origin/main`; get approval from the owner first, then label the pull request `stomme:law-change` [law-change]';

const checkLaw = Effect.fn('checkLaw')(function* (labels: readonly string[] | undefined) {
  const root = yield* lawRepository();

  const eventFolder = yield* writeProject({
    'event.json': JSON.stringify({
      pull_request: { labels: (labels ?? []).map((name) => ({ name })) },
    }),
  });

  const environment =
    labels === undefined ? {} : { GITHUB_EVENT_PATH: join(eventFolder, 'event.json') };

  const variables = ConfigProvider.fromEnvRecord(environment);

  const check = runCommand(['check'], root);
  const result = yield* Effect.provideService(check, ConfigProvider.ConfigProvider, variables);

  return {
    exitCode: result.exitCode,
    lines: result.lines.filter((line) => line.endsWith('[law-change]')),
  };
});

it.effect('runCommand check fails on a law change in a pull request without the label', () =>
  Effect.gen(function* () {
    expect(yield* checkLaw(['stomme:deleted-tests'])).toEqual({
      exitCode: 1,
      lines: [`stomme: ${lawLine}`],
    });
  }).pipe(Effect.provide(services)),
);

it.effect('runCommand check accepts a law change in a pull request with the label', () =>
  Effect.gen(function* () {
    expect(yield* checkLaw(['stomme:law-change'])).toEqual({ exitCode: 0, lines: [] });
  }).pipe(Effect.provide(services)),
);

it.effect('runCommand check reports a law change outside a pull request as a notice', () =>
  Effect.gen(function* () {
    expect(yield* checkLaw(undefined)).toEqual({
      exitCode: 0,
      lines: [`stomme: notice: ${lawLine}`],
    });
  }).pipe(Effect.provide(services)),
);

const checkLawInRun = Effect.fn('checkLawInRun')(function* (
  environment: (root: string) => Readonly<Record<string, string>>,
) {
  const root = yield* lawRepository();
  const variables = ConfigProvider.fromEnvRecord(environment(root));
  const check = runCommand(['check'], root);

  return yield* Effect.provideService(check, ConfigProvider.ConfigProvider, variables);
});

it.effect('runCommand check fails on a law change in a pull request run with no event file', () =>
  Effect.gen(function* () {
    const result = yield* checkLawInRun((root) => ({
      GITHUB_EVENT_NAME: 'pull_request',
      GITHUB_EVENT_PATH: join(root, 'missing.json'),
    }));

    expect(result).toEqual({ exitCode: 1, lines: [`stomme: ${lawLine}`, unreadableLine] });
  }).pipe(Effect.provide(services)),
);

it.effect('runCommand check fails on a law change in a pull request run with no event path', () =>
  Effect.gen(function* () {
    const result = yield* checkLawInRun(() => ({ GITHUB_EVENT_NAME: 'pull_request' }));

    expect(result).toEqual({ exitCode: 1, lines: [`stomme: ${lawLine}`, unreadableLine] });
  }).pipe(Effect.provide(services)),
);

it.effect(
  'runCommand check reports a law change as a notice when only GITHUB_BASE_REF is set',
  () =>
    Effect.gen(function* () {
      const result = yield* checkLawInRun(() => ({ GITHUB_BASE_REF: 'main' }));

      expect(result).toEqual({ exitCode: 0, lines: [`stomme: notice: ${lawLine}`] });
    }).pipe(Effect.provide(services)),
);

it.effect('runCommand check fails on a law change in a pull request event with bad labels', () =>
  Effect.gen(function* () {
    const eventFolder = yield* writeProject({
      'event.json': JSON.stringify({ pull_request: { labels: ['stomme:law-change'] } }),
    });

    const result = yield* checkLawInRun(() => ({
      GITHUB_EVENT_NAME: 'pull_request',
      GITHUB_EVENT_PATH: join(eventFolder, 'event.json'),
    }));

    expect(result).toEqual({ exitCode: 1, lines: [`stomme: ${lawLine}`, unreadableLine] });
  }).pipe(Effect.provide(services)),
);

// Git resolves the merge base from commit objects alone, so a target whose root tree is missing
// still resolves, but no diff against it can run.
it.effect('runCommand check fails outside a pull request when git cannot list law changes', () =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const root = yield* lawRepository();
    const tree = yield* git(root, ['rev-parse', 'refs/remotes/origin/main^{tree}']);

    yield* fileSystem.remove(join(root, '.git/objects', tree.slice(0, 2), tree.slice(2)));

    const variables = ConfigProvider.fromEnvRecord({});
    const check = runCommand(['check'], root);
    const result = yield* Effect.provideService(check, ConfigProvider.ConfigProvider, variables);

    expect(result).toEqual({
      exitCode: 1,
      lines: [
        'stomme: refs/remotes/origin/main: cannot compare the working tree with `refs/remotes/origin/main` [weakened-test]',
      ],
    });
  }).pipe(Effect.provide(services)),
);

it.effect('runCommand usage lists every supported layer for init', () =>
  Effect.gen(function* () {
    const result = yield* runCommand([], repositoryRoot);
    const text = result.lines.join('\n');
    const match = /comma-separated list from ([^\n]+)/u.exec(text);
    const listed = match?.[1]?.replace(', and ', ', ').split(', ') ?? [];

    expect(result.exitCode).toBe(1);
    expect(listed).toEqual([...layers]);
    expect(text).toContain('`effect-ui` requires `effect`');
  }).pipe(Effect.provide(services)),
);
