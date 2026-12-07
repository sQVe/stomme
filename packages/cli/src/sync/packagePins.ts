import { Result, Schema } from 'effect';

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
  readonly kind: 'broken' | 'mismatch';
  readonly message: string;
}

export const manifestFile = 'package.json';

const dependencyFields = ['dependencies', 'devDependencies'] as const;

const isJsonObject = Schema.is(Schema.Record(Schema.String, Schema.Unknown));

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

// A manifest that parses counts as private even when its dependency fields are broken.
const isPrivateManifest = (text: string): boolean => {
  const parsed = readJson(text);

  if (Result.isFailure(parsed) || !isJsonObject(parsed.success)) {
    return false;
  }

  return parsed.success.private === true;
};

export const inspectPackageManifest = (
  text: string,
  pins: Readonly<Record<string, string>>,
): { privateProject: boolean; problems: PackagePinProblem[] } => {
  const privateProject = isPrivateManifest(text);
  const plan = planPins(text, pins);

  if (plan.kind === 'broken') {
    return { privateProject, problems: [{ kind: 'broken', message: plan.reason }] };
  }

  const problems = plan.changes.map(({ name, version, pinned }): PackagePinProblem => ({
    kind: 'mismatch',
    message: `uses \`${name}\` ${version}; the pinned version is ${pinned}; run \`stomme sync\``,
  }));

  return { privateProject, problems };
};
