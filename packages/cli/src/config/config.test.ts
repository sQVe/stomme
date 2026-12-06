import { join } from 'node:path';

import { Effect, FileSystem, PlatformError } from 'effect';
import { expect, it } from 'vitest';

import { minimalConfigText } from '../../tests/completeProject.ts';
import { pathsAndRules } from '../../tests/pathsAndRules.ts';
import { runOnDisk } from '../../tests/runOnDisk.ts';
import { writeProject } from '../../tests/writeProject.ts';
import { installationProblems, readInstallation } from './config.ts';
import type { Installation } from './config.ts';
import type { Config } from './configText.ts';

const extraDocs = (path: string) => `${minimalConfigText}[exceptions]\nextra_docs = ["${path}"]\n`;

const read = (files: Readonly<Record<string, string>>) =>
  runOnDisk(Effect.flatMap(writeProject(files), (root) => readInstallation(root)));

// Links `link` to `target` in a project with the files, then reads its installation.
const readWithLink = (files: Readonly<Record<string, string>>, link: string, target: string) =>
  runOnDisk(
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const root = yield* writeProject(files);

      yield* fileSystem.symlink(join(root, target), join(root, link));

      return yield* readInstallation(root);
    }),
  );

const reasonCount = (installation: Installation) =>
  installation.kind === 'broken' ? installation.reasons.length : undefined;

it('readInstallation reads a project without a stomme.toml as missing', async () => {
  expect(await read({ 'README.md': '' })).toEqual({ kind: 'missing' });
});

it('readInstallation reads a valid stomme.toml', async () => {
  const installation = await read({ 'stomme.toml': `${minimalConfigText}layers = ["pi"]\n` });

  expect(installation).toMatchObject({ kind: 'valid', config: { layers: ['pi'] } });
});

it('readInstallation rejects invalid UTF-8 in a stomme.toml comment', async () => {
  const installation = await runOnDisk(
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const root = yield* writeProject({});
      const prefix = new TextEncoder().encode(`${minimalConfigText}# `);
      const contents = Uint8Array.of(...prefix, 0xff, 0x0a);

      yield* fileSystem.writeFile(join(root, 'stomme.toml'), contents);

      return yield* readInstallation(root);
    }),
  );

  expect(pathsAndRules(installationProblems(installation))).toEqual([
    ['stomme.toml', 'broken-installation'],
  ]);
});

it('readInstallation reports a stomme.toml that does not match the schema', async () => {
  const installation = await read({ 'stomme.toml': `${minimalConfigText}version = "0.3.0"\n` });

  expect(reasonCount(installation)).toBe(1);
});

it.each([
  'roles = 2026-12-05',
  'modules = 2026-12-05',
  'exceptions = 2026-12-05',
  'roles = 2026-12-05T10:00:00Z',
])('readInstallation rejects a TOML date in a table field: %s', async (assignment) => {
  const installation = await read({ 'stomme.toml': `${minimalConfigText}${assignment}\n` });

  expect(pathsAndRules(installationProblems(installation))).toEqual([
    ['stomme.toml', 'broken-installation'],
  ]);
});

it('readInstallation reports a stomme.toml that is a link to a valid file', async () => {
  const installation = await readWithLink(
    { 'real.toml': minimalConfigText },
    'stomme.toml',
    'real.toml',
  );

  expect(reasonCount(installation)).toBe(1);
});

it('readInstallation reports a stomme.toml that is a directory', async () => {
  expect(reasonCount(await read({ 'stomme.toml/keep': '' }))).toBe(1);
});

it.each(['readLink', 'stat', 'readFile'] as const)(
  'readInstallation fails with the platform error when %s is denied',
  async (method) => {
    const denied = PlatformError.systemError({
      _tag: 'PermissionDenied',
      module: 'FileSystem',
      method,
    });

    const denying = (fileSystem: FileSystem.FileSystem): FileSystem.FileSystem => ({
      ...fileSystem,
      [method]: () => Effect.fail(denied),
    });

    const failure = await runOnDisk(
      Effect.gen(function* () {
        const root = yield* writeProject({ 'stomme.toml': minimalConfigText });

        return yield* Effect.flip(
          Effect.updateService(readInstallation(root), FileSystem.FileSystem, denying),
        );
      }),
    );

    expect(failure).toBe(denied);
  },
);

it('readInstallation accepts an extra document that is a file under docs', async () => {
  const installation = await read({
    'stomme.toml': extraDocs('docs/./vision.md'),
    'docs/vision.md': '',
  });

  expect(installation).toMatchObject({ kind: 'valid', config: { extraDocs: ['docs/vision.md'] } });
});

it.each([
  { name: 'does not exist', files: {} },
  { name: 'is a directory', files: { 'docs/vision.md/keep': '' } },
])('readInstallation reports an extra document that $name', async ({ files }) => {
  const installation = await read({ 'stomme.toml': extraDocs('docs/vision.md'), ...files });

  expect(reasonCount(installation)).toBe(1);
});

it.each([
  { name: 'a file outside docs', target: 'notes.md' },
  { name: 'a file in docs/stomme', target: 'docs/stomme/guide.md' },
])('readInstallation reports an extra document that is a link to $name', async ({ target }) => {
  const installation = await readWithLink(
    { 'stomme.toml': extraDocs('docs/vision.md'), 'notes.md': '', 'docs/stomme/guide.md': '' },
    'docs/vision.md',
    target,
  );

  expect(reasonCount(installation)).toBe(1);
});

it('readInstallation accepts an extra document that is a link to another file under docs', async () => {
  const installation = await readWithLink(
    { 'stomme.toml': extraDocs('docs/vision.md'), 'docs/notes/vision.md': '' },
    'docs/vision.md',
    'docs/notes/vision.md',
  );

  expect(installation.kind).toBe('valid');
});

it('installationProblems reports a missing stomme.toml', () => {
  expect(pathsAndRules(installationProblems({ kind: 'missing' }))).toEqual([
    ['stomme.toml', 'no-stomme'],
  ]);
});

it('installationProblems reports each reason of a broken stomme.toml with its line', () => {
  const problems = installationProblems({ kind: 'broken', reasons: ['first', 'second'], line: 3 });

  expect(pathsAndRules(problems)).toEqual([
    ['stomme.toml', 'broken-installation'],
    ['stomme.toml', 'broken-installation'],
  ]);

  expect(problems.map((problem) => problem.line)).toEqual([3, 3]);
});

it('installationProblems reports nothing for a valid stomme.toml', () => {
  const config = {
    fullCheck: ['pnpm', 'run', 'check'],
    layers: [],
    roles: {},
    violations: [],
    extraDocs: [],
  } satisfies Config;

  expect(installationProblems({ kind: 'valid', config })).toEqual([]);
});
