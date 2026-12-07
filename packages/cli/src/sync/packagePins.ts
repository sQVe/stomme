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

interface PinChange {
  readonly dependencies: JsonObject;
  readonly name: string;
  readonly version: string;
  readonly pinned: string;
}

type PinPlan =
  | {
      readonly kind: 'planned';
      readonly manifest: JsonObject;
      readonly changes: readonly PinChange[];
    }
  | Extract<ReadManifest, { readonly kind: 'broken' }>;

interface PackagePinProblem {
  readonly kind: 'broken' | 'mismatch' | 'retired';
  readonly message: string;
}

export const manifestFile = 'package.json';

const dependencyFields = ['dependencies', 'devDependencies'] as const;

// A retired name is stale in any field that names a dependency, not only in the pinned ones.
const declaringFields = [...dependencyFields, 'optionalDependencies', 'peerDependencies'] as const;

// `stomme sync` does not swap a retired name, so the project must replace it by hand.
const retiredPackages: Readonly<Record<string, string>> = {
  '@sqve/stomme-ts-style': '@sqve/stomme-style',
  '@sqve/stomme-ts-imports': '@sqve/stomme-style',
};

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

const planPins = (text: string, pins: Readonly<Record<string, string>>): PinPlan => {
  const read = readManifest(text);

  if (read.kind === 'broken') {
    return read;
  }

  const changes: PinChange[] = [];
  const pinnedPackages = Object.entries(pins);

  for (const dependencies of read.fields) {
    for (const [name, pinned] of pinnedPackages) {
      if (!Object.hasOwn(dependencies, name)) {
        continue;
      }

      const version = dependencies[name];

      if (typeof version !== 'string') {
        return { kind: 'broken', reason: `\`${name}\` has a version that is not a string` };
      }

      if (version !== pinned) {
        changes.push({ dependencies, name, version, pinned });
      }
    }
  }

  return { kind: 'planned', manifest: read.manifest, changes };
};

// Sets each stomme package the project already declares to the release's pin, and adds none.
export const pinPackages = (
  text: string,
  pins: Readonly<Record<string, string>>,
): PinnedManifest => {
  const plan = planPins(text, pins);

  if (plan.kind === 'broken') {
    return plan;
  }

  if (plan.changes.length === 0) {
    return { kind: 'unchanged' };
  }

  for (const { dependencies, name, pinned } of plan.changes) {
    dependencies[name] = pinned;
  }

  return { kind: 'changed', text: `${JSON.stringify(plan.manifest, undefined, 2)}\n` };
};

const retiredProblems = (manifest: JsonObject): PackagePinProblem[] => {
  const problems: PackagePinProblem[] = [];

  for (const field of declaringFields) {
    const dependencies = manifest[field];

    if (!isJsonObject(dependencies)) {
      continue;
    }

    for (const [name, replacement] of Object.entries(retiredPackages)) {
      if (Object.hasOwn(dependencies, name)) {
        problems.push({
          kind: 'retired',
          message: `uses the retired \`${name}\`; replace it with \`${replacement}\``,
        });
      }
    }
  }

  return problems;
};

// A project may leave a stomme package out, but one it declares must have the release's pin and
// its current name.
export const findPackagePinProblems = (
  text: string,
  pins: Readonly<Record<string, string>>,
): PackagePinProblem[] => {
  const plan = planPins(text, pins);

  if (plan.kind === 'broken') {
    return [{ kind: 'broken', message: plan.reason }];
  }

  const mismatches = plan.changes.map(({ name, version, pinned }): PackagePinProblem => ({
    kind: 'mismatch',
    message: `uses \`${name}\` ${version}; the pinned version is ${pinned}; run \`stomme sync\``,
  }));

  return [...mismatches, ...retiredProblems(plan.manifest)];
};
