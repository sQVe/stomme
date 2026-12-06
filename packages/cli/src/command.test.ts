import { NodeServices } from '@effect/platform-node';
import { expect, it } from '@effect/vitest';
import { Effect, FileSystem, PlatformError } from 'effect';

import { completeProject } from '../tests/completeProject.ts';
import { writeProject } from '../tests/writeProject.ts';
import { formatProblem, runCommand } from './command.ts';

const run = (commandArguments: readonly string[], files: Readonly<Record<string, string>>) =>
  Effect.flatMap(writeProject(files), (root) => runCommand(commandArguments, root));

it.effect('runCommand check exits 0 and prints nothing for a project without problems', () =>
  Effect.gen(function* () {
    const result = yield* run(['check'], completeProject);

    expect(result).toEqual({ exitCode: 0, lines: [] });
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('runCommand check exits 1 and prints one line for each problem', () =>
  Effect.gen(function* () {
    const { LICENSE: _license, 'renovate.json': _renovate, ...rest } = completeProject;
    const result = yield* run(['check'], rest);

    expect(result.exitCode).toBe(1);
    expect(result.lines).toHaveLength(2);
    expect(result.lines[0]).toContain('renovate.json');
    expect(result.lines[1]).toContain('LICENSE');
  }).pipe(Effect.provide(NodeServices.layer)),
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
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect.each([
  { name: 'no command', commandArguments: [] },
  { name: 'an unknown command', commandArguments: ['lint'] },
  { name: 'an argument after check', commandArguments: ['check', '--base'] },
])('runCommand exits 1 with the usage for $name', ({ commandArguments }) =>
  Effect.gen(function* () {
    const { LICENSE: _license, ...rest } = completeProject;
    const result = yield* run(commandArguments, rest);

    expect(result.exitCode).toBe(1);
    expect(result.lines).toHaveLength(1);
    expect(result.lines[0]).toContain('stomme check');
  }).pipe(Effect.provide(NodeServices.layer)),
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
