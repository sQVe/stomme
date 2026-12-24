import { configFile } from '../config/config.ts';
import type { LargeFile } from '../config/text.ts';
import { isProduction } from '../fileName/fileName.ts';
import type { Problem } from '../rule/problem.ts';
import { growthOverLimit } from './growth.ts';

export const productionLimit = 800;

export const testLimit = 1000;

const sharedLimit = (path: string): number => (isProduction(path) ? productionLimit : testLimit);

const isLarge = (counts: ReadonlyMap<string, number>, path: string): boolean =>
  (counts.get(path) ?? 0) > sharedLimit(path);

// The line counts hold TypeScript sources only. A listed file has its own limit.
export const largeFileProblems = (
  base: ReadonlyMap<string, number>,
  current: ReadonlyMap<string, number>,
  largeFiles: readonly LargeFile[],
  reference: string,
): Problem[] => {
  const ownLimits = new Map(largeFiles.map(({ path, lines }) => [path, lines]));
  const limitOf = (path: string) => ownLimits.get(path) ?? sharedLimit(path);

  // Two changes that each shrink the file can together bring it under the limit. The entry they
  // leave behind must not fail the target branch, so only the change that crosses the limit fails.
  const stale = largeFiles.filter(({ path }) => isLarge(base, path) && !isLarge(current, path));

  const staleProblems = stale.map(({ path }): Problem => ({
    rule: 'large-file',
    path: configFile,
    message: `lists \`${path}\` in \`large_files\`, but no TypeScript file there is over the shared limit of ${sharedLimit(path)} lines; remove the entry`,
  }));

  const grown = growthOverLimit(base, current, limitOf).map(
    ({ path, before, count, limit }): Problem => {
      const advice = ownLimits.has(path)
        ? `its \`large_files\` entry allows ${limit}; move a responsibility into another file`
        : `the limit is ${limit}; split it by responsibility, or list it in \`large_files\` with a reason when a split would make it harder to follow`;

      return {
        rule: 'large-file',
        path,
        message: `has ${count} lines, up from ${before} where the change forked from \`${reference}\`, and ${advice}`,
      };
    },
  );

  return [...staleProblems, ...grown];
};
