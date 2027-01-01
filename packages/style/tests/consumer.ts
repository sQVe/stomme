import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readdir, realpath, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export interface Runtime {
  name: string;
  executable: string;
  install: string[];
}

interface CommandResult {
  status: number | null;
  stdout: string;
  stderr: string;
  error: Error | undefined;
}

export interface Consumer {
  directory: string;
  styleLint: (argumentsList: string[], cwd?: string) => Promise<CommandResult>;
  ordinaryLint: (argumentsList: string[], cwd?: string) => Promise<CommandResult>;
  typecheck: (project: string) => Promise<CommandResult>;
}

const root = fileURLToPath(new URL('../', import.meta.url));
const commandTimeout = 120_000;
// The consumer fixtures install no compiler, so type checks use this repository's TypeScript.
const typescriptCompiler = join(root, 'node_modules/typescript/bin/tsc');

// pnpm installs a strict, non-hoisted tree, so the package must resolve its own dependencies.
export const nodeRuntime: Runtime = {
  name: 'Node with pnpm',
  executable: process.execPath,
  install: ['pnpm', 'install'],
};

export const bunRuntime: Runtime = { name: 'Bun', executable: 'bun', install: ['bun', 'install'] };

const run = (
  command: string,
  argumentsList: string[],
  cwd: string,
  environment = process.env,
): Promise<CommandResult> =>
  new Promise((resolve) => {
    const child = spawn(command, argumentsList, {
      cwd,
      env: environment,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';
    let error: Error | undefined;

    // Node's own spawn timeout keeps its timer alive after a spawn error, so this one is cleared.
    const timer = setTimeout(() => {
      error = new Error(`${command} timed out after ${commandTimeout} ms`);
      child.kill();
    }, commandTimeout);

    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');

    child.stdout.on('data', (text: string) => {
      stdout += text;
    });

    child.stderr.on('data', (text: string) => {
      stderr += text;
    });

    child.on('error', (spawnError) => {
      clearTimeout(timer);
      error ??= spawnError;
    });

    child.on('close', (status, signal) => {
      clearTimeout(timer);

      const stopped = signal === null ? undefined : new Error(`${command} stopped by ${signal}`);

      resolve({ status, stdout, stderr, error: error ?? stopped });
    });
  });

const succeed = async (command: string, argumentsList: string[], cwd: string) => {
  const result = await run(command, argumentsList, cwd);

  if (result.error !== undefined) {
    throw result.error;
  }

  if (result.status !== 0) {
    throw new Error(
      `${command} ${argumentsList.join(' ')} failed:\n${result.stdout}${result.stderr}`,
    );
  }

  return result.stdout;
};

// The style switch must come from the runner alone, never from the test's own environment.
const agentEnvironment = (agentName: string): NodeJS.ProcessEnv => {
  // pnpm sets `NODE_PATH` for the tests, and Bun would resolve this repository's packages through it.
  const { STOMME_STYLE: _styleSwitch, NODE_PATH: _nodePath, ...environment } = process.env;

  // Oxlint prints one line per diagnostic only when it detects an agent; otherwise the format
  // depends on the shell that runs the tests.
  return { ...environment, AI_AGENT: agentName, CI: '1' };
};

export const packPackage = async (
  destination: string,
  packageDirectory: string,
): Promise<string> => {
  await succeed('pnpm', ['pack', '--pack-destination', destination], packageDirectory);

  const tarball = (await readdir(destination)).find((name) => name.endsWith('.tgz'));

  if (tarball === undefined) {
    throw new Error(`pnpm pack wrote no tarball to ${destination}`);
  }

  return join(destination, tarball);
};

export const writeFiles = async (
  directory: string,
  files: Record<string, string>,
): Promise<void> => {
  for (const [name, text] of Object.entries(files)) {
    const path = join(directory, name);

    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, text);
  }
};

const consumerFiles = (tarball: string) => ({
  'package.json': JSON.stringify({
    name: 'consumer',
    private: true,
    type: 'module',
    devDependencies: { '@sqve/stomme-style': `file:${tarball}`, 'vite-plus': '1.12.0' },
  }),
  'tsconfig.json': JSON.stringify({
    compilerOptions: {
      strict: true,
      module: 'NodeNext',
      target: 'ES2024',
      jsx: 'react-jsx',
      noEmit: true,
      skipLibCheck: true,
    },
    include: ['**/*.ts', '**/*.tsx'],
  }),
  'vite.config.ts': [
    "import { format, lint } from '@sqve/stomme-style';",
    "import { defineConfig } from 'vite-plus';",
    '',
    'export default defineConfig({ lint, fmt: format });',
    '',
  ].join('\n'),
  // A second project in the same install shows how presets compose with the base config. The
  // base config's correctness category would report the Vitest bans without their pins, so this
  // project turns that category off.
  'presets/vite.config.ts': [
    "import { lint, react, vitest } from '@sqve/stomme-style';",
    "import { defineConfig } from 'vite-plus';",
    '',
    'export default defineConfig({',
    '  lint: {',
    '    extends: [lint, react, vitest],',
    "    categories: { ...lint.categories, correctness: 'off' },",
    '  },',
    '});',
    '',
  ].join('\n'),
  // Vite Plus reads the config of the nearest package.
  'presets/package.json': JSON.stringify({ name: 'presets', private: true, type: 'module' }),
  'presets/tsconfig.json': JSON.stringify({
    extends: '../tsconfig.json',
    include: ['**/*.ts', '**/*.tsx'],
  }),
  // A third project isolates the React preset from the Vitest preset.
  'react/vite.config.ts': [
    "import { lint, react } from '@sqve/stomme-style';",
    "import { defineConfig } from 'vite-plus';",
    '',
    'export default defineConfig({ lint: { extends: [lint, react] } });',
    '',
  ].join('\n'),
  'react/package.json': JSON.stringify({ name: 'react', private: true, type: 'module' }),
  'react/tsconfig.json': JSON.stringify({
    extends: '../tsconfig.json',
    include: ['**/*.ts', '**/*.tsx'],
  }),
  'effect-ui/vite.config.ts': [
    "import { effectUi, lint } from '@sqve/stomme-style';",
    "import { defineConfig } from 'vite-plus';",
    '',
    'export default defineConfig({ lint: { extends: [lint, effectUi] } });',
    '',
  ].join('\n'),
  'effect-ui/package.json': JSON.stringify({ name: 'effect-ui', private: true, type: 'module' }),
  'effect-ui/tsconfig.json': JSON.stringify({
    extends: '../tsconfig.json',
    include: ['**/*.ts'],
  }),
});

export const builtCss = '.a{colr:red}';

// A project of its own, because the shared consumer proves that a project without CSS needs neither
// Stylelint package.
const cssConsumerFiles = (tarball: string) => ({
  ...consumerFiles(tarball),
  'package.json': JSON.stringify({
    name: 'css-consumer',
    private: true,
    type: 'module',
    devDependencies: {
      '@sqve/stomme-style': `file:${tarball}`,
      stylelint: '18.2.0',
      'stylelint-config-standard': '41.1.0',
      'vite-plus': '1.12.0',
    },
  }),
  'stylelint.config.ts': [
    "import type { Config } from 'stylelint';",
    '',
    'const config: Config = {',
    "  extends: ['@sqve/stomme-style/stylelint'],",
    "  rules: { 'color-no-hex': [true, { message: 'Use a color token.' }] },",
    '};',
    '',
    'export default config;',
    '',
  ].join('\n'),
  // Without this, a fix of the whole project rewrites installed files that share pnpm's store.
  '.gitignore': 'node_modules/\ngenerated/\n',
  'generated/built.css': builtCss,
});

const installPackage = async (
  runtime: Runtime,
  directory: string,
  files: Record<string, string>,
): Promise<void> => {
  await writeFiles(directory, files);

  const [installer = 'pnpm', ...installArguments] = runtime.install;

  await succeed(installer, installArguments, directory);
};

const installProject = async (
  runtime: Runtime,
  directory: string,
  files: Record<string, string>,
): Promise<Consumer> => {
  await installPackage(runtime, directory, files);

  const cli = join(directory, 'node_modules/@sqve/stomme-style/dist/cli.js');
  const vitePlus = join(directory, 'node_modules/vite-plus/dist/bin.js');

  return {
    directory,
    styleLint: (argumentsList, cwd = directory) =>
      run(runtime.executable, [cli, ...argumentsList], cwd, agentEnvironment('style-tests')),
    ordinaryLint: (argumentsList, cwd = directory) =>
      run(
        runtime.executable,
        [vitePlus, 'lint', '--deny-warnings', ...argumentsList],
        cwd,
        agentEnvironment('style-tests'),
      ),
    typecheck: (project) => run(process.execPath, [typescriptCompiler, '-p', project], directory),
  };
};

export const installConsumer = (
  runtime: Runtime,
  tarball: string,
  directory: string,
): Promise<Consumer> => installProject(runtime, directory, consumerFiles(tarball));

export const installCssConsumer = (
  runtime: Runtime,
  tarball: string,
  directory: string,
): Promise<Consumer> => installProject(runtime, directory, cssConsumerFiles(tarball));

const ancestorsOf = (path: string): string[] => {
  const parent = dirname(path);

  return parent === path ? [path] : [path, ...ancestorsOf(parent)];
};

// Follows Node's lookup: the nearest `node_modules/vite-plus` at or above the package wins.
export const vitePlusSeenByPackage = async (directory: string): Promise<string | undefined> => {
  const packageDirectory = await realpath(join(directory, 'node_modules/@sqve/stomme-style'));

  for (const ancestor of ancestorsOf(packageDirectory)) {
    const candidate = join(ancestor, 'node_modules/vite-plus');

    if (existsSync(candidate)) {
      return realpath(candidate);
    }
  }

  return undefined;
};
