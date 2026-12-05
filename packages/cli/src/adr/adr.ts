import { join } from 'node:path';

import { Effect, FileSystem } from 'effect';
import type { PlatformError } from 'effect';

import { pathKind } from '../pathKind.ts';
import type { Problem } from '../problem.ts';
import { classifyAdrName } from './adrFile.ts';
import type { AdrEntry } from './adrFile.ts';
import { findAdrProblems, indexFile } from './adrProblems.ts';

const isRegularFile = (path: string) => Effect.map(pathKind(path), (kind) => kind === 'file');

export const hasAdrIndex = (
  root: string,
  folder: string,
): Effect.Effect<boolean, PlatformError.PlatformError, FileSystem.FileSystem> =>
  isRegularFile(join(root, folder, indexFile));

const readAdrEntries = (directory: string, names: readonly string[]) =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const entries: AdrEntry[] = [];

    for (const name of names) {
      const classified = classifyAdrName(name);
      const path = join(directory, name);

      if (classified === undefined || !(yield* isRegularFile(path))) {
        continue;
      }

      if (classified.kind === 'misnamed') {
        entries.push(classified);
      } else {
        entries.push({ ...classified, text: yield* fileSystem.readFileString(path) });
      }
    }

    return entries;
  });

// A project without an ADR index has no ADR rules to keep.
export const checkAdrs = (
  root: string,
  folder: string,
): Effect.Effect<Problem[], PlatformError.PlatformError, FileSystem.FileSystem> =>
  Effect.gen(function* () {
    if (!(yield* hasAdrIndex(root, folder))) {
      return [];
    }

    const fileSystem = yield* FileSystem.FileSystem;
    const directory = join(root, folder);
    const indexText = yield* fileSystem.readFileString(join(directory, indexFile));
    const names = yield* fileSystem.readDirectory(directory);
    const entries = yield* readAdrEntries(directory, names.toSorted());

    return findAdrProblems(folder, entries, indexText);
  });
