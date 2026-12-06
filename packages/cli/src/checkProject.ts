import { Effect } from 'effect';
import type { FileSystem, PlatformError } from 'effect';

import { checkAdrs } from './adr/adr.ts';
import { installationProblems, readInstallation } from './config/config.ts';
import { checkModuleRowPaths } from './moduleRowPath.ts';
import type { Problem } from './problem.ts';
import { checkRequiredParts } from './requiredParts.ts';
import { checkRoles } from './role.ts';

const adrFolder = 'docs/adr';

// Runs the check of every rule this package enforces. A check that reads `stomme.toml` runs only
// for a valid one, because a broken file names no roles to check.
export const checkProject = (
  root: string,
): Effect.Effect<Problem[], PlatformError.PlatformError, FileSystem.FileSystem> =>
  Effect.gen(function* () {
    const installation = yield* readInstallation(root);
    const requiredPartProblems = yield* checkRequiredParts(root);
    const adrProblems = yield* checkAdrs(root, adrFolder);

    const roleProblems =
      installation.kind === 'valid' ? yield* checkRoles(root, installation.config.roles) : [];

    const moduleRowProblems =
      installation.kind === 'valid'
        ? yield* checkModuleRowPaths(root, installation.config.modules)
        : [];

    return [
      ...installationProblems(installation),
      ...requiredPartProblems,
      ...adrProblems,
      ...roleProblems,
      ...moduleRowProblems,
    ];
  });
