// The strings under `key` in a rule's first option object, or none when the option is absent.
export const stringListOption = (options: readonly unknown[], key: string): readonly string[] => {
  const [first] = options;

  if (typeof first !== 'object' || first === null) {
    return [];
  }

  const list: unknown = Object.entries(first).find(([name]) => name === key)?.[1];

  return Array.isArray(list) ? list.filter((item) => typeof item === 'string') : [];
};
