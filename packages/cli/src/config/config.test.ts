import { join } from 'node:path';

import { NodeServices } from '@effect/platform-node';
import { expect, it } from '@effect/vitest';
import { Effect, FileSystem, PlatformError } from 'effect';

import { minimalConfigText } from '../../tests/completeProject.ts';
import { pathsAndRules } from '../../tests/pathsAndRules.ts';
import { writeProject } from '../../tests/writeProject.ts';
import { installationProblems, readInstallation } from './config.ts';
import type { Installation } from './config.ts';
import type { Config } from './text.ts';

const extraDocs = (path: string) => `${minimalConfigText}[exceptions]\nextra_docs = ["${path}"]\n`;

const read = (files: Readonly<Record<string, string>>) =>
  Effect.flatMap(writeProject(files), (root) => readInstallation(root));

// Links `link` to `target` in a project with the files, then reads its installation.
const readWithLink = Effect.fn('readWithLink')(function* (
  files: Readonly<Record<string, string>>,
  link: string,
  target: string,
) {
  const fileSystem = yield* FileSystem.FileSystem;
  const root = yield* writeProject(files);

  yield* fileSystem.symlink(join(root, target), join(root, link));

  return yield* readInstallation(root);
});

const reasonCount = (installation: Installation) =>
  installation.kind === 'broken' ? installation.reasons.length : undefined;

it.effect('readInstallation reads a project without a stomme.toml as missing', () =>
  Effect.gen(function* () {
    const installation = yield* read({ 'README.md': '' });

    expect(installation).toEqual({ kind: 'missing' });
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('readInstallation reads a valid stomme.toml', () =>
  Effect.gen(function* () {
    const installation = yield* read({
      'stomme.toml': `${minimalConfigText}layers = ["effect"]\n`,
    });

    expect(installation).toMatchObject({ kind: 'valid', config: { layers: ['effect'] } });
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('readInstallation rejects invalid UTF-8 in a stomme.toml comment', () =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const root = yield* writeProject({});
    const prefix = new TextEncoder().encode(`${minimalConfigText}# `);
    const contents = Uint8Array.of(...prefix, 0xff, 0x0a);

    yield* fileSystem.writeFile(join(root, 'stomme.toml'), contents);

    const installation = yield* readInstallation(root);

    expect(pathsAndRules(installationProblems(installation))).toEqual([
      ['stomme.toml', 'broken-installation'],
    ]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('readInstallation reports a stomme.toml that does not match the schema', () =>
  Effect.gen(function* () {
    const installation = yield* read({ 'stomme.toml': `${minimalConfigText}version = "0.3.0"\n` });

    expect(reasonCount(installation)).toBe(1);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect.each([
  'roles = 2026-12-05',
  'modules = 2026-12-05',
  'exceptions = 2026-12-05',
  'roles = 2026-12-05T10:00:00Z',
])('readInstallation rejects a TOML date in a table field: %s', (assignment) =>
  Effect.gen(function* () {
    const installation = yield* read({ 'stomme.toml': `${minimalConfigText}${assignment}\n` });

    expect(pathsAndRules(installationProblems(installation))).toEqual([
      ['stomme.toml', 'broken-installation'],
    ]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('readInstallation reports a stomme.toml that is a link to a valid file', () =>
  Effect.gen(function* () {
    const installation = yield* readWithLink(
      { 'real.toml': minimalConfigText },
      'stomme.toml',
      'real.toml',
    );

    expect(reasonCount(installation)).toBe(1);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('readInstallation reports a stomme.toml that is a directory', () =>
  Effect.gen(function* () {
    const installation = yield* read({ 'stomme.toml/keep': '' });

    expect(reasonCount(installation)).toBe(1);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect.each(['readLink', 'stat', 'readFile'] as const)(
  'readInstallation fails with the platform error when %s is denied',
  (method) =>
    Effect.gen(function* () {
      const denied = PlatformError.systemError({
        _tag: 'PermissionDenied',
        module: 'FileSystem',
        method,
      });

      const denying = (fileSystem: FileSystem.FileSystem): FileSystem.FileSystem => ({
        ...fileSystem,
        [method]: () => Effect.fail(denied),
      });

      const root = yield* writeProject({ 'stomme.toml': minimalConfigText });

      const failure = yield* Effect.flip(
        Effect.updateService(readInstallation(root), FileSystem.FileSystem, denying),
      );

      expect(failure).toBe(denied);
    }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('readInstallation accepts an extra document that is a file under docs', () =>
  Effect.gen(function* () {
    const installation = yield* read({
      'stomme.toml': extraDocs('docs/./vision.md'),
      'docs/vision.md': '',
    });

    expect(installation).toMatchObject({
      kind: 'valid',
      config: { extraDocs: ['docs/vision.md'] },
    });
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect.each([
  { name: 'does not exist', files: {} },
  { name: 'is a directory', files: { 'docs/vision.md/keep': '' } },
])('readInstallation reports an extra document that $name', ({ files }) =>
  Effect.gen(function* () {
    const installation = yield* read({ 'stomme.toml': extraDocs('docs/vision.md'), ...files });

    expect(reasonCount(installation)).toBe(1);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect.each([
  { name: 'a file outside docs', target: 'notes.md' },
  { name: 'a file in docs/stomme', target: 'docs/stomme/guide.md' },
])('readInstallation reports an extra document that is a link to $name', ({ target }) =>
  Effect.gen(function* () {
    const installation = yield* readWithLink(
      { 'stomme.toml': extraDocs('docs/vision.md'), 'notes.md': '', 'docs/stomme/guide.md': '' },
      'docs/vision.md',
      target,
    );

    expect(reasonCount(installation)).toBe(1);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect(
  'readInstallation accepts an extra document that is a link to another file under docs',
  () =>
    Effect.gen(function* () {
      const installation = yield* readWithLink(
        { 'stomme.toml': extraDocs('docs/vision.md'), 'docs/notes/vision.md': '' },
        'docs/vision.md',
        'docs/notes/vision.md',
      );

      expect(installation.kind).toBe('valid');
    }).pipe(Effect.provide(NodeServices.layer)),
);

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
    largeFiles: [],
    extraDocs: [],
    modules: [],
  } satisfies Config;

  expect(installationProblems({ kind: 'valid', config })).toEqual([]);
});
