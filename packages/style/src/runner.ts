import { spawn } from 'node:child_process';
import { statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export interface ChildResult {
  status: number | null;
  error?: Error | undefined;
}

export type RunVitePlus = (
  commandArguments: string[],
  styleEnabled: boolean,
  signal: AbortSignal,
  environment: NodeJS.ProcessEnv,
) => Promise<ChildResult>;

export type RunStylelint = (
  commandArguments: string[],
  signal: AbortSignal,
  environment: NodeJS.ProcessEnv,
) => Promise<ChildResult>;

export interface StyleTools {
  vitePlus: RunVitePlus;
  stylelint: RunStylelint;
}

// The current runtime runs the child, so Bun stays Bun and Node stays Node.
const runChild = (
  childArguments: string[],
  signal: AbortSignal,
  environment: NodeJS.ProcessEnv,
): Promise<ChildResult> =>
  new Promise((resolve) => {
    const child = spawn(process.execPath, childArguments, {
      stdio: 'inherit',
      env: environment,
      signal,
    });

    child.once('error', (error) => {
      resolve({ status: null, error });
    });

    child.once('close', (status) => {
      resolve({ status });
    });
  });

export const runVitePlus: RunVitePlus = (commandArguments, styleEnabled, signal, environment) => {
  // Vite Plus is a peer dependency, so this resolves the consumer's copy, never a second one.
  const executable = fileURLToPath(import.meta.resolve('vite-plus/bin'));
  const styleValue = styleEnabled ? '1' : '0';

  return runChild([executable, ...commandArguments], signal, {
    ...environment,
    STOMME_STYLE: styleValue,
  });
};

const stylelintManifest = (): string => {
  try {
    return import.meta.resolve('stylelint/package.json');
  } catch (error) {
    throw new Error(
      'stomme-style --css needs Stylelint. Install `stylelint` and `stylelint-config-standard`.',
      { cause: error },
    );
  }
};

export const runStylelint: RunStylelint = async (commandArguments, signal, environment) => {
  const executable = fileURLToPath(new URL('bin/stylelint.mjs', stylelintManifest()));

  return runChild([executable, ...commandArguments], signal, environment);
};

const statusOf = (result: ChildResult): number => {
  if (result.error !== undefined) {
    throw result.error;
  }

  return result.status ?? 1;
};

const pathArguments = (paths: readonly string[]): string[] =>
  paths.length === 0 ? [] : ['--', ...paths];

const parseArguments = (argumentsList: readonly string[]) => {
  const firstPath = argumentsList.findIndex((argument) => !['--css', '--fix'].includes(argument));
  const flagCount = firstPath === -1 ? argumentsList.length : firstPath;
  const flags = new Set(argumentsList.slice(0, flagCount));

  return {
    checksCss: flags.has('--css'),
    fixing: flags.has('--fix'),
    paths: argumentsList.slice(flagCount),
  };
};

const isFolder = (path: string) =>
  statSync(path, { throwIfNoEntry: false })?.isDirectory() ?? false;

const isCssFile = (path: string) => path.endsWith('.css') && !isFolder(path);

// Stylelint reads every argument that names no file as a glob.
const cssFilesInside = (path: string): string => {
  const folder = path.replace(/\/+$/, '');
  const escapedFolder = folder.replaceAll(/[!()*?[\\\]{}]/g, String.raw`\$&`);

  return `${escapedFolder}/**/*.css`;
};

const stylelintArguments = (paths: readonly string[], fixing: boolean): string[] => {
  const cssFiles = paths.filter(isCssFile);
  const otherPaths = paths.filter((path) => !isCssFile(path));
  const patterns = [...cssFiles, ...otherPaths.map(cssFilesInside)];

  return [
    '--max-warnings=0',
    '--ignore-path=.stylelintignore',
    '--ignore-path=.gitignore',
    ...(fixing ? ['--fix'] : []),
    // A source file or a folder without CSS is not a mistake, but a missing CSS file is.
    ...(paths.length === 0 || cssFiles.length > 0 ? [] : ['--allow-empty-input']),
    '--',
    ...(paths.length === 0 ? ['**/*.css'] : patterns),
  ];
};

export const runStyle = async (
  argumentsList: readonly string[],
  tools: StyleTools,
  signal: AbortSignal,
  environment: NodeJS.ProcessEnv,
): Promise<number> => {
  const { checksCss, fixing, paths } = parseArguments(argumentsList);
  const statuses: number[] = [];

  const format = async () => {
    const formatArguments = ['fmt', ...pathArguments(paths)];
    const formatResult = await tools.vitePlus(formatArguments, false, signal, environment);

    statuses.push(statusOf(formatResult));
  };

  const lintPaths = checksCss ? paths.filter((path) => !isCssFile(path)) : paths;
  // Lint without paths covers the whole project.
  const onlyCssPaths = paths.length > 0 && lintPaths.length === 0;

  if (!onlyCssPaths) {
    // A folder may hold only CSS. Other paths keep the error, so a mistyped path still fails.
    const allowsNoSource = checksCss && lintPaths.length > 0 && lintPaths.every(isFolder);

    const lintCommandArguments = [
      'lint',
      '--deny-warnings',
      ...(fixing ? ['--fix'] : []),
      ...(allowsNoSource ? ['--no-error-on-unmatched-pattern'] : []),
      ...pathArguments(lintPaths),
    ];

    const lintResult = await tools.vitePlus(lintCommandArguments, true, signal, environment);

    statuses.push(statusOf(lintResult));
  }

  if (checksCss) {
    // Stylelint asks for blank lines only between blocks that the formatter has already expanded.
    if (fixing) {
      await format();
    }

    const cssArguments = stylelintArguments(paths, fixing);
    const cssResult = await tools.stylelint(cssArguments, signal, environment);

    statuses.push(statusOf(cssResult));
  }

  // Format even when a manual rename or helper move is still needed.
  if (fixing) {
    await format();
  }

  return statuses.find((status) => status !== 0) ?? 0;
};
