import { join } from 'node:path';

import { Effect, FileSystem, Schema } from 'effect';
import type { PlatformError } from 'effect';

export const cliPackage = '@sqve/stomme';

const listFile = 'packages.json';

const packedPackageSchema = Schema.Struct({
  name: Schema.String,
  version: Schema.String,
  file: Schema.String,
  publish: Schema.Boolean,
});

export type PackedPackage = typeof packedPackageSchema.Type;

const listSchema = Schema.fromJsonString(Schema.Array(packedPackageSchema));

export const writePackedPackages = (
  folder: string,
  packages: readonly PackedPackage[],
): Effect.Effect<void, PlatformError.PlatformError, FileSystem.FileSystem> =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const text = `${JSON.stringify(packages, undefined, 2)}\n`;

    yield* fileSystem.writeFileString(join(folder, listFile), text);
  });

export const readPackedPackages = (
  folder: string,
): Effect.Effect<
  readonly PackedPackage[],
  PlatformError.PlatformError | Schema.SchemaError,
  FileSystem.FileSystem
> =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const text = yield* fileSystem.readFileString(join(folder, listFile));

    return yield* Schema.decodeUnknownEffect(listSchema)(text);
  });
