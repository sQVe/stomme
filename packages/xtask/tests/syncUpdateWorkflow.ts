import { join } from 'node:path';

import { Effect, FileSystem, Schema } from 'effect';
import { parse } from 'yaml';

import { runOnDisk } from '../../cli/tests/runOnDisk.ts';
import { repositoryRoot } from '../src/repositoryRoot.ts';

interface PackageCommandStep {
  readonly name?: string | undefined;
  readonly run?: string | undefined;
  readonly uses?: string | undefined;
  readonly with?: Readonly<Record<string, unknown>> | undefined;
}

export const syncWorkflowPath = '.github/workflows/sync-update.yml';
export const updateBranch = 'refs/heads/renovate/stomme';

const stringMap = Schema.Record(Schema.String, Schema.String);
const unknownFields = Schema.Record(Schema.String, Schema.Unknown);

const stepFields = Schema.Struct({
  id: Schema.optionalKey(Schema.String),
  name: Schema.optionalKey(Schema.String),
  uses: Schema.optionalKey(Schema.String),
  run: Schema.optionalKey(Schema.String),
  if: Schema.optionalKey(Schema.String),
  env: Schema.optionalKey(stringMap),
  with: Schema.optionalKey(unknownFields),
});

const stepSchema = Schema.StructWithRest(stepFields, [unknownFields]);

const jobFields = Schema.Struct({
  steps: Schema.Array(stepSchema),
  outputs: Schema.optionalKey(stringMap),
  permissions: Schema.optionalKey(stringMap),
  needs: Schema.optionalKey(Schema.Union([Schema.String, Schema.Array(Schema.String)])),
  if: Schema.optionalKey(Schema.String),
});

const jobSchema = Schema.StructWithRest(jobFields, [unknownFields]);

const callSchema = Schema.Struct({
  inputs: Schema.optionalKey(unknownFields),
});

const concurrencySchema = Schema.Struct({
  group: Schema.String,
  'cancel-in-progress': Schema.Boolean,
});

const workflowSchema = Schema.Struct({
  concurrency: Schema.optionalKey(concurrencySchema),
  on: Schema.Struct({ workflow_call: callSchema }),
  permissions: Schema.optionalKey(stringMap),
  jobs: Schema.StructWithRest(Schema.Struct({ sync: jobSchema, push: jobSchema }), [
    Schema.Record(Schema.String, jobSchema),
  ]),
});

const decodeWorkflow = Schema.decodeUnknownSync(workflowSchema);

type WorkflowStep = typeof stepSchema.Type;

export const stepLabel = (step: WorkflowStep): string | undefined =>
  step.id ?? step.name ?? step.uses?.split('@')[0];

export const readSyncWorkflow = (): Promise<typeof workflowSchema.Type> =>
  runOnDisk(
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const source = yield* fileSystem.readFileString(join(repositoryRoot, syncWorkflowPath));
      const document: unknown = parse(source);

      return decodeWorkflow(document);
    }),
  );

const packageManager = /(?:^|[\s;&|(])(?:npm|npx|pnpm|bun|yarn)(?=$|[\s;&|()<>])/u;

const packageManagerSetup =
  /\/setup-(?:node|npm|pnpm|bun|yarn|corepack)@|^(?:npm|pnpm|bun|yarn|yarnpkg|corepack)\/action-setup@/iu;

const installInput = /^(?:run[-_])?install$/iu;

const setupInstallCommands = ({ uses, with: inputs }: PackageCommandStep): string[] => {
  if (uses === undefined || !packageManagerSetup.test(uses)) {
    return [];
  }

  return Object.keys(inputs ?? {})
    .filter((input) => installInput.test(input))
    .map((input) => `${uses} ${input}`);
};

export const packageCommands = (
  steps: readonly PackageCommandStep[],
): (readonly [string | undefined, string])[] =>
  steps.flatMap((step) => {
    const lines = (step.run ?? '')
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => !line.startsWith('#') && packageManager.test(line));

    return [...lines, ...setupInstallCommands(step)].map((line) => [step.name, line] as const);
  });

export const workflowStep = (steps: readonly WorkflowStep[], label: string): WorkflowStep => {
  const step = steps.find((candidate) => stepLabel(candidate) === label);

  if (step === undefined) {
    throw new Error(`${syncWorkflowPath}: missing step ${label}`);
  }

  return step;
};

export const stepScript = (steps: readonly WorkflowStep[], label: string): string => {
  const { run } = workflowStep(steps, label);

  if (run === undefined) {
    throw new Error(`${syncWorkflowPath}: missing run script for ${label}`);
  }

  return run;
};
