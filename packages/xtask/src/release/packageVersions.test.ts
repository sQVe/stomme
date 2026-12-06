import { join } from 'node:path';

import { Effect, FileSystem, PlatformError } from 'effect';
import { expect, it } from 'vitest';

import { runOnDisk } from '../../../cli/tests/runOnDisk.ts';
import { writeProject } from '../../../cli/tests/writeProject.ts';
import { checkPackageVersions, pinDisagreements, readManifests } from './packageVersions.ts';
import type { PackageManifest } from './packageVersions.ts';

const style = '@sqve/stomme-ts-style';
const imports = '@sqve/stomme-ts-imports';
const styleManifest = 'packages/style/package.json';
const importsManifest = 'packages/imports/package.json';

const manifest = (folder: string, name: string, version: string): PackageManifest => ({
  name,
  version,
  isPrivate: false,
  path: `packages/${folder}/package.json`,
});

const manifestText = (name: string, version: string) => `${JSON.stringify({ name, version })}\n`;

it.each([
  {
    name: 'every pin agrees',
    pins: { [style]: '1.0.0', [imports]: '0.2.13' },
    manifests: [
      manifest('style', style, '1.0.0'),
      manifest('imports', imports, '0.2.13'),
      manifest('other', '@sqve/other', '9.9.9'),
    ],
    expected: [],
  },
  {
    name: 'a pin behind its unpublished package',
    pins: { [style]: '1.0.0' },
    manifests: [manifest('style', style, '2.0.0')],
    expected: [],
  },
  {
    name: 'a pin behind by a two-digit part',
    pins: { [style]: '1.9.0' },
    manifests: [manifest('style', style, '1.10.0')],
    expected: [],
  },
  {
    name: 'a pin without a local manifest',
    pins: { '@sqve/mutation': '0.2.0', [style]: '1.0.0' },
    manifests: [manifest('style', style, '1.0.0')],
    expected: [],
  },
  {
    name: 'a style pin that is ahead',
    pins: { [style]: '1.10.0' },
    manifests: [manifest('style', style, '1.9.0')],
    expected: [{ name: style, pinned: '1.10.0', version: '1.9.0', path: styleManifest }],
  },
  {
    name: 'a prerelease pin that differs',
    pins: { [style]: '1.0.0-beta.1' },
    manifests: [manifest('style', style, '1.0.0')],
    expected: [{ name: style, pinned: '1.0.0-beta.1', version: '1.0.0', path: styleManifest }],
  },
  {
    name: 'a pin with a leading zero that differs',
    pins: { [style]: '01.0.0' },
    manifests: [manifest('style', style, '2.0.0')],
    expected: [{ name: style, pinned: '01.0.0', version: '2.0.0', path: styleManifest }],
  },
  {
    name: 'a pin with a plus sign that differs',
    pins: { [style]: '1.+0.0' },
    manifests: [manifest('style', style, '2.0.0')],
    expected: [{ name: style, pinned: '1.+0.0', version: '2.0.0', path: styleManifest }],
  },
  {
    name: 'a pin with four parts that differs',
    pins: { [style]: '1.0.0.0' },
    manifests: [manifest('style', style, '2.0.0')],
    expected: [{ name: style, pinned: '1.0.0.0', version: '2.0.0', path: styleManifest }],
  },
  {
    name: 'only the imports pin that is ahead',
    pins: { [style]: '1.0.0', [imports]: '0.2.14' },
    manifests: [manifest('style', style, '1.0.0'), manifest('imports', imports, '0.2.13')],
    expected: [{ name: imports, pinned: '0.2.14', version: '0.2.13', path: importsManifest }],
  },
  {
    name: 'one of two manifests with the same name behind the pin',
    pins: { [style]: '1.0.1' },
    manifests: [manifest('style', style, '1.0.0'), manifest('style2', style, '1.0.1')],
    expected: [{ name: style, pinned: '1.0.1', version: '1.0.0', path: styleManifest }],
  },
  {
    name: 'both manifests with the same name behind the pin',
    pins: { [style]: '1.0.2' },
    manifests: [manifest('style', style, '1.0.0'), manifest('style2', style, '1.0.1')],
    expected: [
      { name: style, pinned: '1.0.2', version: '1.0.0', path: styleManifest },
      { name: style, pinned: '1.0.2', version: '1.0.1', path: 'packages/style2/package.json' },
    ],
  },
])('pinDisagreements reports $expected.length for $name', ({ pins, manifests, expected }) => {
  expect(pinDisagreements(pins, manifests)).toEqual(expected);
});

