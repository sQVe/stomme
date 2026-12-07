import { join } from 'node:path';

import { NodeServices } from '@effect/platform-node';
import { expect, it } from '@effect/vitest';
import { Effect, FileSystem } from 'effect';

import { fileExists } from '../../../cli/tests/fileTree.ts';
import { spawnedTestTimeout } from '../../../cli/tests/spawnedTestTimeout.ts';
import { writeProject } from '../../../cli/tests/writeProject.ts';
import { fakeNpm } from '../../tests/fakeNpm.ts';
import { readPackedPackages } from './packedPackages.ts';
import { packRelease, publicationOf } from './releasePack.ts';
import type { PackRequest } from './releasePack.ts';
import { runProcess } from './runProcess.ts';

interface Packing {
  readonly files?: Readonly<Record<string, string>>;
  // The versions npm has, or a registry that cannot be reached.
  readonly published?: readonly string[] | 'unreachable';
  readonly scope?: PackRequest['scope'];
  readonly outputFiles?: Readonly<Record<string, string>>;
}

const commit = '0123456789abcdef0123456789abcdef01234567';
const cli = '@sqve/stomme';
const style = '@sqve/stomme-ts-style';
const releaseFile = 'packages/cli/release.json';

const manifest = (fields: Readonly<Record<string, unknown>>) => `${JSON.stringify(fields)}\n`;

const repository = {
  'packages.toml': `"${style}" = "2.0.0"\n`,
  'packages/cli/package.json': manifest({ name: cli, version: '1.2.3', files: ['release.json'] }),
  'packages/style/package.json': manifest({ name: style, version: '2.0.0' }),
  'packages/tasks/package.json': manifest({ name: 'tasks', version: '0.0.0', private: true }),
};

// Packs a repository with the files and returns the result with what the run left behind.
const pack = Effect.fn('pack')(function* ({
  files = repository,
  published = [],
  scope = { kind: 'release', tag: 'v1.2.3' },
  outputFiles = {},
}: Packing) {
  const fileSystem = yield* FileSystem.FileSystem;
  const root = yield* writeProject(files);
  const output = yield* writeProject(outputFiles);
  const npm = yield* fakeNpm(published);
  const result = yield* Effect.result(packRelease(root, { commit, output, scope, npm }));
  const hasList = yield* fileExists(output, 'packages.json');

  return {
    result,
    output,
    list: hasList ? yield* readPackedPackages(output) : undefined,
    outputEntries: (yield* fileSystem.readDirectory(output)).toSorted(),
    hasReleaseFile: yield* fileExists(root, releaseFile),
    releaseFileInTarball: (yield* fileExists(output, 'sqve-stomme-1.2.3.tgz'))
      ? (yield* runProcess(
          'tar',
          ['-xOzf', join(output, 'sqve-stomme-1.2.3.tgz'), 'package/release.json'],
          { cwd: output },
        )).output
      : undefined,
  };
});

