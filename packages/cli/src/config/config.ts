import { join } from 'node:path';

import { Effect, FileSystem } from 'effect';
import type { PlatformError } from 'effect';

import { isSymbolicLink, pathKind, resolvesInside } from '../pathKind.ts';
import type { Problem } from '../problem.ts';
import { docsFolder, parseConfig, syncedFolder } from './configText.ts';
import type { Config } from './configText.ts';

export type Installation =
  | { readonly kind: 'missing' }
  | { readonly kind: 'broken'; readonly reasons: readonly string[]; readonly line?: number }
  | { readonly kind: 'valid'; readonly config: Config };

export const configFile = 'stomme.toml';

const broken = (reason: string): Installation => ({ kind: 'broken', reasons: [reason] });

// A link could put a file from outside the project in the place of an extra document.
const extraDocProblem = (root: string, path: string) =>
  Effect.gen(function* () {
    const target = join(root, path);

    if ((yield* pathKind(target)) !== 'file') {
      return `has an \`extra_docs\` path \`${path}\` that is not an existing file`;
    }

    if (!(yield* resolvesInside(target, join(root, docsFolder)))) {
      return `has an \`extra_docs\` path \`${path}\` that resolves outside \`${docsFolder}/\``;
    }

    const syncedTarget = join(root, syncedFolder);
    const hasSyncedFolder = (yield* pathKind(syncedTarget)) === 'directory';

    if (hasSyncedFolder && (yield* resolvesInside(target, syncedTarget))) {
      return `has an \`extra_docs\` path \`${path}\` that resolves inside \`${syncedFolder}/\`; synced files are not exceptions`;
    }

    return undefined;
  });

const checkExtraDocs = (root: string, config: Config) =>
  Effect.gen(function* () {
    const checks = config.extraDocs.map((path) => extraDocProblem(root, path));
    const problems = yield* Effect.all(checks);
    const reasons = problems.filter((problem) => problem !== undefined);

    const installation: Installation =
      reasons.length === 0 ? { kind: 'valid', config } : { kind: 'broken', reasons };

    return installation;
  });

export const readInstallation = (
  root: string,
): Effect.Effect<Installation, PlatformError.PlatformError, FileSystem.FileSystem> =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const path = join(root, configFile);

    if (yield* isSymbolicLink(path)) {
      return broken('is a symbolic link; use a regular file');
    }

    const kind = yield* pathKind(path);

    if (kind === 'missing') {
      return { kind: 'missing' };
    }

    if (kind !== 'file') {
      return broken('is not a regular file');
    }

    const bytes = yield* fileSystem.readFile(path);
    let text: string;

    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch (error) {
      if (!(error instanceof TypeError)) {
        throw error;
      }

      return broken('is not valid UTF-8');
    }

    const parsed = parseConfig(text);

    return parsed.kind === 'valid' ? yield* checkExtraDocs(root, parsed.config) : parsed;
  });

export const installationProblems = (installation: Installation): Problem[] => {
  if (installation.kind === 'valid') {
    return [];
  }

  if (installation.kind === 'missing') {
    const message = 'is missing; add one with `schema = 1`';

    return [{ rule: 'no-stomme', path: configFile, message }];
  }

  return installation.reasons.map((message) => ({
    rule: 'broken-installation',
    path: configFile,
    message,
    line: installation.line,
  }));
};
