import { Effect, FileSystem, PlatformError } from 'effect';
import { expect, it } from 'vitest';

import { completeProject } from '../tests/completeProject.ts';
import { runOnDisk } from '../tests/runOnDisk.ts';
import { writeProject } from '../tests/writeProject.ts';
import { formatProblem, runCommand } from './command.ts';

const run = (commandArguments: readonly string[], files: Readonly<Record<string, string>>) =>
  runOnDisk(Effect.flatMap(writeProject(files), (root) => runCommand(commandArguments, root)));

it('runCommand check exits 0 and prints nothing for a project without problems', async () => {
  expect(await run(['check'], completeProject)).toEqual({ exitCode: 0, lines: [] });
});

it('runCommand check exits 1 and prints one line for each problem', async () => {
  const { LICENSE: _license, 'renovate.json': _renovate, ...rest } = completeProject;
  const result = await run(['check'], rest);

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
