import { Effect } from 'effect';
import type { FileSystem, Scope } from 'effect';
import type { ChildProcessSpawner } from 'effect/process/ChildProcessSpawner';

import type { CommandResult } from '../../cli/src/command.ts';
import { runOcrSmoke } from './ocrSmoke/smoke.ts';
import { isReleaseTask, runReleaseTask } from './release/task.ts';
import { writeRuleTables } from './ruleTables.ts';

const usage = [
  'Usage:',
  '  pnpm task rules',
  '  pnpm task ocr-smoke',
  '  pnpm task package-pins',
  '  pnpm task release-pack --tag <tag> --commit <sha> <empty-folder>',
  '  pnpm task release-pack --all --commit <sha> <empty-folder>',
  '  pnpm task release-pin --tarballs <folder> --commit <sha> <empty-folder>',
  '  pnpm task release-gate --tarballs <folder> <project-folder>',
  '',
  'rules         Write the rules table from the rule registry, with its synced copy and the',
  '              hash in the sync record.',
  'ocr-smoke     Check OCR file admission and rule precedence.',
  'package-pins  Write local package versions into packages.toml.',
  'release-pack  Pack the CLI and the other public packages whose versions npm lacks. Mark',
  '              the tarballs to publish and write the commit into the CLI package. With',
  '              `--all`, pack every public package without asking npm.',
  'release-pin   Run `stomme init` from the packed CLI in the folder and require its workflow',
  '              calls to pin the commit.',
  'release-gate  Install the packed CLI and style in the project release-pin creates, then',
  '              sync it and run its full check. Lint a fixture with the style config and',
  '              require the import rules to refuse its forbidden import.',
].join('\n');

const failed = (reason: string): CommandResult => ({
  exitCode: 1,
  lines: [`task: could not write the rules table: ${reason}`],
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
  FileSystem.FileSystem | ChildProcessSpawner | Scope.Scope
> => {
  const [task = '', ...rest] = taskArguments;

  if (task === 'rules' && rest.length === 0) {
    return rules(root);
  }

  if (task === 'ocr-smoke' && rest.length === 0) {
    return runOcrSmoke(root);
  }

  const releaseTask = isReleaseTask(task) ? runReleaseTask(task, rest, root) : undefined;

  return releaseTask ?? Effect.succeed({ exitCode: 1, lines: [usage] });
};
