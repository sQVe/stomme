export const classifyContent = (
  actual: string,
  expected: string | undefined,
  recorded: string | undefined,
): 'synced' | 'unrecorded' | 'stale' | 'edited' => {
  if (actual === expected) {
    return 'synced';
  }

  if (recorded === undefined) {
    return 'unrecorded';
  }

  return actual === recorded ? 'stale' : 'edited';
};
