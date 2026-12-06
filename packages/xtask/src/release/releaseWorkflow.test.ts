import { delimiter, dirname } from 'node:path';

import { Effect } from 'effect';
import { expect, it } from 'vitest';

import { fileExists, readText } from '../../../cli/tests/fileTree.ts';
import { runOnDisk } from '../../../cli/tests/runOnDisk.ts';
import { writeProject } from '../../../cli/tests/writeProject.ts';
import { fakeTool } from '../../tests/fakeTool.ts';
import { repositoryRoot } from '../repositoryRoot.ts';
import { runProcess } from './runProcess.ts';

const workflowFile = '.github/workflows/package-release.yml';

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

it('the pack job refuses a tag outside main before it packs', async () => {
  const { result, packed } = await runOnDisk(
    Effect.gen(function* () {
      const workflow = yield* readText(repositoryRoot, workflowFile);
      const folder = yield* writeProject({});
      const git = yield* fakeTool('exit 1', 'git');
      const pnpm = yield* fakeTool('touch packed', 'pnpm');
      const toolPath = [dirname(git), dirname(pnpm), process.env.PATH ?? ''].join(delimiter);
      const script = stepScript(workflow, 'Pack the release');
      const result = yield* runStep(script, folder, {
        PATH: toolPath,
        TAG: 'v1.2.3',
        COMMIT: 'off-main-commit',
        RUNNER_TEMP: folder,
      });

      return { result, packed: yield* fileExists(folder, 'packed') };
    }),
  );

  expect(result.exitCode).toBe(1);
  expect(result.output).toContain('is not an ancestor of origin/main');
  expect(packed).toBe(false);
});

it('the publish job waits for the full check of the tagged repository', async () => {
  const workflow = await runOnDisk(readText(repositoryRoot, workflowFile));
  const [, publish] = workflow.split('\n  publish:\n');

  expect(publish).toContain('needs: [pack, gate, check]');

  const [, check] = workflow.split('\n  check:\n');
  const [checkJob] = check?.split('\n  publish:\n') ?? [];

  expect(checkJob).toContain("if: github.ref_type == 'tag'");
  expect(checkJob).toContain('run: pnpm run check\n');
  expect(checkJob).toContain('bun-version: 1.4.2');
});

it('the release workflow starts on stable version tags', async () => {
  const workflow = await runOnDisk(readText(repositoryRoot, workflowFile));
  const tagFilter = workflow.split('\n').find((line) => line.startsWith('    tags: '));

  expect(tagFilter).toBe("    tags: ['v[0-9]+.[0-9]+.[0-9]+']");
});

const publish = (view: string, publishes = true) =>
  runOnDisk(
    Effect.gen(function* () {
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

      const toolPath = [dirname(jq), dirname(npm), process.env.PATH ?? ''].join(delimiter);

      const script = stepScript(workflow, 'Publish the gated tarballs');
      const result = yield* runStep(script, tarballs, { PATH: toolPath });

      return { result, published: yield* fileExists(tarballs, 'published') };
    }),
  );

it('the publish job fails without publishing when npm view cannot reach the registry', async () => {
  const { result, published } = await publish('echo "npm error code ENOTFOUND" >&2; exit 1');

  expect(result.exitCode).toBe(1);
  expect(result.output).toContain('npm error code ENOTFOUND');
  expect(published).toBe(false);
});

it('the publish job skips the tarball marked for the gate alone', async () => {
  const { result, published } = await publish('echo "npm error code E404" >&2; exit 1', false);

  expect(result.exitCode).toBe(0);
  expect(published).toBe(false);
});

it.each([
  { name: 'already on npm', view: 'exit 0', publishes: false },
  { name: 'missing from npm', view: 'echo "npm error code E404" >&2; exit 1', publishes: true },
])('the publish job succeeds when the version is $name', async ({ view, publishes }) => {
  const { result, published } = await publish(view);

  expect(result.exitCode).toBe(0);
  expect(published).toBe(publishes);
});
