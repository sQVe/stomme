import { Effect } from 'effect';
import type { FileSystem } from 'effect';

import type { CommandResult } from '../../cli/src/command.ts';
import { writeRuleTables } from './ruleTables.ts';

const usage =
  'Usage: pnpm xtask rules\n\nWrite the rules table from the rule registry, with its synced copy and the hash in the sync record.';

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
): Effect.Effect<CommandResult, never, FileSystem.FileSystem> => {
  const [task, ...rest] = taskArguments;

  if (task === 'rules' && rest.length === 0) {
    return rules(root);
  }

  return Effect.succeed({ exitCode: 1, lines: [usage] });
};
