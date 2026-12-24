import { join } from 'node:path';

import { Effect, FileSystem } from 'effect';
import type { PlatformError } from 'effect';

import { pathKind } from './pathKind.ts';
import type { Problem } from './rule/problem.ts';

const requiredParts = [
  'docs/README.md',
  'docs/development.md',
  'docs/adr/README.md',
  'docs/adr/TEMPLATE.md',
  'AGENTS.md',
  'renovate.json',
  'LICENSE',
];

const verificationIndex = 'verification/README.md';

const missingMessages: Readonly<Record<string, string>> = {
  LICENSE: 'is missing; non-private stomme projects need this file',
  [verificationIndex]: 'is missing; a project with `verification/` needs this file',
};

// A part that cannot be read fails the check, so it is never reported as missing.
export const checkRequiredParts = Effect.fn('checkRequiredParts')(function* (
  root: string,
  privateProject: boolean,
): Effect.fn.Return<Problem[], PlatformError.PlatformError, FileSystem.FileSystem> {
  const fileSystem = yield* FileSystem.FileSystem;
  const problems: Problem[] = [];
  const hasVerification = (yield* pathKind(join(root, 'verification'))) === 'directory';

  const parts = requiredParts.filter((part) => part !== 'LICENSE' || !privateProject);

  if (hasVerification) {
    parts.push(verificationIndex);
  }

  for (const part of parts) {
    const path = join(root, part);

    if ((yield* pathKind(path)) === 'file') {
      yield* Effect.scoped(fileSystem.open(path, { flag: 'r' }));

      continue;
    }

    const message = missingMessages[part] ?? 'is missing; every stomme project needs this file';

    problems.push({ rule: 'required-part', path: part, message });
  }

  return problems;
});
