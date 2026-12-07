import { basename } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

import { Result } from 'effect';
import { parse as parseToml, stringify as stringifyToml, TomlError } from 'smol-toml';

import { readJson } from '../readJson.ts';
import { refused } from './initRefusal.ts';
import type { Refused } from './initRefusal.ts';
import { renderJson } from './renderJson.ts';

export interface Fragment {
  readonly owner: string;
  readonly text: string;
}

export type MergedTarget = { readonly kind: 'merged'; readonly text: string } | Refused;

type Table = Record<string, unknown>;

type Merge =
  | { readonly kind: 'merged'; readonly value: unknown }
  | { readonly kind: 'clash'; readonly keys: readonly string[] };

interface Format {
  readonly parse: (text: string) => Result.Result<unknown, string>;
  readonly render: (document: unknown, target: string) => string;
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
    // Formatters keep the JSON.stringify layout for package.json.
    render: (document, target) =>
      basename(target) === 'package.json'
        ? `${JSON.stringify(document, undefined, 2)}\n`
        : renderJson(document),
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
  const items: unknown[] = [];

  for (const item of [...base, ...incoming]) {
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

// The TypeScript base's type-check script is the one value a layer may replace, so a layer with its
// own type checker keeps one type-check pass before the tests.
const replaceableTarget = 'package.json';
const replaceableOwner = 'typescript';
const replaceableKeys = ['scripts', 'typecheck'];

const setsReplaceable = (target: string, value: unknown) =>
  target === replaceableTarget && valueAt(value, replaceableKeys) !== undefined;

const withoutReplaceable = (value: unknown): unknown => {
  if (!isTable(value) || !isTable(value['scripts'])) {
    return value;
  }

  const { typecheck: _replaced, ...scripts } = value['scripts'];

  return { ...value, scripts };
};

// The owner whose value a clash at the keys meets: the replacing layer for the replaced script,
// and otherwise the first earlier fragment that set the keys.
const clashOwner = (
  documents: readonly Document[],
  keys: readonly string[],
  replacer: string | undefined,
) => {
  const atReplaceable = keys.join('.') === replaceableKeys.join('.');

  if (atReplaceable && replacer !== undefined) {
    return replacer;
  }

  return documents.find((document) => valueAt(document.value, keys) !== undefined)?.owner ?? '';
};

const parseFragment = (target: string, format: Format, { owner, text }: Fragment) => {
  const parsed = format.parse(text);

  if (Result.isFailure(parsed)) {
    return refused({ reason: 'invalid-fragment', path: target, owner, problem: parsed.failure });
  }

  return { kind: 'parsed' as const, document: { owner, value: parsed.success } };
};

const parseFragments = (
  target: string,
  format: Format,
  [head, ...tail]: readonly [Fragment, ...Fragment[]],
) => {
  const first = parseFragment(target, format, head);

  if (first.kind === 'refused') {
    return first;
  }

  const documents: [Document, ...Document[]] = [first.document];

  for (const fragment of tail) {
    const parsed = parseFragment(target, format, fragment);

    if (parsed.kind === 'refused') {
      return parsed;
    }

    documents.push(parsed.document);
  }

  return { kind: 'parsed' as const, documents };
};

const mergeDocuments = (target: string, documents: readonly [Document, ...Document[]]) => {
  const [first, ...rest] = documents;
  let merged = first.value;

  let baseSetsReplaceable =
    first.owner === replaceableOwner && setsReplaceable(target, first.value);

  let replacer: string | undefined;

  for (const [index, { owner, value }] of rest.entries()) {
    const replaces = baseSetsReplaceable && setsReplaceable(target, value);
    const base = replaces ? withoutReplaceable(merged) : merged;
    const merge = mergeValues(base, value, []);

    if (merge.kind === 'clash') {
      const earlier = documents.slice(0, index + 1);

      return refused({
        reason: 'merge-clash',
        path: target,
        key: merge.keys.join('.'),
        first: clashOwner(earlier, merge.keys, replacer),
        second: owner,
      });
    }

    if (owner === replaceableOwner && setsReplaceable(target, value)) {
      baseSetsReplaceable = true;
    }

    if (replaces) {
      baseSetsReplaceable = false;
      replacer = owner;
    }

    merged = merge.value;
  }

  return { kind: 'merged' as const, value: merged };
};

// A later fragment never replaces a value an earlier one set, except the one replaceable script, so
// the order of the fragments changes no value.
export const mergeFragments = (
  target: string,
  fragments: readonly [Fragment, ...Fragment[]],
): MergedTarget => {
  const format = formatOf(target);

  if (format === undefined) {
    return refused({ reason: 'merge-target', path: target });
  }

  const parsed = parseFragments(target, format, fragments);

  if (parsed.kind === 'refused') {
    return parsed;
  }

  const merged = mergeDocuments(target, parsed.documents);

  if (merged.kind === 'refused') {
    return merged;
  }

  return { kind: 'merged', text: format.render(sortedKeys(merged.value), target) };
};
