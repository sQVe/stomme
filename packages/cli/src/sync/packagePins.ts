import { Result, Schema } from 'effect';

import { readJson } from '../readJson.ts';

export type PinnedManifest =
  | { readonly kind: 'unchanged' }
  | { readonly kind: 'changed'; readonly text: string }
  | { readonly kind: 'broken'; readonly reason: string };

type JsonObject = Record<string, unknown>;

interface Broken {
  readonly kind: 'broken';
  readonly reason: string;
}

type ParsedManifest = { readonly kind: 'parsed'; readonly manifest: JsonObject } | Broken;

type DependencyFieldName = (typeof dependencyFields)[number];

interface DependencyField {
  readonly field: DependencyFieldName;
  readonly dependencies: JsonObject;
}

type DependencyFields =
  | { readonly kind: 'read'; readonly fields: readonly DependencyField[] }
  | Broken;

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
      readonly fields: readonly DependencyField[];
      readonly changes: readonly PinChange[];
    }
  | Broken;

interface PackagePinProblem {
  readonly kind: 'broken' | 'mismatch';
  readonly message: string;
}

type CliPinCheck = { readonly kind: 'checked'; readonly problems: PackagePinProblem[] } | Broken;

export const manifestFile = 'package.json';

const cliPackage = '@sqve/stomme';

const dependencyFields = ['dependencies', 'devDependencies'] as const;

const isJsonObject = Schema.is(Schema.Record(Schema.String, Schema.Unknown));

const parseManifest = (text: string): ParsedManifest => {
  const parsed = readJson(text);

  if (Result.isFailure(parsed)) {
    return { kind: 'broken', reason: 'is not valid JSON' };
  }

  if (!isJsonObject(parsed.success)) {
    return { kind: 'broken', reason: 'is not a JSON object' };
  }

  return { kind: 'parsed', manifest: parsed.success };
};

// The dependency fields the manifest declares, which are the fields that hold pins.
const readDependencyFields = (manifest: JsonObject): DependencyFields => {
  const fields: DependencyField[] = [];

  for (const field of dependencyFields) {
    const dependencies = manifest[field];

    if (dependencies === undefined) {
      continue;
    }

    if (!isJsonObject(dependencies)) {
      return { kind: 'broken', reason: `\`${field}\` is not an object` };
    }

    fields.push({ field, dependencies });
  }

  return { kind: 'read', fields };
};

const planPins = (manifest: JsonObject, pins: Readonly<Record<string, string>>): PinPlan => {
  const read = readDependencyFields(manifest);

  if (read.kind === 'broken') {
    return read;
  }

  const changes: PinChange[] = [];
  const pinnedPackages = Object.entries(pins);

  for (const { dependencies } of read.fields) {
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

  return { kind: 'planned', manifest, fields: read.fields, changes };
};

// Sets each pinned package the project already declares to the release's pin, and adds none.
export const pinPackages = (
  text: string,
  pins: Readonly<Record<string, string>>,
): PinnedManifest => {
  const parsed = parseManifest(text);

  if (parsed.kind === 'broken') {
    return parsed;
  }

  const plan = planPins(parsed.manifest, pins);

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

// Reusable workflows read `@sqve/stomme` only from `devDependencies` as an exact version.
const checkCliPin = (fields: readonly DependencyField[], cliVersion: string): CliPinCheck => {
  const problems: PackagePinProblem[] = [];

  for (const { field, dependencies } of fields) {
    if (!Object.hasOwn(dependencies, cliPackage)) {
      continue;
    }

    const version = dependencies[cliPackage];

    if (typeof version !== 'string') {
      return { kind: 'broken', reason: `\`${cliPackage}\` has a version that is not a string` };
    }

    if (field === 'dependencies') {
      problems.push({
        kind: 'mismatch',
        message: `declares \`${cliPackage}\` under \`dependencies\`; move it to \`devDependencies\` at exact version ${cliVersion}`,
      });
    } else if (version !== cliVersion) {
      problems.push({
        kind: 'mismatch',
        message: `uses \`${cliPackage}\` ${version}; pin it to the exact version ${cliVersion}`,
      });
    }
  }

  return { kind: 'checked', problems };
};

export const inspectPackageManifest = (
  text: string,
  pins: Readonly<Record<string, string>>,
  cliVersion: string,
): { privateProject: boolean; problems: PackagePinProblem[] } => {
  const parsed = parseManifest(text);

  if (parsed.kind === 'broken') {
    return { privateProject: false, problems: [{ kind: 'broken', message: parsed.reason }] };
  }

  // A manifest that parses keeps its private flag even when its dependency fields are broken.
  const privateProject = parsed.manifest.private === true;
  const plan = planPins(parsed.manifest, pins);

  if (plan.kind === 'broken') {
    return { privateProject, problems: [{ kind: 'broken', message: plan.reason }] };
  }

  const cliCheck = checkCliPin(plan.fields, cliVersion);

  if (cliCheck.kind === 'broken') {
    return { privateProject, problems: [{ kind: 'broken', message: cliCheck.reason }] };
  }

  const pinProblems = plan.changes.map(({ name, version, pinned }): PackagePinProblem => ({
    kind: 'mismatch',
    message: `uses \`${name}\` ${version}; the pinned version is ${pinned}; run \`stomme sync\``,
  }));

  return { privateProject, problems: [...pinProblems, ...cliCheck.problems] };
};
