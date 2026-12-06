import { Predicate, Result } from 'effect';

import { readJson } from '../readJson.ts';

export type PinnedManifest =
  | { readonly kind: 'unchanged' }
  | { readonly kind: 'changed'; readonly text: string }
  | { readonly kind: 'broken'; readonly reason: string };

type JsonObject = Record<string, unknown>;

type ReadManifest =
  | { readonly kind: 'read'; readonly manifest: JsonObject; readonly fields: readonly JsonObject[] }
  | { readonly kind: 'broken'; readonly reason: string };

export const manifestFile = 'package.json';

const dependencyFields = ['dependencies', 'devDependencies'] as const;

const isJsonObject = (value: unknown): value is JsonObject =>
  Predicate.isObject(value) && !Array.isArray(value);

// The manifest with the dependency fields it declares, which are the fields that hold pins.
const readManifest = (text: string): ReadManifest => {
  const parsed = readJson(text);

  if (Result.isFailure(parsed)) {
    return { kind: 'broken', reason: 'is not valid JSON' };
  }

  if (!isJsonObject(parsed.success)) {
    return { kind: 'broken', reason: 'is not a JSON object' };
  }

  const fields: JsonObject[] = [];

  for (const field of dependencyFields) {
    const dependencies = parsed.success[field];

    if (dependencies === undefined) {
      continue;
    }

    if (!isJsonObject(dependencies)) {
      return { kind: 'broken', reason: `\`${field}\` is not an object` };
    }

    fields.push(dependencies);
  }

  return { kind: 'read', manifest: parsed.success, fields };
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
  const read = readManifest(text);

  if (read.kind === 'broken') {
    return read;
  }

  const before = JSON.stringify(read.manifest);

  for (const dependencies of read.fields) {
    const problem = pinField(dependencies, pins);

    if (problem !== undefined) {
      return { kind: 'broken', reason: problem };
    }
  }

  if (JSON.stringify(read.manifest) === before) {
    return { kind: 'unchanged' };
  }

  return { kind: 'changed', text: `${JSON.stringify(read.manifest, undefined, 2)}\n` };
};

const versionProblems = (
  dependencies: JsonObject,
  pins: Readonly<Record<string, string>>,
): string[] => {
  const declared = Object.entries(pins).filter(([name]) => Object.hasOwn(dependencies, name));
  const unpinned = declared.filter(([name, pinned]) => dependencies[name] !== pinned);

  return unpinned.map(([name, pinned]) => {
    const version = dependencies[name];
    const shown = typeof version === 'string' ? version : JSON.stringify(version);

    return `uses \`${name}\` ${shown}; the pinned version is ${pinned}; run \`stomme sync\``;
  });
};

// A project may leave a stomme package out, but one it declares must have the release's pin.
export const findPackagePinProblems = (
  text: string,
  pins: Readonly<Record<string, string>>,
): string[] => {
  const read = readManifest(text);

  if (read.kind === 'broken') {
    return [read.reason];
  }

  return read.fields.flatMap((dependencies) => versionProblems(dependencies, pins));
};
