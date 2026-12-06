import { Predicate } from 'effect';

export type PinnedManifest =
  | { readonly kind: 'unchanged' }
  | { readonly kind: 'changed'; readonly text: string }
  | { readonly kind: 'broken'; readonly reason: string };

type JsonObject = Record<string, unknown>;

const dependencyFields = ['dependencies', 'devDependencies'] as const;

const isJsonObject = (value: unknown): value is JsonObject =>
  Predicate.isObject(value) && !Array.isArray(value);

const parseJson = (text: string): { readonly value: unknown } | undefined => {
  try {
    return { value: JSON.parse(text) };
  } catch (error) {
    if (!(error instanceof SyntaxError)) {
      throw error;
    }

    return undefined;
  }
};

// Returns the reason the field cannot be pinned, or undefined after pinning it in place.
const pinField = (
  dependencies: JsonObject,
  pins: Readonly<Record<string, string>>,
): string | undefined => {
  for (const [name, pinned] of Object.entries(pins)) {
    if (!Object.hasOwn(dependencies, name)) {
      continue;
    }

    if (typeof dependencies[name] !== 'string') {
      return `\`${name}\` has a version that is not a string`;
    }

    dependencies[name] = pinned;
  }

  return undefined;
};

// Sets each stomme package the project already declares to the release's pin, and adds none.
export const pinPackages = (
  text: string,
  pins: Readonly<Record<string, string>>,
): PinnedManifest => {
  const parsed = parseJson(text);

  if (parsed === undefined) {
    return { kind: 'broken', reason: 'is not valid JSON' };
  }

  if (!isJsonObject(parsed.value)) {
    return { kind: 'broken', reason: 'is not a JSON object' };
  }

  const manifest = parsed.value;
  const before = JSON.stringify(manifest);

  for (const field of dependencyFields) {
    const dependencies = manifest[field];

    if (dependencies === undefined) {
      continue;
    }

    if (!isJsonObject(dependencies)) {
      return { kind: 'broken', reason: `\`${field}\` is not an object` };
    }

    const problem = pinField(dependencies, pins);

    if (problem !== undefined) {
      return { kind: 'broken', reason: problem };
    }
  }

  if (JSON.stringify(manifest) === before) {
    return { kind: 'unchanged' };
  }

  return { kind: 'changed', text: `${JSON.stringify(manifest, undefined, 2)}\n` };
};
