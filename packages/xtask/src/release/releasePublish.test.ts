import { delimiter, dirname } from 'node:path';

import { Effect } from 'effect';
import { expect, it } from 'vitest';

import { fileExists, readText } from '../../../cli/tests/fileTree.ts';
import { runOnDisk } from '../../../cli/tests/runOnDisk.ts';
import { writeProject } from '../../../cli/tests/writeProject.ts';
import { fakeTool } from '../../tests/fakeTool.ts';
import { repositoryRoot } from '../repositoryRoot.ts';
import { runProcess } from './runProcess.ts';

const publishScript = (workflow: string) => {
  const [, publishStep] = workflow.split('      - name: Publish the gated tarballs\n');
  const [step] = publishStep?.split('\n      - name: ') ?? [];
  const [, script] = step?.split('        run: |\n') ?? [];

  if (script === undefined) {
    throw new Error('The publish step has no shell script.');
  }

  return script;
};

const publish = (view: string, publishes = true) =>
  runOnDisk(
    Effect.gen(function* () {
      const workflow = yield* readText(repositoryRoot, '.github/workflows/package-release.yml');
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

      const shellArguments = [
        '--noprofile',
        '--norc',
        '-eo',
        'pipefail',
        '-c',
        publishScript(workflow),
      ];

      const result = yield* runProcess('bash', shellArguments, {
        cwd: tarballs,
        env: { PATH: toolPath },
      });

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
