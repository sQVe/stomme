import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { Effect, FileSystem, Schema } from 'effect';
import type { PlatformError } from 'effect';
import { parse as parseToml, TomlError } from 'smol-toml';

import { pathKind } from '../pathKind.ts';
import type { SyncedFile } from './syncedLinks.ts';

// What one stomme release writes: its guides, its version and the pins of its npm packages.
export interface Release {
  readonly foundation: string;
  readonly version: string;
  readonly packagePins: Readonly<Record<string, string>>;
}

export interface Foundation {
  readonly shared: readonly SyncedFile[];
  readonly typescriptGuide: SyncedFile;
  readonly layerGuides: Readonly<Record<string, SyncedFile>>;
}

const packageSchema = Schema.fromJsonString(Schema.Struct({ version: Schema.String }));
const packagePinsSchema = Schema.Record(Schema.String, Schema.String);

export class InvalidPackagePins extends Schema.TaggedError<
  InvalidPackagePins,
  { readonly brand: unique symbol }
>()('InvalidPackagePins', { message: Schema.String }) {}

const parsePackagePins = (file: string, text: string) =>
  Effect.try({
    try: () => parseToml(text),
    catch: (error) => {
      if (!(error instanceof TomlError)) {
        throw error;
      }

      const [summary = ''] = error.message.split('\n');

      return new InvalidPackagePins({ message: `${file}: ${summary}` });
    },
  });

// The npm packages of a release, each with the version a project selects.
export const readPackagePins = Effect.fn('readPackagePins')(function* (
  file: string,
): Effect.fn.Return<
  Record<string, string>,
  InvalidPackagePins | PlatformError.PlatformError | Schema.SchemaError,
  FileSystem.FileSystem
> {
  const fileSystem = yield* FileSystem.FileSystem;
  const text = yield* fileSystem.readFileString(file);
  const table = yield* parsePackagePins(file, text);
  const pins = yield* Schema.decodeUnknownEffect(packagePinsSchema)(table);

  return { ...pins };
});

// The build copies the foundation and the package pins beside the built code, so an installed
// package holds them. Source code has no copy and reads the repository's, three folders up.
const releaseFilesFolder = Effect.fn('releaseFilesFolder')(function* (codeFolder: string) {
  const hasCopy = (yield* pathKind(join(codeFolder, 'foundation'))) === 'directory';

  return hasCopy ? codeFolder : join(codeFolder, '../../..');
});

// The package that holds the code folder is the release: its version, its foundation and its
// package pins.
export const readReleaseFrom = Effect.fn('readReleaseFrom')(function* (
  codeFolder: string,
): Effect.fn.Return<
  Release,
  InvalidPackagePins | PlatformError.PlatformError | Schema.SchemaError,
  FileSystem.FileSystem
> {
  const fileSystem = yield* FileSystem.FileSystem;
  const packageText = yield* fileSystem.readFileString(join(codeFolder, '../package.json'));
  const manifest = yield* Schema.decodeEffect(packageSchema)(packageText);
  const folder = yield* releaseFilesFolder(codeFolder);
  const packagePins = yield* readPackagePins(join(folder, 'packages.toml'));

  return { foundation: join(folder, 'foundation'), version: manifest.version, packagePins };
});

// `src/` in a checkout and `dist/` in a built package sit at the same depth.
const ownCodeFolder = fileURLToPath(new URL('../', import.meta.url));

export const readRelease: Effect.Effect<
  Release,
  InvalidPackagePins | PlatformError.PlatformError | Schema.SchemaError,
  FileSystem.FileSystem
> = readReleaseFrom(ownCodeFolder);

const typescriptGuideKey = 'languages/typescript/guide.md';

const readFile = Effect.fn('readFile')(function* (folder: string, key: string) {
  const fileSystem = yield* FileSystem.FileSystem;
  const content = yield* fileSystem.readFileString(join(folder, key));

  return { key, content };
});

// Every file below the folder, as paths from the folder.
export const filePathsBelow = Effect.fn('filePathsBelow')(function* (
  folder: string,
): Effect.fn.Return<string[], PlatformError.PlatformError, FileSystem.FileSystem> {
  const fileSystem = yield* FileSystem.FileSystem;
  const entries = yield* fileSystem.readDirectory(folder, { recursive: true });
  const paths = entries.map((entry) => entry.split('\\').join('/'));
  const kinds = yield* Effect.forEach(paths, (path) => pathKind(join(folder, path)));

  return paths.filter((_path, index) => kinds[index] === 'file');
});

const layerGuideKeys = Effect.fn('layerGuideKeys')(function* (folder: string) {
  const fileSystem = yield* FileSystem.FileSystem;
  const names = yield* fileSystem.readDirectory(join(folder, 'layers'));
  const keys = names.map((name) => `layers/${name}/guide.md`);
  const kinds = yield* Effect.forEach(keys, (key) => pathKind(join(folder, key)));

  return names.filter((_name, index) => kinds[index] === 'file');
});

export const readFoundation = Effect.fn('readFoundation')(function* (
  folder: string,
): Effect.fn.Return<Foundation, PlatformError.PlatformError, FileSystem.FileSystem> {
  const sharedPaths = yield* filePathsBelow(join(folder, 'shared'));
  const keys = sharedPaths.map((path) => `shared/${path}`);
  const shared = yield* Effect.forEach(keys, (key) => readFile(folder, key));
  const typescriptGuide = yield* readFile(folder, typescriptGuideKey);
  const layerNames = yield* layerGuideKeys(folder);

  const guides = yield* Effect.forEach(layerNames, (name) =>
    Effect.map(readFile(folder, `layers/${name}/guide.md`), (guide) => [name, guide] as const),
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
