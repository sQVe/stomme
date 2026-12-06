import { join } from 'node:path';

import { Effect, FileSystem } from 'effect';
import type { PlatformError } from 'effect';

import { findStommeCalls, workflowNames, workflowsFolder } from '../../../cli/src/workflowPin.ts';

const owner = 'sQVe/stomme';
const callStart = /^(?<indent>\s*)(?<dash>-\s+)?uses:/u;
const lineEnding = /\r?\n$/u;

// Each line with its line ending, so the rewritten text keeps every ending as it was.
const linesOf = (text: string) => text.match(/[^\n]*\n|[^\n]+$/gu) ?? [];

const movedCall = (line: string, workflow: string, version: string, commit: string) => {
  const { indent = '', dash } = callStart.exec(line)?.groups ?? {};
  const item = dash === undefined ? '' : '- ';
  const ending = lineEnding.exec(line)?.[0] ?? '';

  return `${indent}${item}uses: ${owner}/${workflowsFolder}/${workflow}@${commit} # v${version}${ending}`;
};

// Writes each call of a reusable stomme workflow in the form `stomme init` writes: unquoted,
// pinned at the release commit, with the version as a comment.
export const moveWorkflowCalls = (text: string, version: string, commit: string): string => {
  const lines = linesOf(text);

  for (const { index, call } of findStommeCalls(text)) {
    const line = lines[index];

    if (line !== undefined) {
      lines[index] = movedCall(line, call.workflow, version, commit);
    }
  }

  return lines.join('');
};

// Moves the calls in every workflow file of the project, as the project's own update to the
// release does.
export const moveProjectWorkflowCalls = (
  folder: string,
  version: string,
  commit: string,
): Effect.Effect<void, PlatformError.PlatformError, FileSystem.FileSystem> =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const names = yield* workflowNames(folder);

    for (const name of names) {
      const path = join(folder, workflowsFolder, name);
      const text = yield* fileSystem.readFileString(path);
      const moved = moveWorkflowCalls(text, version, commit);

      if (moved !== text) {
        yield* fileSystem.writeFileString(path, moved);
      }
    }
  });
