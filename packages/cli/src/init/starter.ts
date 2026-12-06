import { join } from 'node:path';

import { Effect, FileSystem } from 'effect';
import type { PlatformError } from 'effect';

import { pathKind } from '../pathKind.ts';
import { filePathsBelow } from '../sync/foundation.ts';
import type { StarterSource } from './initPlan.ts';

// The text of every file below the folder, keyed by its path from the folder. A starter may
// leave the folder out.
const readTexts = (folder: string) =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;

    if ((yield* pathKind(folder)) !== 'directory') {
      return {};
    }

    const paths = (yield* filePathsBelow(folder)).toSorted();

    const entries = yield* Effect.all(
      paths.map((path) =>
        Effect.map(fileSystem.readFileString(join(folder, path)), (text) => [path, text] as const),
      ),
    );

    return Object.fromEntries(entries);
  });

const readStarter = (owner: string, skeleton: string) =>
  Effect.gen(function* () {
    const files = yield* readTexts(join(skeleton, 'files'));
    const merges = yield* readTexts(join(skeleton, 'merge'));

    return { owner, files, merges };
  });

// The sources in the order they apply: the common base, TypeScript, then the layers by name.
export const readStarters = (
  foundationFolder: string,
  layers: readonly string[],
): Effect.Effect<StarterSource[], PlatformError.PlatformError, FileSystem.FileSystem> => {
  const layerStarters = layers
    .toSorted()
    .map((layer) => readStarter(layer, join(foundationFolder, 'layers', layer, 'skeleton')));

  return Effect.all([
    readStarter('common', join(foundationFolder, 'common/skeleton')),
    readStarter('typescript', join(foundationFolder, 'languages/typescript/skeleton')),
    ...layerStarters,
  ]);
};
