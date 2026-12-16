import { delimiter, dirname } from 'node:path';

import { NodeServices } from '@effect/platform-node';
import { expect, it } from '@effect/vitest';
import { Effect, Schema } from 'effect';

import { fileExists, readText } from '../../cli/tests/fileTree.ts';
import { spawnedTestTimeout } from '../../cli/tests/spawnedTestTimeout.ts';
import { writeProject } from '../../cli/tests/writeProject.ts';
import { searchPath } from '../src/ocrSmoke/process.ts';
import { runProcess } from '../src/release/runProcess.ts';
import { repositoryRoot } from '../src/repositoryRoot.ts';
import { fakeTool } from './fakeTool.ts';

const workflowFile = '.github/workflows/package-release.yml';

const scriptsSchema = Schema.fromJsonString(
  Schema.Struct({ scripts: Schema.Record(Schema.String, Schema.String) }),
);

const pnpmScriptCall = /\bpnpm[\s\\]+(?:(?:--silent|-s)[\s\\]+)?(?:run[\s\\]+)?([a-z][\w:-]*)/gu;

const stepScript = (workflow: string, name: string) => {
  const [, namedStep] = workflow.split(`      - name: ${name}\n`);
  const [step] = namedStep?.split(/\n      - (?:name|uses): /u) ?? [];
  const [, script] = step?.split('        run: |\n') ?? [];

  if (script === undefined) {
    throw new Error(`The step ${name} has no shell script.`);
  }

  return script;
};

const runStep = (script: string, cwd: string, env: Record<string, string>) =>
  runProcess('bash', ['--noprofile', '--norc', '-eo', 'pipefail', '-c', script], { cwd, env });

const pack = Effect.fn('pack')(function* (gitBody: string) {
  const workflow = yield* readText(repositoryRoot, workflowFile);
  const folder = yield* writeProject({ outputs: '' });
  const git = yield* fakeTool(gitBody, 'git');
  const pnpm = yield* fakeTool('printf "%s\\n" "$*" > packed', 'pnpm');
  const toolPath = [dirname(git), dirname(pnpm), yield* searchPath].join(delimiter);
  const script = stepScript(workflow, 'Pack the release');

  const result = yield* runStep(script, folder, {
    PATH: toolPath,
    TAG: 'v1.2.3',
    COMMIT: 'tag-object',
    RUNNER_TEMP: folder,
    GITHUB_OUTPUT: `${folder}/outputs`,
  });

  const packed = yield* fileExists(folder, 'packed');

  return {
    result,
    packed: packed ? yield* readText(folder, 'packed') : undefined,
    outputs: yield* readText(folder, 'outputs'),
  };
});

