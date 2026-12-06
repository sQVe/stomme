import type { Effect, FileSystem, PlatformError, Scope } from 'effect';

import { fakeTool } from './fakeTool.ts';

export const fakeNpm = (
  published: readonly string[] | 'unreachable',
): Effect.Effect<string, PlatformError.PlatformError, FileSystem.FileSystem | Scope.Scope> => {
  if (published === 'unreachable') {
    return fakeTool('echo "npm error code ENOTFOUND: $*" >&2; exit 1', 'npm');
  }

  const found = published.map((version) => `  ${JSON.stringify(version)}) exit 0 ;;`);

  const body = ['case "$2" in', ...found, 'esac', 'echo "npm error code E404" >&2', 'exit 1'].join(
    '\n',
  );

  return fakeTool(body, 'npm');
};
