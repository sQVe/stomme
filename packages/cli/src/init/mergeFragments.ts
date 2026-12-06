import { isDeepStrictEqual } from 'node:util';

import { Result } from 'effect';
import { parse as parseToml, stringify as stringifyToml, TomlError } from 'smol-toml';

import { readJson } from '../readJson.ts';
import type { InitRefusalDetail } from './initRefusal.ts';

export interface Fragment {
  readonly owner: string;
  readonly text: string;
}

export type MergedTarget =
  | { readonly kind: 'merged'; readonly text: string }
  | { readonly kind: 'refused'; readonly refusal: InitRefusalDetail };

type Table = Record<string, unknown>;

type Merge =
  | { readonly kind: 'merged'; readonly value: unknown }
  | { readonly kind: 'clash'; readonly keys: readonly string[] };

interface Format {
  readonly parse: (text: string) => Result.Result<unknown, string>;
  readonly render: (document: unknown) => string;
}

interface Document {
  readonly owner: string;
  readonly value: unknown;
}

const readToml = (text: string): Result.Result<unknown, string> => {
  try {
    // Big integers keep an integer apart from a float with the same value.
    return Result.succeed(parseToml(text, { integersAsBigInt: true }));
  } catch (error) {
    if (!(error instanceof TomlError)) {
      throw error;
    }

    const [summary = ''] = error.message.split('\n');

    return Result.fail(summary);
  }
};

const formats: Readonly<Record<string, Format>> = {
  '.json': {
    parse: readJson,
    render: (document) => `${JSON.stringify(document, undefined, 2)}\n`,
  },
  '.toml': {
    parse: readToml,
    render: (document) => stringifyToml(document, { numbersAsFloat: true }),
  },
};

const formatOf = (target: string) =>
  Object.entries(formats).find(([extension]) => target.endsWith(extension))?.[1];

const isTable = (value: unknown): value is Table => {
  const isObject = typeof value === 'object' && value !== null;

  return isObject && !Array.isArray(value) && !(value instanceof Date);
};

const mergeArrays = (base: readonly unknown[], incoming: readonly unknown[]) => {
  const items = [...base];

  for (const item of incoming) {
    if (!items.some((existing) => isDeepStrictEqual(existing, item))) {
      items.push(item);
    }
  }

  return items;
};

const mergeValues = (base: unknown, incoming: unknown, keys: readonly string[]): Merge => {
  if (Array.isArray(base) && Array.isArray(incoming)) {
    return { kind: 'merged', value: mergeArrays(base, incoming) };
  }

  if (!isTable(base) || !isTable(incoming)) {
    return isDeepStrictEqual(base, incoming)
      ? { kind: 'merged', value: base }
      : { kind: 'clash', keys };
  }

  const merged = new Map(Object.entries(base));

  for (const [key, value] of Object.entries(incoming)) {
    const child: Merge = merged.has(key)
      ? mergeValues(merged.get(key), value, [...keys, key])
      : { kind: 'merged', value };

    if (child.kind === 'clash') {
      return child;
    }

    merged.set(key, child.value);
  }

  return { kind: 'merged', value: Object.fromEntries(merged) };
};

const sortedKeys = (value: unknown): unknown => {
  if (Array.isArray(value)) {
    return value.map((item) => sortedKeys(item));
  }

  if (!isTable(value)) {
    return value;
  }

  const entries = Object.entries(value).toSorted(([left], [right]) => (left < right ? -1 : 1));

  return Object.fromEntries(entries.map(([key, item]) => [key, sortedKeys(item)]));
};

const valueAt = (document: unknown, keys: readonly string[]): unknown =>
  keys.reduce<unknown>((value, key) => (isTable(value) ? value[key] : undefined), document);

const parseFragments = (target: string, format: Format, fragments: readonly Fragment[]) => {
  const documents: Document[] = [];

  for (const { owner, text } of fragments) {
    const parsed = format.parse(text);

    if (Result.isFailure(parsed)) {
      const refusal: InitRefusalDetail = {
        reason: 'invalid-fragment',
        path: target,
        owner,
        problem: parsed.failure,
      };

      return { kind: 'refused' as const, refusal };
    }

    documents.push({ owner, value: parsed.success });
  }

  return { kind: 'parsed' as const, documents };
};

// A later fragment never replaces a value an earlier one set, so the order of the fragments
// changes no value. Expects at least one fragment.
export const mergeFragments = (target: string, fragments: readonly Fragment[]): MergedTarget => {
  const format = formatOf(target);

  if (format === undefined) {
    return { kind: 'refused', refusal: { reason: 'merge-target', path: target } };
  }

  const parsed = parseFragments(target, format, fragments);

  if (parsed.kind === 'refused') {
    return parsed;
  }

  const [first, ...rest] = parsed.documents;
  let merged = first?.value;

  for (const [index, { owner, value }] of rest.entries()) {
    const merge = mergeValues(merged, value, []);

    if (merge.kind === 'clash') {
      const { keys } = merge;
      const earlier = parsed.documents.slice(0, index + 1);
      const setter = earlier.find((document) => valueAt(document.value, keys) !== undefined);

      return {
        kind: 'refused',
        refusal: {
          reason: 'merge-clash',
          path: target,
          key: keys.join('.'),
          first: setter?.owner ?? '',
          second: owner,
        },
      };
    }

    merged = merge.value;
  }

  return { kind: 'merged', text: format.render(sortedKeys(merged)) };
};
