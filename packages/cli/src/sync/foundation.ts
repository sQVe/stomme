import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { Data, Effect, FileSystem, Schema } from 'effect';
import type { PlatformError } from 'effect';
import { parse as parseToml, TomlError } from 'smol-toml';

import { isCommit } from '../commit.ts';
import { pathKind } from '../pathKind.ts';
import type { SyncedFile } from './syncedLinks.ts';

// What one stomme release writes: its guides, its version and the pins of its npm packages. Only
// a release build knows the commit of its tag.
export interface Release {
  readonly foundation: string;
  readonly version: string;
  readonly packagePins: Readonly<Record<string, string>>;
  readonly commit?: string;
}

export interface Foundation {
  readonly shared: readonly SyncedFile[];
  readonly typescriptGuide: SyncedFile;
  readonly layerGuides: Readonly<Record<string, SyncedFile>>;
}

// The CLI reads these from the repository, the same depth above `src/` and `dist/`.
const foundationFolder = fileURLToPath(new URL('../../../../foundation', import.meta.url));
const packagePinsFile = fileURLToPath(new URL('../../../../packages.toml', import.meta.url));
const packageFile = fileURLToPath(new URL('../../package.json', import.meta.url));

// The release build writes this file with the commit of the release tag.
const releaseFile = fileURLToPath(new URL('../../release.json', import.meta.url));

const packageSchema = Schema.fromJsonString(Schema.Struct({ version: Schema.String }));
const packagePinsSchema = Schema.Record(Schema.String, Schema.String);

const commitSchema = Schema.String.check(
  Schema.makeFilter(isCommit, { expected: 'a commit of 40 lowercase hex characters' }),
);

const releaseFileSchema = Schema.fromJsonString(Schema.Struct({ commit: commitSchema }));

export class InvalidPackagePins extends Data.TaggedError('InvalidPackagePins')<{
  readonly message: string;
}> {}

const parsePackagePins = (text: string) =>
  Effect.try({
    try: () => parseToml(text),
    catch: (error) => {
      if (!(error instanceof TomlError)) {
        throw error;
      }

      const [summary = ''] = error.message.split('\n');

      return new InvalidPackagePins({ message: `${packagePinsFile}: ${summary}` });
    },
  });

// A checkout has no release file, so it knows no commit.
export const readReleaseCommit = (
  file: string,
): Effect.Effect<
  string | undefined,
  PlatformError.PlatformError | Schema.SchemaError,
  FileSystem.FileSystem
> =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;

    if ((yield* pathKind(file)) === 'missing') {
      return undefined;
    }

    const text = yield* fileSystem.readFileString(file);
    const { commit } = yield* Schema.decodeUnknownEffect(releaseFileSchema)(text);

    return commit;
  });

// The installed package is the release: its version, its foundation and its package pins.
export const readRelease: Effect.Effect<
  Release,
  InvalidPackagePins | PlatformError.PlatformError | Schema.SchemaError,
  FileSystem.FileSystem
> = Effect.gen(function* () {
  const fileSystem = yield* FileSystem.FileSystem;
  const packageText = yield* fileSystem.readFileString(packageFile);
  const manifest = yield* Schema.decodeUnknownEffect(packageSchema)(packageText);
  const pinsText = yield* fileSystem.readFileString(packagePinsFile);
  const pinsTable = yield* parsePackagePins(pinsText);
  const packagePins = yield* Schema.decodeUnknownEffect(packagePinsSchema)(pinsTable);
  const commit = yield* readReleaseCommit(releaseFile);

  return {
    foundation: foundationFolder,
    version: manifest.version,
    packagePins: { ...packagePins },
    ...(commit === undefined ? {} : { commit }),
  };
});

const typescriptGuideKey = 'languages/typescript/guide.md';

const readFile = (folder: string, key: string) =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const content = yield* fileSystem.readFileString(join(folder, key));

    return { key, content };
  });

// Every file below the folder, as paths from the folder.
export const filePathsBelow = (
  folder: string,
): Effect.Effect<string[], PlatformError.PlatformError, FileSystem.FileSystem> =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const entries = yield* fileSystem.readDirectory(folder, { recursive: true });
    const paths = entries.map((entry) => entry.split('\\').join('/'));
    const kinds = yield* Effect.all(paths.map((path) => pathKind(join(folder, path))));

    return paths.filter((_path, index) => kinds[index] === 'file');
  });

const layerGuideKeys = (folder: string) =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const names = yield* fileSystem.readDirectory(join(folder, 'layers'));
    const keys = names.map((name) => `layers/${name}/guide.md`);
    const kinds = yield* Effect.all(keys.map((key) => pathKind(join(folder, key))));

    return names.filter((_name, index) => kinds[index] === 'file');
  });

export const readFoundation = (
  folder: string,
): Effect.Effect<Foundation, PlatformError.PlatformError, FileSystem.FileSystem> =>
  Effect.gen(function* () {
    const sharedPaths = yield* filePathsBelow(join(folder, 'shared'));
    const keys = sharedPaths.map((path) => `shared/${path}`);
    const shared = yield* Effect.all(keys.map((key) => readFile(folder, key)));
    const typescriptGuide = yield* readFile(folder, typescriptGuideKey);
    const layerNames = yield* layerGuideKeys(folder);

    const guides = yield* Effect.all(
      layerNames.map((name) =>
        Effect.map(readFile(folder, `layers/${name}/guide.md`), (guide) => [name, guide] as const),
      ),
    );

    return { shared, typescriptGuide, layerGuides: Object.fromEntries(guides) };
  });

const byKey = (files: readonly SyncedFile[]) =>
  files.toSorted((left, right) => (left.key < right.key ? -1 : 1));

// Expects layers the config check accepted, each with a guide in the foundation.
export const layerGuidesOf = (foundation: Foundation, layers: readonly string[]): SyncedFile[] =>
  layers.map((layer) => {
    const guide = foundation.layerGuides[layer];

    if (guide === undefined) {
      throw new Error(`the foundation has no guide for layer \`${layer}\``);
    }

    return guide;
  });

export const syncedSet = (foundation: Foundation, layers: readonly string[]): SyncedFile[] =>
  byKey([...foundation.shared, foundation.typescriptGuide, ...layerGuidesOf(foundation, layers)]);

export const bundleSet = (foundation: Foundation): SyncedFile[] =>
  byKey([
    ...foundation.shared,
    foundation.typescriptGuide,
    ...Object.values(foundation.layerGuides),
  ]);