it.effect(
  'the pack job refuses a tag outside main before it packs',
  () =>
    Effect.gen(function* () {
      const { result, packed } = yield* pack(
        'case "$1" in rev-parse) echo off-main-commit ;; *) exit 1 ;; esac',
      );

      expect(result.exitCode).toBe(1);
      expect(result.output).toContain('is not an ancestor of origin/main');
      expect(packed).toBeUndefined();
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect(
  'the pack job packs and exports the commit of an annotated tag',
  () =>
    Effect.gen(function* () {
      const { result, packed, outputs } = yield* pack(`case "$*" in
  'rev-parse --verify refs/tags/v1.2.3^{commit}') echo release-commit ;;
  'merge-base --is-ancestor release-commit refs/remotes/origin/main') exit 0 ;;
  'merge-base --is-ancestor tag-object refs/remotes/origin/main') exit 0 ;;
  *) exit 1 ;;
esac`);

      expect(result.exitCode).toBe(0);
      expect(packed).toContain('release-pack --tag v1.2.3 --commit release-commit');
      expect(outputs).toBe('commit=release-commit\n');
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect('the workflow runs only pnpm scripts that the root package defines', () =>
  Effect.gen(function* () {
    const manifest = yield* readText(repositoryRoot, 'package.json');
    const workflow = yield* readText(repositoryRoot, workflowFile);
    const scripts = yield* Schema.decodeEffect(scriptsSchema)(manifest);

    const called = [...workflow.matchAll(pnpmScriptCall)]
      .map((match) => match[1])
      .filter((name) => name !== 'install');

    const undefinedScripts = called.filter(
      (name) => name === undefined || !(name in scripts.scripts),
    );

    expect(called).toContain('task');
    expect(undefinedScripts).toEqual([]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('the pack job replaces the tarballs artifact on a rerun', () =>
  Effect.gen(function* () {
    const workflow = yield* readText(repositoryRoot, workflowFile);
    const [, upload] = workflow.split('      - uses: actions/upload-artifact@');
    const [step] = upload?.split('\n\n') ?? [];

    expect(step).toContain('name: tarballs');
    expect(step).toMatch(/^          overwrite: true$/mu);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('the gate job checks the workflow pins against the commit from Pack', () =>
  Effect.gen(function* () {
    const workflow = yield* readText(repositoryRoot, workflowFile);
    const [, pin] = workflow.split('      - name: Check the workflow pins of a new project\n');
    const [pinStep] = pin?.split('\n      - name: ') ?? [];

    expect(pinStep).toMatch(/COMMIT: \$\{\{ needs\.pack\.outputs\.commit \}\}/u);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('the publish job waits for the full check of the tagged repository', () =>
  Effect.gen(function* () {
    const workflow = yield* readText(repositoryRoot, workflowFile);
    const tools = yield* readText(repositoryRoot, 'mise.toml');
    const [, publish] = workflow.split('\n  publish:\n');

    expect(publish).toContain('needs: [pack, gate, check]');

    const [, check] = workflow.split('\n  check:\n');
    const [checkJob] = check?.split('\n  publish:\n') ?? [];

    expect(checkJob).toContain("if: github.ref_type == 'tag'");
    expect(checkJob).toContain('run: sh scripts/setup-checks.sh\n');
    expect(checkJob).toContain('run: mise exec -- pnpm run check\n');
    expect(tools).toMatch(/^bun = "\d+\.\d+\.\d+"$/mu);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('the publish job runs in the release environment', () =>
  Effect.gen(function* () {
    const workflow = yield* readText(repositoryRoot, workflowFile);
    const [, publish] = workflow.split('\n  publish:\n');
    const [publishHeader] = publish?.split('\n    steps:\n') ?? [];

    expect(publishHeader).toContain('\n    environment: release\n');
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('the release workflow starts on stable version tags', () =>
  Effect.gen(function* () {
    const workflow = yield* readText(repositoryRoot, workflowFile);
    const tagFilter = workflow.split('\n').find((line) => line.startsWith('    tags: '));

    expect(tagFilter).toBe("    tags: ['v[0-9]+.[0-9]+.[0-9]+']");
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect(
  'the publish job passes the release commit to GitHub',
  () =>
    Effect.gen(function* () {
      const workflow = yield* readText(repositoryRoot, workflowFile);
      const folder = yield* writeProject({});
      const gh = yield* fakeTool('if [ "$2" = view ]; then exit 1; fi\nprintf "%s\\n" "$*"', 'gh');
      const jq = yield* fakeTool('exit 0', 'jq');
      const toolPath = [dirname(gh), dirname(jq), yield* searchPath].join(delimiter);
      const script = stepScript(workflow, 'Create the GitHub Release');

      const result = yield* runStep(script, folder, {
        PATH: toolPath,
        TAG: 'v1.2.3',
        COMMIT: 'release-commit',
        RUNNER_TEMP: folder,
      });

      expect(result.exitCode).toBe(0);
      expect(result.output).toContain('release create v1.2.3 --verify-tag --target release-commit');
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

const publish = Effect.fn('publish')(function* (view: string, publishes = true) {
  const workflow = yield* readText(repositoryRoot, workflowFile);
  const tarballs = yield* writeProject({});
  const row = `@sqve/stomme\\t1.2.3\\tsqve-stomme-1.2.3.tgz\\t${String(publishes)}`;
  const jq = yield* fakeTool(`printf '${row}\\n'`, 'jq');

  const npm = yield* fakeTool(
    `case "$1" in
  view) ${view} ;;
  publish) touch published ;;
esac`,
    'npm',
  );

  const toolPath = [dirname(jq), dirname(npm), yield* searchPath].join(delimiter);

  const script = stepScript(workflow, 'Publish the gated tarballs');
  const result = yield* runStep(script, tarballs, { PATH: toolPath });

  return { result, published: yield* fileExists(tarballs, 'published') };
});

it.effect(
  'the publish job fails without publishing when npm view cannot reach the registry',
  () =>
    Effect.gen(function* () {
      const { result, published } = yield* publish('echo "npm error code ENOTFOUND" >&2; exit 1');

      expect(result.exitCode).toBe(1);
      expect(result.output).toContain('npm error code ENOTFOUND');
      expect(published).toBe(false);
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect(
  'the publish job skips the tarball marked for the gate alone',
  () =>
    Effect.gen(function* () {
      const { result, published } = yield* publish('echo "npm error code E404" >&2; exit 1', false);

      expect(result.exitCode).toBe(0);
      expect(published).toBe(false);
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect.each([
  { name: 'already on npm', view: 'exit 0', publishes: false },
  { name: 'missing from npm', view: 'echo "npm error code E404" >&2; exit 1', publishes: true },
])(
  'the publish job succeeds when the version is $name',
  ({ view, publishes }) =>
    Effect.gen(function* () {
      const { result, published } = yield* publish(view);

      expect(result.exitCode).toBe(0);
      expect(published).toBe(publishes);
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);

it.effect(
  'the version script syncs stomme and formats changelogs across the workspace',
  () =>
    Effect.gen(function* () {
      const manifest = yield* readText(repositoryRoot, 'package.json');

      const scripts = yield* Schema.decodeEffect(scriptsSchema)(manifest);
      const packages = ['@sqve/stomme', '@sqve/stomme-style'];

      const files: Record<string, string> = {
        'package.json': JSON.stringify(scripts),
        'pnpm-workspace.yaml': 'packages: [packages/*]\n',
        'packages/tasks/src/main.ts':
          "import { existsSync, writeFileSync } from 'node:fs';\nconst order = existsSync('versioned') ? 'after' : 'before';\nwriteFileSync('task-arguments', process.argv.slice(2).join(' ') + ' ' + order + ' version');\nwriteFileSync('pins-updated', '');\n",
        'packages/cli/src/main.ts':
          "import { existsSync, writeFileSync } from 'node:fs';\nconst order = existsSync('pins-updated') ? 'after' : 'before';\nwriteFileSync('cli-arguments', process.argv.slice(2).join(' ') + ' ' + order + ' pins');\n",
      };

      for (const name of packages) {
        const path = `packages/${name.replace('@sqve/', '')}`;

        files[`${path}/package.json`] = JSON.stringify({
          name,
          scripts: { format: 'test -f ../../pins-updated && echo formatted > CHANGELOG.md' },
        });

        files[`${path}/CHANGELOG.md`] = 'unformatted\n';
      }

      const folder = yield* writeProject(files);
      const changeset = yield* fakeTool('[ "$1" = version ] && touch versioned', 'changeset');
      const toolPath = [dirname(changeset), yield* searchPath].join(delimiter);

      const result = yield* runProcess('pnpm', ['run', 'changeset:version'], {
        cwd: folder,
        env: { PATH: toolPath },
      });

      const paths = Object.keys(files).filter((path) => path.endsWith('/CHANGELOG.md'));
      const changelogs = yield* Effect.forEach(paths, (path) => readText(folder, path));
      const taskArguments = yield* readText(folder, 'task-arguments');
      const cliArguments = yield* readText(folder, 'cli-arguments');

      const versioned = { result, changelogs, taskArguments, cliArguments };

      expect(versioned.result.exitCode, versioned.result.output).toBe(0);
      expect(versioned.changelogs).toEqual(['formatted\n', 'formatted\n']);
      expect(versioned.taskArguments).toBe('package-pins after version');
      expect(versioned.cliArguments).toBe('sync after pins');
    }).pipe(Effect.provide(NodeServices.layer)),
  spawnedTestTimeout,
);
