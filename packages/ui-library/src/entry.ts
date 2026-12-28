import { Cause, Effect, Exit, Schema } from 'effect';

import type { Example } from './example.ts';

export interface Entry {
  readonly example: Example;
  /** The name before the slash, such as `Toolbar`. */
  readonly component: string;
  /** The heading above the component in the menu. */
  readonly group: string;
  /** Where the example is written, from the Vite root, such as `src/kit/button.cases.ts`. */
  readonly file: string;
}

/** The loaded `*.cases.ts` files of each group, by path. */
export type LoadedGroups = Readonly<Record<string, Readonly<Record<string, unknown>>>>;

const selectors = ['click', 'rightClick', 'hover', 'focus'].map((way) =>
  Schema.Struct({ [way]: Schema.String }),
);

/** Nothing outside a function can tell what it takes and returns. */
const isFunction = (value: unknown): value is Example['mount'] => typeof value === 'function';

const pixels = Schema.Finite.check(Schema.isInt(), Schema.isGreaterThan(0));

const exampleSchema = Schema.Struct({
  name: Schema.String,
  shows: Schema.String,
  width: Schema.optional(Schema.Literals(['narrow', 'wide', 'full'])),
  widths: Schema.optional(Schema.Array(pixels)),
  opens: Schema.optional(Schema.Union(selectors)),
  mount: Schema.declare(isFunction, { expected: 'a function' }),
  check: Schema.optional(Schema.declare(Effect.isEffect, { expected: 'an Effect' })),
  marks: Schema.optional(Schema.declare(isFunction, { expected: 'a function' })),
});

const entrySchema = Schema.Struct({
  example: exampleSchema,
  component: Schema.String,
  group: Schema.String,
  file: Schema.String,
});

const isExamples: (value: unknown) => boolean = Schema.is(Schema.Array(exampleSchema));
const isValidList: (value: unknown) => boolean = Schema.is(Schema.Array(entrySchema));

const isListOfExamples = (value: unknown): value is readonly Example[] => isExamples(value);

export const isEntries = (value: unknown): value is readonly Entry[] => isValidList(value);

const decode = Schema.decodeUnknownExit(Schema.Array(exampleSchema));

const problemIn = (examples: readonly unknown[]) => {
  const decoded = decode(examples);

  const errors = Exit.isFailure(decoded) ? Cause.prettyErrors(decoded.cause) : [];

  return errors.map(({ message }) => message.replaceAll(/\s+/gu, ' ')).join(' ');
};

const examplesIn = (path: string, file: unknown): readonly Example[] => {
  if (typeof file === 'object' && file !== null && 'examples' in file) {
    const { examples } = file;

    if (isListOfExamples(examples)) {
      return examples;
    }

    if (Array.isArray(examples)) {
      throw new TypeError(`${path} holds an example that is not right. ${problemIn(examples)}`);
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
    const examples = Object.entries(files).flatMap(([path, file]) =>
      examplesIn(path, file).map((example) => ({ example, file: path.replace(/^\//u, '') })),
    );

    return examples
      .map(({ example, file }): Entry => {
        const [component = example.name] = example.name.split('/');

        return { example, component, group, file };
      })
      .toSorted((first, second) => first.component.localeCompare(second.component));
  });

  checkNames(entries);

  return entries;
};
