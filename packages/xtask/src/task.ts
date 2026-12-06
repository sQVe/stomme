import { Effect } from 'effect';
import type { FileSystem } from 'effect';
import type { ChildProcessSpawner } from 'effect/process/ChildProcessSpawner';

import type { CommandResult } from '../../cli/src/command.ts';
import type { PublishedVersions } from './release/releasePack.ts';
import { isReleaseTask, runReleaseTask } from './release/releaseTask.ts';
import { writeRuleTables } from './ruleTables.ts';

const usage = [
  'Usage:',
  '  pnpm xtask rules',
  '  pnpm xtask release-pack --tag <tag> --commit <sha> <empty-folder>',
  '  pnpm xtask release-pack --all --commit <sha> <empty-folder>',
  '  pnpm xtask release-pin --tarballs <folder> --commit <sha> <empty-folder>',
  '  pnpm xtask release-gate --tarballs <folder> <project-folder>',
  '',
  'rules         Write the rules table from the rule registry, with its synced copy and the',
  '              hash in the sync record.',
  'release-pack  Pack each public package whose version npm lacks into the folder, with the',
  '              commit in the CLI package. With `--all`, pack every',
  '              public package without asking npm.',
  'release-pin   Run `stomme init` from the packed CLI in the folder and require its workflow',
  '              calls to pin the commit.',
  'release-gate  Install the packed packages in the project release-pin creates, then sync',
  '              it and run its full check.',
].join('\n');

const failed = (reason: string): CommandResult => ({
  exitCode: 1,
  lines: [`xtask: could not write the rules table: ${reason}`],
});

const rules = (root: string) =>
  writeRuleTables(root).pipe(
    Effect.as<CommandResult>({ exitCode: 0, lines: [] }),
    Effect.catchTags({
      PlatformError: (error) => Effect.succeed(failed(error.message)),
      SyncRecordWithoutRuleTable: (error) =>
        Effect.succeed(failed(`${error.path} has no \`shared/rules.md\` entry`)),
    }),
  );

// Returns what to print and the exit code, so only the entry point writes to the terminal.
export const runTask = (
  taskArguments: readonly string[],
  root: string,
): Effect.Effect<
  CommandResult,
  never,
  FileSystem.FileSystem | ChildProcessSpawner | PublishedVersions
> => {
  const [task = '', ...rest] = taskArguments;

  if (task === 'rules' && rest.length === 0) {
    return rules(root);
  }

  const releaseTask = isReleaseTask(task) ? runReleaseTask(task, rest, root) : undefined;

  return releaseTask ?? Effect.succeed({ exitCode: 1, lines: [usage] });
};
