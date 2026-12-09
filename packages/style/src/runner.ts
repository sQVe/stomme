import { spawn } from 'node:child_process';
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

export const runVitePlus: RunVitePlus = (commandArguments, styleEnabled, signal, environment) => {
  // Vite Plus is a peer dependency, so this resolves the consumer's copy, never a second one.
  const executable = fileURLToPath(import.meta.resolve('vite-plus/bin'));

  // The current runtime runs the child, so Bun stays Bun and Node stays Node.
  const styleValue = styleEnabled ? '1' : '0';

  const childArguments = [executable, ...commandArguments];

  return new Promise((resolve) => {
    const child = spawn(process.execPath, childArguments, {
      stdio: 'inherit',
      env: { ...environment, STOMME_STYLE: styleValue },
      signal,
    });

    child.once('error', (error) => {
      resolve({ status: null, error });
    });

    child.once('close', (status) => {
      resolve({ status });
    });
  });
};

const statusOf = (result: ChildResult): number => {
  if (result.error !== undefined) {
    throw result.error;
  }

  return result.status ?? 1;
};

const pathArguments = (paths: readonly string[]): string[] =>
  paths.length === 0 ? [] : ['--', ...paths];

export const runStyle = async (
  argumentsList: readonly string[],
  run: RunVitePlus,
  signal: AbortSignal,
  environment: NodeJS.ProcessEnv,
): Promise<number> => {
  const fixing = argumentsList[0] === '--fix';
  const paths = fixing ? argumentsList.slice(1) : argumentsList;
  const lintArguments = ['lint', '--deny-warnings'];

  if (fixing) {
    lintArguments.push('--fix');
  }

  const lintCommandArguments = [...lintArguments, ...pathArguments(paths)];
  const lintResult = await run(lintCommandArguments, true, signal, environment);
  const lintStatus = statusOf(lintResult);
  // Format even when a manual rename or helper move is still needed.
  const formatArguments = ['fmt', ...pathArguments(paths)];
  const formatResult = fixing ? await run(formatArguments, false, signal, environment) : undefined;

  const formatStatus = formatResult === undefined ? 0 : statusOf(formatResult);

  return lintStatus || formatStatus;
};
