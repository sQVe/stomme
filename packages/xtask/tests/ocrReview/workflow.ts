import { join } from 'node:path';

import { Effect, FileSystem, Schema } from 'effect';
import type { PlatformError } from 'effect';
import { parse } from 'yaml';

import { repositoryRoot } from '../../src/repositoryRoot.ts';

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
  concurrency: Schema.optional(valuesSchema),
});

const workflowSchema = Schema.Struct({
  defaults: Schema.optional(defaultsSchema),
  jobs: Schema.Record(Schema.String, jobSchema),
});

type Workflow = typeof workflowSchema.Type;

export const readWorkflow = (source: string): Workflow =>
  Schema.decodeUnknownSync(workflowSchema)(parse(source));

export const loadWorkflow = (
  path = '.github/workflows/ocr-review.yml',
): Effect.Effect<Workflow, PlatformError.PlatformError, FileSystem.FileSystem> =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const source = yield* fileSystem.readFileString(join(repositoryRoot, path));

    return readWorkflow(source);
  });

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

type BashShell = readonly ['bash', ...string[]];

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