it('pinDisagreements accepts a prerelease pin that equals the local version', () => {
  const pins = { [style]: '1.0.0-beta.1' };

  expect(pinDisagreements(pins, [manifest('style', style, '1.0.0-beta.1')])).toEqual([]);
});

it('readManifests reads each package and skips an entry without a manifest', async () => {
  const manifests = await runOnDisk(
    Effect.flatMap(
      writeProject({
        [styleManifest]: manifestText(style, '1.0.0'),
        'packages/xtask/package.json': '{ "name": "xtask", "version": "0.0.0", "private": true }\n',
        'packages/notes/readme.md': '',
        'packages/README.md': '',
      }),
      readManifests,
    ),
  );

  expect(manifests).toEqual([
    { name: style, version: '1.0.0', isPrivate: false, path: styleManifest },
    { name: 'xtask', version: '0.0.0', isPrivate: true, path: 'packages/xtask/package.json' },
  ]);
});

const repository = {
  'packages.toml': `"${style}" = "1.0.0"\n`,
  [styleManifest]: manifestText(style, '1.0.0'),
};

// Runs the check in a repository with the files and returns its failure.
const failureOf = (
  files: Readonly<Record<string, string>>,
  replace: (fileSystem: FileSystem.FileSystem) => FileSystem.FileSystem = (fileSystem) =>
    fileSystem,
) =>
  runOnDisk(
    Effect.gen(function* () {
      const root = yield* writeProject(files);

      const checked = Effect.updateService(
        checkPackageVersions(root),
        FileSystem.FileSystem,
        replace,
      );

      return { failure: yield* Effect.flip(checked), root };
    }),
  );

const denied = (method: string) =>
  PlatformError.systemError({ _tag: 'PermissionDenied', module: 'FileSystem', method });

it('checkPackageVersions reports a pin that is ahead of the local package', async () => {
  const disagreements = await runOnDisk(
    Effect.flatMap(
      writeProject({ ...repository, 'packages.toml': `"${style}" = "1.0.1"\n` }),
      checkPackageVersions,
    ),
  );

  expect(disagreements).toEqual([
    { name: style, pinned: '1.0.1', version: '1.0.0', path: styleManifest },
  ]);
});

it('checkPackageVersions fails with the platform error when the packages folder cannot be listed', async () => {
  const error = denied('readDirectory');

  const { failure } = await failureOf(repository, (fileSystem) => ({
    ...fileSystem,
    readDirectory: () => Effect.fail(error),
  }));

  expect(failure).toBe(error);
});

it('checkPackageVersions fails with the platform error when the packages folder is missing', async () => {
  const { failure } = await failureOf({ 'packages.toml': repository['packages.toml'] });

  expect(failure).toMatchObject({ _tag: 'PlatformError', reason: { _tag: 'NotFound' } });
});

it('checkPackageVersions fails with the platform error when a manifest lookup fails for another reason than a missing file', async () => {
  const error = denied('stat');

  const { failure } = await failureOf(repository, (fileSystem) => ({
    ...fileSystem,
    stat: () => Effect.fail(error),
  }));

  expect(failure).toBe(error);
});

it('checkPackageVersions fails with the platform error when a manifest cannot be read', async () => {
  const error = denied('readFileString');

  const { failure } = await failureOf(repository, (fileSystem) => ({
    ...fileSystem,
    readFileString: (path, encoding) =>
      path.endsWith('package.json')
        ? Effect.fail(error)
        : fileSystem.readFileString(path, encoding),
  }));

  expect(failure).toBe(error);
});

it.each([
  { name: 'is not valid JSON', text: '{ "name": ' },
  { name: 'has no name', text: '{ "version": "1.0.0" }' },
  { name: 'has a version that is not a string', text: `{ "name": "${style}", "version": 1 }` },
])('checkPackageVersions fails and names the manifest that $name', async ({ text }) => {
  const { failure } = await failureOf({ ...repository, [styleManifest]: text });

  expect(failure).toMatchObject({ _tag: 'InvalidManifest', path: styleManifest });
});

it('checkPackageVersions fails when the pin file is not valid TOML', async () => {
  const { failure, root } = await failureOf({ ...repository, 'packages.toml': '"unclosed' });

  expect(failure).toMatchObject({ _tag: 'InvalidPackagePins' });
  expect(failure.message).toContain(join(root, 'packages.toml'));
});
