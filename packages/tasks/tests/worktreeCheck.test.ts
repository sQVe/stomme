import { delimiter, dirname } from 'node:path';

import { NodeServices } from '@effect/platform-node';
import { expect, it } from '@effect/vitest';
import { Effect, Schema } from 'effect';

import { fileExists, readText } from '../../cli/tests/fileTree.ts';
import { writeProject } from '../../cli/tests/writeProject.ts';
import { runProcess } from '../src/release/runProcess.ts';
import { repositoryRoot } from '../src/repositoryRoot.ts';
import { fakeTool } from './fakeTool.ts';

const configSchema = Schema.fromJsonString(
  Schema.Struct({
    scripts: Schema.Array(Schema.Struct({ name: Schema.String, command: Schema.String })),
  }),
);

const packageScriptsSchema = Schema.fromJsonString(
  Schema.Struct({ scripts: Schema.Struct({ 'check:tools': Schema.String }) }),
);

const worktreeCommand = (label: string) =>
  Effect.gen(function* () {
    const configText = yield* readText(repositoryRoot, 't3.json');
    const config = yield* Schema.decodeEffect(configSchema)(configText);
    const script = config.scripts.find(({ name }) => name === label);

    if (script === undefined) {
      throw new Error(`T3 has no ${label} command.`);
    }

    return script.command;
  });

