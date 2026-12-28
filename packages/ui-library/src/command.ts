import { Effect } from 'effect';
import type { FileSystem, PlatformError } from 'effect';

import { checkLibrary } from './browser/check.ts';
import type { CheckReport } from './browser/check.ts';
import type { LibraryNotFound, LibraryNotStarted, PageNotReady } from './browser/library.ts';
import { compareLibraries } from './browser/pictures.ts';

export type Request =
  | { readonly kind: 'check'; readonly checksTextStyles: boolean }
  | { readonly kind: 'pictures'; readonly before: string; readonly report: string }
  | { readonly kind: 'help' };

export interface CommandResult {
  readonly exitCode: 0 | 1 | 2;
  readonly output: readonly string[];
  readonly problems: readonly string[];
}

const usage = [
  'Usage:',
  '  stomme-ui-library check [--text-styles]',
  '      Opens every example in a browser and fails on faults. With `--text-styles`, every text must',
  '      also use a `--text-` token.',
  '  stomme-ui-library pictures <checkout> <report.html>',
  '      Writes a page with each example that looks different from the other checkout.',
];

export const readRequest = (words: readonly string[]): Request => {
  const [name, ...given] = words;

  if (name === 'check') {
    const isKnown = given.every((word) => word === '--text-styles');

    return isKnown ? { kind: 'check', checksTextStyles: given.length > 0 } : { kind: 'help' };
  }

  const [before, report, ...others] = given;
  const isWhole = before !== undefined && report !== undefined && others.length === 0;

  return name === 'pictures' && isWhole ? { kind: 'pictures', before, report } : { kind: 'help' };
};

export const checkResult = ({ components, themes, faults }: CheckReport): CommandResult =>
  faults.length === 0
    ? {
        exitCode: 0,
        output: [
          `No faults in the examples of ${components} components, in ${themes.join(' and ')}.`,
        ],
        problems: [],
      }
    : { exitCode: 1, output: [], problems: faults };

const failed = (problem: string): CommandResult => ({
  exitCode: 1,
  output: [],
  problems: [problem],
});

const causeText = (cause: unknown) => (cause instanceof Error ? cause.message : String(cause));

const run = (
  request: Request,
): Effect.Effect<
  CommandResult,
  LibraryNotFound | LibraryNotStarted | PageNotReady | PlatformError.PlatformError,
  FileSystem.FileSystem
> => {
  switch (request.kind) {
    case 'check':
      return Effect.map(checkLibrary('.', request.checksTextStyles), checkResult);

    case 'pictures':
      return Effect.map(
        compareLibraries(request.before, '.', request.report),
        (summary): CommandResult => ({ exitCode: 0, output: [summary], problems: [] }),
      );

    case 'help':
      return Effect.succeed({ exitCode: 2, output: [], problems: usage });

    default:
      return request satisfies never;
  }
};

export const runCommand = (
  words: readonly string[],
): Effect.Effect<CommandResult, never, FileSystem.FileSystem> =>
  run(readRequest(words)).pipe(
    Effect.catchTags({
      LibraryNotFound: ({ root }) =>
        Effect.succeed(
          failed(`The Vite config in ${root} has no \`uiLibrary()\` plugin, so it has no library.`),
        ),
      LibraryNotStarted: ({ what, cause }) =>
        Effect.succeed(failed(`${what} did not start. ${causeText(cause)}`)),
      PageNotReady: ({ address, cause }) =>
        Effect.succeed(failed(`${address} did not get ready. ${causeText(cause)}`)),
      PlatformError: ({ message }) => Effect.succeed(failed(message)),
    }),
  );
