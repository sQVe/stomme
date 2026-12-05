import { join } from 'node:path';

import { Effect, FileSystem } from 'effect';
import type { PlatformError } from 'effect';

import { pathKind } from './pathKind.ts';
import type { Problem } from './problem.ts';

const requiredParts = [
  'docs/README.md',
  'docs/development.md',
  'docs/adr/README.md',
  'docs/adr/TEMPLATE.md',
  'AGENTS.md',
  '.pi/tau.json',
  'renovate.json',
  'LICENSE',
];

// A part that cannot be read fails the check, so it is never reported as missing.
export const checkRequiredParts = (
  root: string,
): Effect.Effect<Problem[], PlatformError.PlatformError, FileSystem.FileSystem> =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const problems: Problem[] = [];

    for (const part of requiredParts) {
      const path = join(root, part);

      if ((yield* pathKind(path)) === 'file') {
        yield* Effect.scoped(fileSystem.open(path, { flag: 'r' }));

        continue;
      }

      problems.push({
        rule: 'required-part',
        path: part,
        message: 'is missing; every stomme project needs this file',
      });
    }

    return problems;
  });