it.effect('the T3 setup installs only tools selected by the repository config', () =>
  Effect.gen(function* () {
    const command = yield* worktreeCommand('Setup worktree');

    const mise = yield* fakeTool(
      `case "$*" in
  'trust mise.toml') exit 0 ;;
  'config get --file mise.toml tools')
    printf '%s\\n' 'pnpm = "12.3.4"' '"aqua:koalaman/shellcheck" = "0.9.0"' ;;
  'install --locked pnpm@12.3.4 aqua:koalaman/shellcheck@0.9.0') exit 0 ;;
  'which --tool pnpm@12.3.4 pnpm'|'which pnpm') printf '/pinned/pnpm\\n' ;;
  'which --tool aqua:koalaman/shellcheck@0.9.0 shellcheck'|'which shellcheck')
    printf '/pinned/shellcheck\\n' ;;
  'exec -- pnpm install --frozen-lockfile') printf 'workspace installed\\n' ;;
  *) exit 25 ;;
esac`,
      'mise',
    );

    const toolPath = [dirname(mise), '/bin'].join(delimiter);

    const result = yield* runProcess('/bin/sh', ['-c', command], {
      cwd: repositoryRoot,
      env: { PATH: toolPath },
    });

    expect(result.exitCode).toBe(0);
    expect(result.output).toBe('workspace installed\n');
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect.each(['Check', 'Format'])(
  'T3 %s fails before starting pnpm when tools are missing',
  (label) =>
    Effect.gen(function* () {
      const command = yield* worktreeCommand(label);
      const folder = yield* writeProject({});

      const mise = yield* fakeTool(
        `case "$*" in
  'config get --file mise.toml tools') printf '%s\\n' 'pnpm = "12.3.4"' ;;
  'install --locked --dry-run-code pnpm@12.3.4') exit 27 ;;
  *) exit 25 ;;
esac`,
        'mise',
      );

      const pnpm = yield* fakeTool(': > "$RECORD_DIRECTORY/pnpm-ran"', 'pnpm');
      const toolPath = [dirname(mise), dirname(pnpm), '/bin'].join(delimiter);

      const result = yield* runProcess('/bin/sh', ['-c', command], {
        cwd: repositoryRoot,
        env: { PATH: toolPath, RECORD_DIRECTORY: folder },
      });

      const pnpmRan = yield* fileExists(folder, 'pnpm-ran');

      expect(result.exitCode).toBe(27);
      expect(pnpmRan).toBe(false);
    }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('the preflight refuses an active executable outside the lockfile', () =>
  Effect.gen(function* () {
    const mise = yield* fakeTool(
      `case "$*" in
  'config get --file mise.toml tools') printf '%s\\n' 'node = "24.23.0"' ;;
  'install --locked --dry-run-code node@24.23.0') exit 0 ;;
  'which --tool node@24.23.0 node') printf '/pinned/node\\n' ;;
  'which node') printf '/override/node\\n' ;;
  *) exit 25 ;;
esac`,
      'mise',
    );

    const toolPath = [dirname(mise), '/bin'].join(delimiter);

    const result = yield* runProcess(
      '/bin/sh',
      ['scripts/install-check-tools.sh', '--dry-run-code'],
      {
        cwd: repositoryRoot,
        env: { PATH: toolPath },
      },
    );

    expect(result.exitCode).toBe(1);
    expect(result.output).toContain('Expected /pinned/node');
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('the installer refuses to start mise install without any repository tool pins', () =>
  Effect.gen(function* () {
    const mise = yield* fakeTool(
      `case "$*" in
  'config get --file mise.toml tools') exit 0 ;;
  *) exit 25 ;;
esac`,
      'mise',
    );

    const toolPath = [dirname(mise), '/bin'].join(delimiter);

    const result = yield* runProcess('/bin/sh', ['scripts/install-check-tools.sh'], {
      cwd: repositoryRoot,
      env: { PATH: toolPath },
    });

    expect(result.exitCode).toBe(1);
    expect(result.output).toContain('No tools found');
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('the tool check points to repository setup when a pin is missing', () =>
  Effect.gen(function* () {
    const folder = yield* writeProject({});
    const typos = yield* fakeTool(': > "$RECORD_DIRECTORY/typos-ran"', 'typos');

    const mise = yield* fakeTool(
      `case "$*" in
  'which typos') printf '%s\\n' "$PINNED_TYPOS" ;;
  'which taplo'|'which actionlint') printf '/pinned/tool\\n' ;;
  'which shellcheck') exit 23 ;;
  *) exit 25 ;;
esac`,
      'mise',
    );

    const toolPath = [dirname(mise), '/bin'].join(delimiter);

    const result = yield* runProcess('/bin/sh', ['scripts/check-tools.sh'], {
      cwd: repositoryRoot,
      env: { PATH: toolPath, PINNED_TYPOS: typos, RECORD_DIRECTORY: folder },
    });

    const typosRan = yield* fileExists(folder, 'typos-ran');

    expect(result.exitCode).toBe(23);
    expect(result.output).toContain('Could not resolve shellcheck with mise.');
    expect(result.output).toContain('sh scripts/setup-checks.sh');
    expect(typosRan).toBe(false);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('the tool check uses the mise binaries when PATH contains other versions', () =>
  Effect.gen(function* () {
    const manifest = yield* readText(repositoryRoot, 'package.json');
    const { scripts } = yield* Schema.decodeEffect(packageScriptsSchema)(manifest);
    const typos = yield* fakeTool("printf 'pinned typos\\n'", 'typos');
    const taplo = yield* fakeTool("printf 'pinned taplo\\n'", 'taplo');

    const actionlint = yield* fakeTool(
      'printf "pinned actionlint %s %s\\n" "$1" "$2"',
      'actionlint',
    );

    const shellcheck = yield* fakeTool('exit 0', 'shellcheck');
    const hostTypos = yield* fakeTool('exit 23', 'typos');
    const hostShellcheck = yield* fakeTool('exit 24', 'shellcheck');

    const mise = yield* fakeTool(
      `case "$*" in
  'which typos') printf '%s\\n' "$PINNED_TYPOS" ;;
  'which taplo') printf '%s\\n' "$PINNED_TAPLO" ;;
  'which actionlint') printf '%s\\n' "$PINNED_ACTIONLINT" ;;
  'which shellcheck') printf '%s\\n' "$PINNED_SHELLCHECK" ;;
  *) exit 1 ;;
esac`,
      'mise',
    );

    const toolPath = [dirname(mise), dirname(hostTypos), dirname(hostShellcheck), '/bin'].join(
      delimiter,
    );

    const result = yield* runProcess('/bin/sh', ['-c', scripts['check:tools']], {
      cwd: repositoryRoot,
      env: {
        PATH: toolPath,
        PINNED_TYPOS: typos,
        PINNED_TAPLO: taplo,
        PINNED_ACTIONLINT: actionlint,
        PINNED_SHELLCHECK: shellcheck,
      },
    });

    expect(result.exitCode).toBe(0);

    expect(result.output).toBe(
      `pinned typos\npinned taplo\npinned actionlint -shellcheck ${shellcheck}\n`,
    );
  }).pipe(Effect.provide(NodeServices.layer)),
);
