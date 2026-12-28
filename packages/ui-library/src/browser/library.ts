import { delimiter, join, resolve } from 'node:path';

import { Config, Effect, FileSystem, Schema } from 'effect';
import type { Scope } from 'effect';
import { chromium } from 'playwright-core';
import type { Browser, BrowserContext, BrowserContextOptions, Page } from 'playwright-core';
import { createServer } from 'vite-plus';

import type { UiLibraryOptions } from '../modules.ts';
import { libraryPath, pluginName } from '../vite.ts';

export interface LibraryServer {
  readonly root: string;
  readonly address: string;
  readonly options: UiLibraryOptions;
}

export type LibraryPage =
  | { readonly component: string }
  | { readonly example: string }
  | { readonly tokens: string };

export interface Library extends LibraryServer {
  /** Opens a page of the library in a browser context of its own, and waits until it is drawn. */
  readonly open: (
    shown: LibraryPage,
    context?: BrowserContextOptions,
  ) => Effect.Effect<Page, never, Scope.Scope>;
}

interface LibraryPlugin {
  readonly name: string;
  readonly api?: { readonly options: UiLibraryOptions };
}

/** The browser or the development server did not start. */
export class LibraryNotStarted extends Schema.TaggedError<
  LibraryNotStarted,
  { readonly brand: unique symbol }
>()('LibraryNotStarted', { what: Schema.String, cause: Schema.Defect() }) {}

/** The Vite config of the project has no `uiLibrary()` plugin. */
export class LibraryNotFound extends Schema.TaggedError<
  LibraryNotFound,
  { readonly brand: unique symbol }
>()('LibraryNotFound', { root: Schema.String }) {}

const isProgram = Effect.fnUntraced(function* (path: string) {
  const files = yield* FileSystem.FileSystem;

  return yield* Effect.orElseSucceed(files.exists(path), () => false);
});

/** `CHROMIUM_PATH`, else a Chromium on the `PATH`, else the usual place of Google Chrome. */
const findBrowser = Effect.gen(function* () {
  const named = yield* Config.String('CHROMIUM_PATH').pipe(Config.withDefault(''));

  if (named !== '') {
    return { executablePath: named };
  }

  const folders = yield* Config.String('PATH').pipe(Config.withDefault(''));

  const candidates = folders
    .split(delimiter)
    .flatMap((folder) => ['chromium', 'google-chrome'].map((name) => join(folder, name)));

  const found = yield* Effect.filter(candidates, isProgram);
  const [executablePath] = found;

  return executablePath === undefined ? { channel: 'chrome' } : { executablePath };
}).pipe(Effect.orDie);

export const openBrowser: Effect.Effect<
  Browser,
  LibraryNotStarted,
  FileSystem.FileSystem | Scope.Scope
> = Effect.gen(function* () {
  const options = yield* findBrowser;

  return yield* Effect.acquireRelease(
    Effect.tryPromise({
      try: () => chromium.launch(options),
      catch: (cause) => new LibraryNotStarted({ what: 'Google Chrome or Chromium', cause }),
    }),
    (opened) => Effect.promise(() => opened.close()),
  );
});

/** Serves a checkout with its own config and packages, so it draws its own code. */
export const serveLibrary = Effect.fn('serveLibrary')(function* (
  folder: string,
): Effect.fn.Return<
  LibraryServer,
  LibraryNotFound | LibraryNotStarted,
  FileSystem.FileSystem | Scope.Scope
> {
  const files = yield* FileSystem.FileSystem;
  const root = resolve(folder);

  // Two servers that fill one cache break each other, and the project's own may be running.
  const cacheDir = yield* Effect.mapError(
    files.makeTempDirectoryScoped({ prefix: 'stomme-ui-library-' }),
    (cause) => new LibraryNotStarted({ what: `The server for ${root}`, cause }),
  );

  const server = yield* Effect.acquireRelease(
    Effect.tryPromise({
      try: () =>
        createServer({
          root,
          cacheDir,
          server: { host: '127.0.0.1', port: 0, watch: null },
          logLevel: 'error',
        }),
      catch: (cause) => new LibraryNotStarted({ what: `The server for ${root}`, cause }),
    }),
    (created) => Effect.promise(() => created.close()),
  );

  const plugins: readonly LibraryPlugin[] = server.config.plugins;
  const options = plugins.find(({ name }) => name === pluginName)?.api?.options;

  if (options === undefined) {
    return yield* new LibraryNotFound({ root });
  }

  const { resolvedUrls } = yield* Effect.tryPromise({
    try: () => server.listen(),
    catch: (cause) => new LibraryNotStarted({ what: `The server for ${root}`, cause }),
  });

  return { root, options, address: `${resolvedUrls?.local[0] ?? ''}${libraryPath}` };
});

const readyMark = '#library[data-library]';

const smallestWindow = { width: 1366, height: 768 };

export const newContext = (
  browser: Browser,
  options: BrowserContextOptions = {},
): Effect.Effect<BrowserContext, never, Scope.Scope> =>
  Effect.acquireRelease(
    Effect.promise(() => browser.newContext(options)),
    (context) => Effect.promise(() => context.close()),
  );

export const newPage = (context: BrowserContext): Effect.Effect<Page, never, Scope.Scope> =>
  Effect.acquireRelease(
    Effect.promise(() => context.newPage()),
    (page) => Effect.promise(() => page.close()),
  );

export const goTo = async (
  page: Page,
  { address }: LibraryServer,
  shown?: LibraryPage,
): Promise<void> => {
  const query = shown === undefined ? '' : `?${new URLSearchParams({ ...shown }).toString()}`;

  await page.goto(`${address}${query}`);
  await page.locator(readyMark).waitFor();
};

/** The library of a project in a browser, for the project's own tests of its components. */
export const openLibrary = Effect.fn('openLibrary')(function* (
  folder?: string,
): Effect.fn.Return<
  Library,
  LibraryNotFound | LibraryNotStarted,
  FileSystem.FileSystem | Scope.Scope
> {
  const server = yield* serveLibrary(folder ?? '.');
  const browser = yield* openBrowser;

  return {
    ...server,
    open: (shown: LibraryPage, context: BrowserContextOptions = {}) =>
      newContext(browser, { viewport: smallestWindow, ...context }).pipe(
        Effect.flatMap(newPage),
        Effect.tap((page) => Effect.promise(() => goTo(page, server, shown))),
      ),
  };
});
