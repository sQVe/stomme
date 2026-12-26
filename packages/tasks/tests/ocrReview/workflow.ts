import { join } from 'node:path';

import { Effect, FileSystem, Schema } from 'effect';
import type { PlatformError } from 'effect';
import { parse } from 'yaml';

import { repositoryRoot } from '../../src/repositoryRoot.ts';

type BashShell = readonly ['bash', ...string[]];

const defaultsSchema = Schema.Struct({
  run: Schema.optional(Schema.Struct({ shell: Schema.optional(Schema.String) })),
});

const valuesSchema = Schema.Record(Schema.String, Schema.Unknown);

const stepSchema = Schema.Struct({
  name: Schema.optional(Schema.String),
  id: Schema.optional(Schema.String),
  if: Schema.optional(Schema.String),
  shell: Schema.optional(Schema.String),
  run: Schema.optional(Schema.String),
  uses: Schema.optional(Schema.String),
  env: Schema.optional(valuesSchema),
  with: Schema.optional(valuesSchema),
});

const jobSchema = Schema.Struct({
  defaults: Schema.optional(defaultsSchema),
  steps: Schema.optional(Schema.Array(stepSchema)),
  permissions: Schema.optional(Schema.Unknown),
  if: Schema.optional(Schema.String),
  env: Schema.optional(valuesSchema),
  uses: Schema.optional(Schema.String),
  with: Schema.optional(valuesSchema),
  secrets: Schema.optional(valuesSchema),
  concurrency: Schema.optional(valuesSchema),
});

const callSchema = Schema.Struct({
  workflow_call: Schema.optional(
    Schema.Struct({
      inputs: Schema.optional(Schema.Record(Schema.String, valuesSchema)),
      secrets: Schema.optional(Schema.Record(Schema.String, valuesSchema)),
    }),
  ),
});

const workflowSchema = Schema.Struct({
  on: Schema.optional(Schema.Union([Schema.String, callSchema])),
  defaults: Schema.optional(defaultsSchema),
  jobs: Schema.Record(Schema.String, jobSchema),
});

type Workflow = typeof workflowSchema.Type;

export const readWorkflow = (source: string): Workflow =>
  Schema.decodeUnknownSync(workflowSchema)(parse(source));

export const readRepositoryFile = Effect.fn('readRepositoryFile')(function* (
  path?: string,
): Effect.fn.Return<string, PlatformError.PlatformError, FileSystem.FileSystem> {
  const fileSystem = yield* FileSystem.FileSystem;

  return yield* fileSystem.readFileString(
    join(repositoryRoot, path ?? '.github/workflows/ocr-review.yml'),
  );
});

export const loadWorkflow = (
  path?: string,
): Effect.Effect<Workflow, PlatformError.PlatformError, FileSystem.FileSystem> =>
  readRepositoryFile(path).pipe(Effect.map(readWorkflow));

export const callInput = (workflow: Workflow, name: string): unknown =>
  typeof workflow.on === 'string' ? undefined : workflow.on?.workflow_call?.inputs?.[name];

export const defaultProviders = (workflow: Workflow): string => {
  const input = callInput(workflow, 'providers');

  return Schema.decodeUnknownSync(Schema.Struct({ default: Schema.String }))(input).default;
};

export const callSecret = (workflow: Workflow, name: string): unknown =>
  typeof workflow.on === 'string' ? undefined : workflow.on?.workflow_call?.secrets?.[name];

export const workflowJob = (workflow: Workflow, name: string): typeof jobSchema.Type => {
  const job = workflow.jobs[name];

  if (job === undefined) {
    throw new Error(`The workflow has no job named ${name}`);
  }

  return job;
};

export const workflowStep = (job: typeof jobSchema.Type, name: string): typeof stepSchema.Type => {
  const step = job.steps?.find((candidate) => candidate.name === name);

  if (step === undefined) {
    throw new Error(`The workflow has no step named ${name}`);
  }

  return step;
};

const implicitShell: BashShell = ['bash', '-e', '{0}'];
const explicitBash: BashShell = ['bash', '--noprofile', '--norc', '-eo', 'pipefail', '{0}'];

export const stepShell = (workflow: Workflow, jobName: string, name: string): BashShell => {
  const job = workflowJob(workflow, jobName);

  if (workflow.defaults?.run?.shell !== undefined || job.defaults?.run?.shell !== undefined) {
    throw new Error(`The harness does not support defaults.run.shell for ${jobName}`);
  }

  const shell = workflowStep(job, name).shell;

  if (shell === undefined) {
    return implicitShell;
  }

  if (shell === 'bash') {
    return explicitBash;
  }

  if (!/^bash\s+.*\{0\}$/.test(shell)) {
    throw new Error(`The harness needs a Bash shell template ending in {0}: ${shell}`);
  }

  const [, ...shellArguments] = shell.trim().split(/\s+/);

  return ['bash', ...shellArguments];
};
