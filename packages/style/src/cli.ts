#!/usr/bin/env node
import { env } from 'node:process';

import { runStyle, runStylelint, runVitePlus } from './runner.ts';

const controller = new AbortController();

const abort = () => {
  controller.abort();
};

// The CLI forwards the caller's environment to Vite Plus.
const environment = env;

process.once('SIGINT', abort);
process.once('SIGTERM', abort);

try {
  process.exitCode = await runStyle(
    process.argv.slice(2),
    { vitePlus: runVitePlus, stylelint: runStylelint },
    controller.signal,
    environment,
  );
} catch (error) {
  const isAbortError = error instanceof Error && error.name === 'AbortError';

  if (!controller.signal.aborted || !isAbortError) {
    throw error;
  }

  process.exitCode = 130;
} finally {
  process.off('SIGINT', abort);
  process.off('SIGTERM', abort);
}
