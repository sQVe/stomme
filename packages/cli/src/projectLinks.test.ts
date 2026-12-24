import { join } from 'node:path';

import { NodeServices } from '@effect/platform-node';
import { expect, it } from '@effect/vitest';
import { Effect, FileSystem } from 'effect';

import { minimalConfigText } from '../tests/completeProject.ts';
import { fixtureRelease } from '../tests/fixtureRelease.ts';
import { writeProject } from '../tests/writeProject.ts';
import { checkProject } from './checkProject.ts';
import { readSourceFiles } from './fileName/fileName.ts';
import { targetBranch } from './git/targetBranch.ts';
import { checkProjectLinks } from './projectLinks.ts';

const check = Effect.fn('check')(function* (files: Readonly<Record<string, string>>) {
  const root = yield* writeProject(files);
  const projectFiles = yield* readSourceFiles(root);

  return yield* checkProjectLinks(root, projectFiles);
});

it.effect('checkProjectLinks reports a link to a missing synced file at its line', () =>
  Effect.gen(function* () {
    const problems = yield* check({
      'AGENTS.md': '# Project\n\nRead [x](docs/stomme/shared/missing.md).\n',
    });

    expect(problems).toEqual([
      {
        rule: 'synced-link',
        path: 'AGENTS.md',
        line: 3,
        key: 'docs/stomme/shared/missing.md',
        message: 'links to `docs/stomme/shared/missing.md`, which does not exist',
      },
    ]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('checkProjectLinks ignores links that do not point into the synced folder', () =>
  Effect.gen(function* () {
    const problems = yield* check({
      'AGENTS.md': [
        '[file](missing.md)',
        '[sibling](docs/stomme-other/missing.md)',
        '[up](../docs/stomme/missing.md)',
        '[out](docs/stomme/../missing.md)',
        '[web](https://example.com/docs/stomme/missing.md)',
        '[root](/docs/stomme/missing.md)',
        '[local](#missing)',
        '`[code](docs/stomme/missing.md)`',
      ].join('\n\n'),
    });

    expect(problems).toEqual([]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('checkProjectLinks leaves synced files and skipped folders unscanned', () =>
  Effect.gen(function* () {
    const problems = yield* check({
      'docs/stomme/shared/coding.md': '[gone](gone.md)',
      'node_modules/pkg/README.md': '[gone](../../docs/stomme/gone.md)',
      'tests/fixtures/AGENTS.md': '[gone](../../docs/stomme/gone.md)',
      '.git/notes.md': '[gone](../docs/stomme/gone.md)',
      'src/notes.txt': '[gone](../docs/stomme/gone.md)',
    });

    expect(problems).toEqual([]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect.each([
  {
    name: 'a relative link from a nested folder to an existing file',
    target: '../stomme/shared/coding.md',
    keys: [],
  },
  {
    name: 'a relative link from a nested folder to a missing file',
    target: '../stomme/shared/gone.md',
    keys: ['../stomme/shared/gone.md'],
  },
  {
    name: 'an anchor that a heading produces',
    target: '../stomme/shared/coding.md#keep-functions-small',
    keys: [],
  },
  {
    name: 'an anchor that no heading produces',
    target: '../stomme/shared/coding.md#gone',
    keys: ['../stomme/shared/coding.md#gone'],
  },
  {
    name: 'an anchor that does not percent-decode',
    target: '../stomme/shared/coding.md#%E0%A4%A',
    keys: ['../stomme/shared/coding.md#%E0%A4%A'],
  },
  {
    name: 'an anchor on a file that is not Markdown',
    target: '../stomme/ocr-rules.json#gone',
    keys: [],
  },
  {
    name: 'a link to a synced folder',
    target: '../stomme/shared',
    keys: ['../stomme/shared'],
  },
  {
    name: 'a link that names an existing file as a folder',
    target: '../stomme/shared/coding.md/.',
    keys: ['../stomme/shared/coding.md/.'],
  },
])('checkProjectLinks decides $name', ({ target, keys }) =>
  Effect.gen(function* () {
    const problems = yield* check({
      'docs/adr/0001-x.md': `[x](${target})`,
      'docs/stomme/ocr-rules.json': '{}',
      'docs/stomme/shared/coding.md': '# Coding\n\n## Keep functions small\n',
    });

    expect(problems.map(({ key }) => key)).toEqual(keys);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('checkProjectLinks reports a target that a symbolic link puts outside the project', () =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const outside = yield* writeProject({ 'coding.md': '# Coding\n\n## Keep functions small\n' });
    const target = 'docs/stomme/shared/coding.md#keep-functions-small';

    const root = yield* writeProject({
      'AGENTS.md': `[x](${target})`,
      'docs/stomme/README.md': '# Synced\n',
    });

    yield* fileSystem.symlink(outside, join(root, 'docs/stomme/shared'));

    const problems = yield* checkProjectLinks(root, yield* readSourceFiles(root));

    expect(problems.map(({ rule, path, key }) => ({ rule, path, key }))).toEqual([
      { rule: 'synced-link', path: 'AGENTS.md', key: target },
    ]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('checkProjectLinks names the file and the anchor that no heading produces', () =>
  Effect.gen(function* () {
    const problems = yield* check({
      'AGENTS.md': '[x](docs/stomme/shared/coding.md#gone)',
      'docs/stomme/shared/coding.md': '# Coding\n',
    });

    expect(problems.map(({ message }) => message)).toEqual([
      'links to `docs/stomme/shared/coding.md`, which has no heading for `#gone`',
    ]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('checkProject drops a synced-link problem that [[violations]] records', () =>
  Effect.gen(function* () {
    const violation = [
      '[[violations]]',
      'path = "AGENTS.md"',
      'rule = "synced-link"',
      'key = "docs/stomme/recorded.md"',
    ].join('\n');

    const root = yield* writeProject({
      'stomme.toml': `${minimalConfigText}\n${violation}\n`,
      'AGENTS.md': '[a](docs/stomme/recorded.md) [b](docs/stomme/unrecorded.md)',
    });

    const problems = yield* checkProject(
      root,
      fixtureRelease,
      targetBranch(undefined, undefined),
      undefined,
    );

    const linkProblems = problems.filter(({ rule }) =>
      ['synced-link', 'violation-stale'].includes(rule),
    );

    expect(linkProblems.map(({ key }) => key)).toEqual(['docs/stomme/unrecorded.md']);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('checkProjectLinks says that a link to a synced folder names no file', () =>
  Effect.gen(function* () {
    const problems = yield* check({
      'AGENTS.md': '[x](docs/stomme/shared)',
      'docs/stomme/shared/coding.md': '# Coding\n',
    });

    expect(problems.map(({ message }) => message)).toEqual([
      'links to `docs/stomme/shared`, which is not a file',
    ]);
  }).pipe(Effect.provide(NodeServices.layer)),
);
