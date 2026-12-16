import { join } from 'node:path';

import { NodeServices } from '@effect/platform-node';
import { expect, it } from '@effect/vitest';
import { Effect, FileSystem, PlatformError, Schema } from 'effect';

import { writeProject } from '../../../cli/tests/writeProject.ts';
import {
  checkPackageVersions,
  pinDisagreements,
  readManifests,
  updatePackagePins,
  updatePinTable,
} from './packageVersions.ts';
import type { PackageManifest } from './packageVersions.ts';

const style = '@sqve/stomme-style';
const helper = '@sqve/stomme-helper';
const styleManifest = 'packages/style/package.json';
const helperManifest = 'packages/helper/package.json';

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
    pins: { [style]: '1.0.0', [helper]: '0.2.13' },
    manifests: [
      manifest('style', style, '1.0.0'),
      manifest('helper', helper, '0.2.13'),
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
    name: 'only the helper pin that is ahead',
    pins: { [style]: '1.0.0', [helper]: '0.2.14' },
    manifests: [manifest('style', style, '1.0.0'), manifest('helper', helper, '0.2.13')],
    expected: [{ name: helper, pinned: '0.2.14', version: '0.2.13', path: helperManifest }],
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

it.effect('readManifests reads each package and skips an entry without a manifest', () =>
  Effect.gen(function* () {
    const manifests = yield* Effect.flatMap(
      writeProject({
        [styleManifest]: manifestText(style, '1.0.0'),
        'packages/tasks/package.json': '{ "name": "tasks", "version": "0.0.0", "private": true }\n',
        'packages/notes/readme.md': '',
        'packages/README.md': '',
      }),
      readManifests,
    );

    expect(manifests).toEqual([
      { name: style, version: '1.0.0', isPrivate: false, path: styleManifest },
      { name: 'tasks', version: '0.0.0', isPrivate: true, path: 'packages/tasks/package.json' },
    ]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

const repository = {
  'packages.toml': `"${style}" = "1.0.0"\n`,
  [styleManifest]: manifestText(style, '1.0.0'),
};

// Runs the check in a repository with the files and returns its failure.
const failureOf = Effect.fn('failureOf')(function* (
  files: Readonly<Record<string, string>>,
  replace: (fileSystem: FileSystem.FileSystem) => FileSystem.FileSystem = (fileSystem) =>
    fileSystem,
) {
  const root = yield* writeProject(files);

  const checked = Effect.updateService(checkPackageVersions(root), FileSystem.FileSystem, replace);

  return { failure: yield* Effect.flip(checked), root };
});

const denied = (method: string) =>
  PlatformError.systemError({ _tag: 'PermissionDenied', module: 'FileSystem', method });

it.effect('checkPackageVersions reports a pin that is ahead of the local package', () =>
  Effect.gen(function* () {
    const disagreements = yield* Effect.flatMap(
      writeProject({ ...repository, 'packages.toml': `"${style}" = "1.0.1"\n` }),
      checkPackageVersions,
    );

    expect(disagreements).toEqual([
      { name: style, pinned: '1.0.1', version: '1.0.0', path: styleManifest },
    ]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect(
  'checkPackageVersions fails with the platform error when the packages folder cannot be listed',
  () =>
    Effect.gen(function* () {
      const error = denied('readDirectory');

      const { failure } = yield* failureOf(repository, (fileSystem) => ({
        ...fileSystem,
        readDirectory: () => Effect.fail(error),
      }));

      expect(failure).toBe(error);
    }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect(
  'checkPackageVersions fails with the platform error when the packages folder is missing',
  () =>
    Effect.gen(function* () {
      const { failure } = yield* failureOf({ 'packages.toml': repository['packages.toml'] });

      expect(failure).toMatchObject({ _tag: 'PlatformError', reason: { _tag: 'NotFound' } });
    }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect(
  'checkPackageVersions fails with the platform error when a manifest lookup fails for another reason than a missing file',
  () =>
    Effect.gen(function* () {
      const error = denied('stat');

      const { failure } = yield* failureOf(repository, (fileSystem) => ({
        ...fileSystem,
        stat: () => Effect.fail(error),
      }));

      expect(failure).toBe(error);
    }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('checkPackageVersions fails with the platform error when a manifest cannot be read', () =>
  Effect.gen(function* () {
    const error = denied('readFileString');

    const { failure } = yield* failureOf(repository, (fileSystem) => ({
      ...fileSystem,
      readFileString: (path, encoding) =>
        path.endsWith('package.json')
          ? Effect.fail(error)
          : fileSystem.readFileString(path, encoding),
    }));

    expect(failure).toBe(error);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect.each([
  { name: 'is not valid JSON', text: '{ "name": ' },
  { name: 'has no name', text: '{ "version": "1.0.0" }' },
  { name: 'has a version that is not a string', text: `{ "name": "${style}", "version": 1 }` },
])('checkPackageVersions fails and names the manifest that $name', ({ text }) =>
  Effect.gen(function* () {
    const { failure } = yield* failureOf({ ...repository, [styleManifest]: text });

    expect(failure).toMatchObject({ _tag: 'InvalidManifest', path: styleManifest });
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('checkPackageVersions fails when the pin file is not valid TOML', () =>
  Effect.gen(function* () {
    const { failure, root } = yield* failureOf({ ...repository, 'packages.toml': '"unclosed' });

    expect(failure).toMatchObject({ _tag: 'InvalidPackagePins' });
    expect(failure.message).toContain(join(root, 'packages.toml'));
  }).pipe(Effect.provide(NodeServices.layer)),
);

it('updatePinTable updates only local public package pins and preserves the rest of the file', () => {
  const source = [
    '# Compatibility pins',
    '"@sqve/stomme-style" = "5.0.3" # owned',
    '"@sqve/mutation" = "0.3.0"',
    'vite-plus = "1.8.0" # tool pin',
    '',
  ].join('\n');

  const pins = {
    [style]: '5.0.3',
    '@sqve/mutation': '0.3.0',
    'vite-plus': '1.8.0',
  };

  const manifests: readonly PackageManifest[] = [
    manifest('cli', '@sqve/stomme', '0.10.0'),
    manifest('style', style, '5.1.0'),
    {
      name: '@sqve/mutation',
      version: '9.9.9',
      isPrivate: true,
      path: 'packages/priv/package.json',
    },
  ];

  expect(updatePinTable(source, pins, manifests)).toEqual({
    kind: 'updated',
    text: [
      '# Compatibility pins',
      '"@sqve/stomme-style" = "5.1.0" # owned',
      '"@sqve/mutation" = "0.3.0"',
      'vite-plus = "1.8.0" # tool pin',
      '',
    ].join('\n'),
  });
});

it('updatePinTable preserves bare keys, single-quoted keys, CRLF endings, and multiline foreign pins', () => {
  const source = [
    'foreign = """',
    '"@sqve/stomme-style" = "0.0.0"',
    '"""',
    '"tab\t\\x41" = "0.1.0"',
    "'@sqve/stomme-style' = '5.0.3'",
    'vite-plus = "1.8.0"',
  ].join('\r\n');

  const pins = {
    foreign: '"@sqve/stomme-style" = "0.0.0"\n',
    'tab\tA': '0.1.0',
    [style]: '5.0.3',
    'vite-plus': '1.8.0',
  };

  expect(updatePinTable(source, pins, [manifest('style', style, '5.1.0')])).toEqual({
    kind: 'updated',
    text: [
      'foreign = """',
      '"@sqve/stomme-style" = "0.0.0"',
      '"""',
      '"tab\t\\x41" = "0.1.0"',
      '\'@sqve/stomme-style\' = "5.1.0"',
      'vite-plus = "1.8.0"',
    ].join('\r\n'),
  });
});

it('updatePinTable rejects duplicate public packages for a pinned name', () => {
  const source = `"${style}" = "1.0.0"\n`;
  const pins = { [style]: '1.0.0' };
  const manifests = [manifest('style', style, '1.1.0'), manifest('style2', style, '1.2.0')];

  expect(updatePinTable(source, pins, manifests)).toEqual({
    kind: 'duplicate-package',
    name: style,
    paths: [styleManifest, 'packages/style2/package.json'],
  });
});

it('updatePinTable rejects a multiline pin for a local package that needs updating', () => {
  const source = `"${style}" = """\n1.0.0\n"""\n`;
  const pins = { [style]: '1.0.0\n' };

  expect(updatePinTable(source, pins, [manifest('style', style, '1.1.0')])).toEqual({
    kind: 'unsupported-pin',
    name: style,
  });
});

const versionPart = Schema.Int.pipe(Schema.check(Schema.isBetween({ minimum: 0, maximum: 99 })));

const semverSchema = Schema.Tuple([versionPart, versionPart, versionPart]);

const formatVersion = ([major, minor, patch]: readonly [number, number, number]) =>
  `${major}.${minor}.${patch}`;

it.effect.prop(
  'updatePinTable is idempotent and leaves foreign pins unchanged',
  {
    oldStyle: semverSchema,
    newStyle: semverSchema,
    foreign: semverSchema,
    tool: semverSchema,
  },
  ({ oldStyle, newStyle, foreign, tool }) =>
    Effect.sync(() => {
      const oldStyleVersion = formatVersion(oldStyle);
      const newStyleVersion = formatVersion(newStyle);
      const foreignVersion = formatVersion(foreign);
      const toolVersion = formatVersion(tool);

      const source = [
        `"${style}" = "${oldStyleVersion}"`,
        `"@sqve/mutation" = "${foreignVersion}"`,
        `vite-plus = "${toolVersion}"`,
        '',
      ].join('\n');

      const manifests = [manifest('style', style, newStyleVersion)];

      const firstPins = {
        [style]: oldStyleVersion,
        '@sqve/mutation': foreignVersion,
        'vite-plus': toolVersion,
      };

      const first = updatePinTable(source, firstPins, manifests);

      expect(first.kind).toBe('updated');

      if (first.kind !== 'updated') {
        return;
      }

      const secondPins = { ...firstPins, [style]: newStyleVersion };
      const second = updatePinTable(first.text, secondPins, manifests);

      expect(second).toEqual({ kind: 'updated', text: first.text });
      expect(first.text).toContain(`"@sqve/mutation" = "${foreignVersion}"`);
      expect(first.text).toContain(`vite-plus = "${toolVersion}"`);
    }),
);

it.effect(
  'updatePackagePins writes updated local pins and leaves foreign pins and unpinned packages alone',
  () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;

      const root = yield* writeProject({
        'packages.toml': `"${style}" = "5.0.3"\n"@sqve/mutation" = "0.3.0"\nvite-plus = "1.8.0"\n`,
        'packages/cli/package.json': manifestText('@sqve/stomme', '0.10.0'),
        [styleManifest]: manifestText(style, '5.1.0'),
        'packages/tasks/package.json':
          '{ "name": "@sqve/stomme-tasks", "version": "0.0.0", "private": true }\n',
      });

      yield* updatePackagePins(root);

      const updated = yield* fileSystem.readFileString(join(root, 'packages.toml'));

      expect(updated).toBe(
        `"${style}" = "5.1.0"\n"@sqve/mutation" = "0.3.0"\nvite-plus = "1.8.0"\n`,
      );
    }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect(
  'updatePackagePins leaves packages.toml unwritten when every local pin already matches',
  () =>
    Effect.gen(function* () {
      const root = yield* writeProject(repository);
      const writes: string[] = [];

      yield* Effect.updateService(updatePackagePins(root), FileSystem.FileSystem, (fileSystem) => ({
        ...fileSystem,
        writeFileString: (path, data, options) => {
          writes.push(path);

          return fileSystem.writeFileString(path, data, options);
        },
      }));

      expect(writes).toEqual([]);
    }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('updatePackagePins refuses invalid TOML without writing packages.toml', () =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const broken = '"unclosed';
    const root = yield* writeProject({ ...repository, 'packages.toml': broken });
    const failure = yield* Effect.flip(updatePackagePins(root));
    const after = yield* fileSystem.readFileString(join(root, 'packages.toml'));

    expect(failure).toMatchObject({ _tag: 'InvalidPackagePins' });
    expect(after).toBe(broken);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('updatePackagePins refuses duplicate public packages without writing packages.toml', () =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const original = `"${style}" = "1.0.0"\n`;

    const root = yield* writeProject({
      'packages.toml': original,
      [styleManifest]: manifestText(style, '1.1.0'),
      'packages/style2/package.json': manifestText(style, '1.2.0'),
    });

    const failure = yield* Effect.flip(updatePackagePins(root));
    const after = yield* fileSystem.readFileString(join(root, 'packages.toml'));

    expect(failure).toMatchObject({
      _tag: 'InvalidManifest',
      path: 'packages/style2/package.json',
    });

    expect(after).toBe(original);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('updatePackagePins refuses a multiline local pin without writing packages.toml', () =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const original = `"${style}" = """\n1.0.0\n"""\n`;

    const root = yield* writeProject({
      'packages.toml': original,
      [styleManifest]: manifestText(style, '1.1.0'),
    });

    const failure = yield* Effect.flip(updatePackagePins(root));
    const after = yield* fileSystem.readFileString(join(root, 'packages.toml'));

    expect(failure).toMatchObject({ _tag: 'InvalidPackagePins' });
    expect(failure.message).toContain(style);
    expect(after).toBe(original);
  }).pipe(Effect.provide(NodeServices.layer)),
);