it.effect(
  'packRelease packs each public package that npm lacks, the CLI last, and lists them',
  () =>
    Effect.gen(function* () {
      const packed = yield* pack({});

      const expected = [
        { name: style, version: '2.0.0', file: 'sqve-stomme-ts-style-2.0.0.tgz', publish: true },
        { name: cli, version: '1.2.3', file: 'sqve-stomme-1.2.3.tgz', publish: true },
      ];

      expect(packed.result).toMatchObject({ _tag: 'Success', success: expected });
      expect(packed.list).toEqual(expected);

      expect(packed.outputEntries).toEqual([
        'packages.json',
        'sqve-stomme-1.2.3.tgz',
        'sqve-stomme-ts-style-2.0.0.tgz',
      ]);
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect(
  'packRelease writes the release commit into the CLI tarball and leaves no release file behind',
  () =>
    Effect.gen(function* () {
      const packed = yield* pack({});

      expect(packed.releaseFileInTarball).toBe(`{ "commit": "${commit}" }\n`);
      expect(packed.hasReleaseFile).toBe(false);
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect(
  'packRelease keeps an already published CLI as a gate candidate',
  () =>
    Effect.gen(function* () {
      const packed = yield* pack({ published: [`${cli}@1.2.3`, `${style}@1.0.0`] });

      expect(packed.list).toEqual([
        { name: style, version: '2.0.0', file: 'sqve-stomme-ts-style-2.0.0.tgz', publish: true },
        { name: cli, version: '1.2.3', file: 'sqve-stomme-1.2.3.tgz', publish: false },
      ]);

      expect(packed.hasReleaseFile).toBe(false);
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect(
  'packRelease refuses an unpublished version that differs from its pin before packing',
  () =>
    Effect.gen(function* () {
      const pin = '1.0.0';
      const files = { ...repository, 'packages.toml': `"${style}" = "${pin}"\n` };
      const packed = yield* pack({ files });

      expect(packed.result).toMatchObject({
        _tag: 'Failure',
        failure: {
          _tag: 'PackRefused',
          refusal: { reason: 'release-pin-mismatch', name: style, pin, version: '2.0.0' },
        },
      });

      expect(packed.outputEntries).toEqual([]);
      expect(packed.hasReleaseFile).toBe(false);
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect(
  'packRelease lists only the gate candidate when npm has every version',
  () =>
    Effect.gen(function* () {
      const files = { ...repository, 'packages.toml': `"${style}" = "1.0.0"\n` };
      const packed = yield* pack({ files, published: [`${cli}@1.2.3`, `${style}@2.0.0`] });

      expect(packed.list).toEqual([
        { name: cli, version: '1.2.3', file: 'sqve-stomme-1.2.3.tgz', publish: false },
      ]);

      expect(packed.outputEntries).toEqual(['packages.json', 'sqve-stomme-1.2.3.tgz']);
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect(
  'packRelease packs every public package without asking npm when the scope is all',
  () =>
    Effect.gen(function* () {
      const packed = yield* pack({ published: 'unreachable', scope: { kind: 'all' } });

      expect(packed.list).toMatchObject([
        { name: style, publish: false },
        { name: cli, publish: false },
      ]);
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect(
  'packRelease fails and lists nothing when npm cannot say whether it has a version',
  () =>
    Effect.gen(function* () {
      const packed = yield* pack({ published: 'unreachable' });

      expect(packed.result).toMatchObject({
        _tag: 'Failure',
        failure: { _tag: 'RegistryFailure', name: 'RegistryFailure' },
      });

      expect(packed.result).toHaveProperty(
        'failure.packageName',
        expect.stringMatching(/^@sqve\//u),
      );

      expect(packed.result).toHaveProperty(
        'failure.output',
        expect.stringMatching(/^npm error code ENOTFOUND: view .+@.+ version --json\n$/u),
      );

      expect(packed.outputEntries).toEqual([]);
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect.each([
  { name: 'another version', tag: 'v1.2.4' },
  { name: 'the version without the prefix', tag: '1.2.3' },
])(
  'packRelease refuses a tag that names $name and packs nothing',
  ({ tag }) =>
    Effect.gen(function* () {
      const packed = yield* pack({ scope: { kind: 'release', tag } });

      expect(packed.result).toMatchObject({
        _tag: 'Failure',
        failure: {
          _tag: 'PackRefused',
          refusal: { reason: 'tag-version-mismatch', tag, version: '1.2.3' },
        },
      });

      expect(packed.outputEntries).toEqual([]);
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect(
  'packRelease refuses an output folder that holds a file and packs nothing',
  () =>
    Effect.gen(function* () {
      const packed = yield* pack({ outputFiles: { 'old.tgz': 'previous run' } });

      expect(packed.result).toMatchObject({
        _tag: 'Failure',
        failure: {
          _tag: 'PackRefused',
          refusal: { reason: 'output-not-empty', path: packed.output },
        },
      });

      expect(packed.outputEntries).toEqual(['old.tgz']);
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect(
  'packRelease refuses a prerelease package before packing any tarball',
  () =>
    Effect.gen(function* () {
      const version = '2.0.0-rc.1';

      const files = {
        ...repository,
        'packages/imports/package.json': manifest({
          name: '@sqve/stomme-ts-imports',
          version: '2.0.0',
        }),
        'packages/style/package.json': manifest({ name: style, version }),
      };

      const packed = yield* pack({ files });

      expect(packed.result).toMatchObject({
        _tag: 'Failure',
        failure: {
          _tag: 'PackRefused',
          refusal: { reason: 'prerelease-version', name: style, version },
        },
      });

      expect(packed.outputEntries).toEqual([]);
      expect(packed.hasReleaseFile).toBe(false);
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect(
  'packRelease refuses a repository without the CLI package',
  () =>
    Effect.gen(function* () {
      const { 'packages/cli/package.json': _removed, ...files } = repository;
      const packed = yield* pack({ files });

      expect(packed.result).toMatchObject({
        _tag: 'Failure',
        failure: { _tag: 'PackRefused', refusal: { reason: 'no-cli-package' } },
      });
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect(
  'packRelease fails with the package that cannot be packed, lists nothing and leaves no release file behind',
  () =>
    Effect.gen(function* () {
      const failing = manifest({
        name: cli,
        version: '1.2.3',
        files: ['release.json'],
        scripts: { prepack: 'echo "build failed" && exit 1' },
      });

      const packed = yield* pack({
        files: { ...repository, 'packages/cli/package.json': failing },
      });

      expect(packed.result).toMatchObject({
        _tag: 'Failure',
        failure: { _tag: 'PackFailed', path: 'packages/cli/package.json' },
      });

      expect(packed.list).toBeUndefined();
      expect(packed.hasReleaseFile).toBe(false);
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.each([
  {
    name: 'a version that npm has',
    exitCode: 0,
    output: '[\n  "2.0.0"\n]\n',
    expected: 'published',
  },
  {
    name: 'a version that npm lacks',
    exitCode: 1,
    output: 'npm error code E404\nnpm error 404 No match found for version 9.9.9\n',
    expected: 'unpublished',
  },
  {
    name: 'a registry that cannot be reached',
    exitCode: 1,
    output: 'npm error code ENOTFOUND\nnpm error network request failed\n',
    expected: 'unknown',
  },
])('publicationOf reads $name as $expected', ({ exitCode, output, expected }) => {
  expect(publicationOf({ exitCode, output })).toBe(expected);
});
