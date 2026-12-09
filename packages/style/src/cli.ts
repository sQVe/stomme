#!/usr/bin/env node
import { env } from 'node:process';

import { runStyle, runVitePlus } from './runner.ts';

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
    runVitePlus,
    controller.signal,
    environment,
  );
} catch (error) {
  if (!controller.signal.aborted) {
    throw error;
  }

  process.exitCode = 130;
} finally {
  process.off('SIGINT', abort);
  process.off('SIGTERM', abort);
}
