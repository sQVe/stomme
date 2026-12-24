export interface Growth {
  readonly path: string;
  readonly before: number;
  readonly count: number;
  readonly limit: number;
}

const totalOver = (counts: ReadonlyMap<string, number>, limitOf: (path: string) => number) => {
  let total = 0;

  for (const [path, count] of counts) {
    total += Math.max(0, count - limitOf(path));
  }

  return total;
};

// Compares the counts over the limit in the whole project, so moving, renaming or splitting what
// was already over its limit passes.
export const growthOverLimit = (
  base: ReadonlyMap<string, number>,
  current: ReadonlyMap<string, number>,
  limitOf: (path: string) => number,
): Growth[] => {
  if (totalOver(current, limitOf) <= totalOver(base, limitOf)) {
    return [];
  }

  return [...current]
    .map(([path, count]) => ({ path, before: base.get(path) ?? 0, count, limit: limitOf(path) }))
    .filter(({ before, count, limit }) => count > limit && count > before);
};
