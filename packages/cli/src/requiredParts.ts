import { join } from 'node:path';

import { Effect } from 'effect';
import type { FileSystem, PlatformError } from 'effect';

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
    const kinds = yield* Effect.all(requiredParts.map((part) => pathKind(join(root, part))));
    const missing = requiredParts.filter((_part, index) => kinds[index] !== 'file');

    return missing.map((path) => ({
      rule: 'required-part',
      path,
      message: 'is missing; every stomme project needs this file',
    }));
  });
