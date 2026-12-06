import { delimiter, join } from 'node:path';

import { Effect, FileSystem, Schema } from 'effect';
import type { PlatformError, Scope } from 'effect';
import * as ChildProcess from 'effect/process/ChildProcess';
import type { ChildProcessSpawner } from 'effect/process/ChildProcessSpawner';

import { writeProject } from '../../cli/tests/writeProject.ts';
import { isolatedGitEnvironment, searchPath } from '../src/ocrSmoke/process.ts';
import { runProcess } from '../src/runProcess.ts';
import type { ProcessOutput } from '../src/runProcess.ts';
import { loadWorkflow, stepShell, workflowJob, workflowStep } from './ocrReviewWorkflow.ts';

type TestServices = FileSystem.FileSystem | ChildProcessSpawner | Scope.Scope;
type Environment = Readonly<Record<string, string>>;

interface GithubRun {
  readonly variables?: Environment;
  readonly files?: Readonly<Record<string, string>>;
}

interface ShellScript {
  readonly body: string;
  readonly shell: ReturnType<typeof stepShell>;
}

export const reviewJob = loadWorkflow().pipe(
  Effect.map((workflow) => workflowJob(workflow, 'review')),
);

export const readOutput = (
  root: string,
  name: string,
): Effect.Effect<string | undefined, PlatformError.PlatformError, FileSystem.FileSystem> =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const path = join(root, name);
    const exists = yield* fileSystem.exists(path);

    return exists ? yield* fileSystem.readFileString(path) : undefined;
  });

const localizeOcrPaths = (script: string) => script.replaceAll('/tmp/ocr-', './ocr-');

export const runShell = (
  root: string,
  script: ShellScript,
  variables: Environment,
): Effect.Effect<ProcessOutput, PlatformError.PlatformError, TestServices> =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const scriptPath = join(root, 'step.sh');

    yield* fileSystem.writeFileString(scriptPath, script.body);

    const [executable, ...shellArguments] = script.shell;
    const commandArguments = shellArguments.map((token) => token.replace('{0}', scriptPath));
    const inheritedPath = yield* searchPath;

    const path = [join(root, 'bin'), inheritedPath].join(delimiter);

    const env = {
      ...isolatedGitEnvironment,
      PATH: path,
      ...variables,
    };

    return yield* runProcess(ChildProcess.make(executable, commandArguments, { cwd: root, env }));
  });

export const shellScript = (
  name: string,
): Effect.Effect<ShellScript, PlatformError.PlatformError, FileSystem.FileSystem> =>
  loadWorkflow().pipe(
    Effect.map((workflow) => {
      const job = workflowJob(workflow, 'review');
      const step = workflowStep(job, name);

      if (step.run === undefined) {
        throw new Error(`The ${name} step has no shell script`);
      }

      return { body: localizeOcrPaths(step.run), shell: stepShell(workflow, 'review', name) };
    }),
  );

const readMultilineOutput = (remaining: Iterable<string>, endMarker: string) => {
  const body: string[] = [];

  for (const candidate of remaining) {
    if (candidate === endMarker) {
      return body.join('\n');
    }

    body.push(candidate);
  }

  return undefined;
};

export const githubOutputs = (text: string): ReadonlyMap<string, string> => {
  const values = new Map<string, string>();
  const lines = text.split(/\r?\n/);
  const remaining = lines.values();

  for (const line of remaining) {
    const multiLine = /^([^\s=]+)<<([^\s]+)$/.exec(line);

    if (multiLine?.[1] !== undefined && multiLine[2] !== undefined) {
      const value = readMultilineOutput(remaining, multiLine[2]);

      if (value !== undefined) {
        values.set(multiLine[1], value);
      }

      continue;
    }

    const equals = line.indexOf('=');

    if (equals > 0) {
      values.set(line.slice(0, equals), line.slice(equals + 1));
    }
  }

  return values;
};

const observationSchema = Schema.fromJsonString(
  Schema.Struct({
    output: Schema.Record(Schema.String, Schema.String),
    warnings: Schema.Array(Schema.String),
    failures: Schema.Array(Schema.String),
    summary: Schema.String,
    fetched: Schema.Array(Schema.Number),
    updated: Schema.Array(Schema.Struct({ comment_id: Schema.Number, body: Schema.String })),
    created: Schema.Array(Schema.Struct({ issue_number: Schema.Number, body: Schema.String })),
  }),
);

const githubRunner = `
const state = {output: {}, warnings: [], failures: [], summary: '', fetched: [], updated: [], created: []};
const context = {repo: {owner: 'owner', repo: 'repository'}, payload: {pull_request: {
  number: 7, head: {sha: process.env.EVENT_HEAD}, labels: [],
}}};
const core = {
  info: () => {},
  warning: (line) => state.warnings.push(line),
  setFailed: (line) => { state.failures.push(line); process.exitCode = 1; },
  setOutput: (name, value) => { state.output[name] = String(value); },
  summary: {addRaw: (text) => ({write: async () => { state.summary += text; }})},
};
const github = {rest: {
  pulls: {get: async () => ({data: JSON.parse(process.env.LIVE_PULL || '{}')})},
  issues: {
    getComment: async ({comment_id}) => {
      state.fetched.push(comment_id);
      return {data: {body: process.env.COMMENT_BODY}};
    },
    updateComment: async ({comment_id, body}) => state.updated.push({comment_id, body}),
    createComment: async ({issue_number, body}) => state.created.push({issue_number, body}),
  },
}};
`;

const decodeObservation = Schema.decodeUnknownSync(observationSchema);

export const runGithubStep = (
  name: string,
  { variables, files }: GithubRun = {},
): Effect.Effect<
  ProcessOutput & { root: string; observation: typeof observationSchema.Type },
  PlatformError.PlatformError,
  TestServices
> =>
  Effect.gen(function* () {
    const job = yield* reviewJob;
    const step = workflowStep(job, name);
    const script = step.with?.script;

    if (typeof script !== 'string') {
      throw new TypeError(`The ${name} step has no GitHub script`);
    }

    const body = localizeOcrPaths(script);

    const runner = [
      githubRunner,
      '(async () => {',
      body,
      '})().catch((error) => { console.error(error); process.exitCode = 1; })',
      '  .finally(() => process.stdout.write(JSON.stringify(state)));',
    ].join('\n');

    const root = yield* writeProject({ ...files, 'runner.cjs': runner });

    const output = yield* runProcess(
      ChildProcess.make(process.execPath, ['runner.cjs'], {
        cwd: root,
        env: { ...variables, GITHUB_WORKSPACE: root },
      }),
    );

    return { ...output, root, observation: decodeObservation(output.stdout) };
  });
