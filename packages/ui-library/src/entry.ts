import type { Example } from './example.ts';

export interface Entry {
  readonly example: Example;
  /** The name before the slash, such as `Toolbar`. */
  readonly component: string;
  /** The heading above the component in the menu. */
  readonly group: string;
}

/** The loaded `*.cases.ts` files of each group, by path. */
export type LoadedGroups = Readonly<Record<string, Readonly<Record<string, unknown>>>>;

const isListOfExamples = (value: unknown): value is readonly Example[] => Array.isArray(value);

const examplesIn = (path: string, file: unknown): readonly Example[] => {
  if (typeof file === 'object' && file !== null && 'examples' in file) {
    const { examples } = file;

    if (isListOfExamples(examples)) {
      return examples;
    }
  }

  throw new TypeError(`${path} must export a list named \`examples\`.`);
};

const checkNames = (entries: readonly Entry[]) => {
  const seen = new Set<string>();

  for (const { example } of entries) {
    const { name } = example;

    if (!/^[^/]+\/[^/]+$/u.test(name)) {
      throw new Error(`"${name}" must name a component and a state, such as "Button/disabled".`);
    }

    if (seen.has(name)) {
      throw new Error(`Two examples have the name "${name}".`);
    }

    seen.add(name);
  }
};

/** The examples of every group, with the components of a group in order of name. */
export const entriesOf = (groups: LoadedGroups): readonly Entry[] => {
  const entries = Object.entries(groups).flatMap(([group, files]) => {
    const examples = Object.entries(files).flatMap(([path, file]) => examplesIn(path, file));

    return examples
      .map((example): Entry => {
        const [component = example.name] = example.name.split('/');

        return { example, component, group };
      })
      .toSorted((first, second) => first.component.localeCompare(second.component));
  });

  checkNames(entries);

  return entries;
};
