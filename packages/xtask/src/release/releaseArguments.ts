export interface FlaggedArguments {
  // The value of each flag, in the order of the flags.
  readonly values: readonly string[];
  readonly operand: string;
}

// Reads `--first <value> --second <value> <operand>`: every flag once, in the given order.
export const parseFlagged = (
  taskArguments: readonly string[],
  flags: readonly string[],
): FlaggedArguments | undefined => {
  const operand = taskArguments.at(-1);
  const hasEveryPart = taskArguments.length === flags.length * 2 + 1;

  if (!hasEveryPart || operand === undefined || operand === '') {
    return undefined;
  }

  const namesEachFlag = flags.every((flag, index) => taskArguments[index * 2] === flag);

  if (!namesEachFlag) {
    return undefined;
  }

  return { values: flags.map((_flag, index) => taskArguments[index * 2 + 1] ?? ''), operand };
};

// Node decodes an argument that is not valid UTF-8 with replacement characters, so the path it
// gives names another file than the one the caller meant.
export const isLossyPath = (path: string): boolean => path.includes('\uFFFD');
