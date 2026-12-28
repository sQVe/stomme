import { dirname, resolve } from 'node:path';

import { Effect, FileSystem } from 'effect';
import type { PlatformError, Scope } from 'effect';
import type { Browser, Locator } from 'playwright-core';

import { goTo, newPage, openBrowser, serveLibrary } from './library.ts';
import type { LibraryNotFound, LibraryNotStarted, LibraryServer } from './library.ts';
import { comparePictures, pageOf, summaryOf } from './pictureReport.ts';
import type { Pictures } from './pictureReport.ts';
import { readContents, visitComponents } from './visit.ts';
import type { Visit } from './visit.ts';

const pictureOf = async (row: Locator, suffix: string) => {
  const name = (await row.getAttribute('data-example')) ?? '';
  const picture = await row.locator('.library-stage').screenshot({ animations: 'disabled' });

  return [`${name}${suffix}`, picture.toString('base64')] as const;
};

const picturesOf = Effect.fn('picturesOf')(function* (
  server: LibraryServer,
  { context, component, theme }: Visit,
) {
  const page = yield* newPage(context);

  return yield* Effect.promise(async () => {
    await goTo(page, server, { component });

    await page.evaluate(async () => {
      await document.fonts.ready;
    });

    const rows = await page.locator('.library-row').all();
    const suffix = theme === 'dark' ? ', dark' : '';

    return Promise.all(rows.map((row) => pictureOf(row, suffix)));
  });
}, Effect.scoped);

const takePictures = Effect.fn('takePictures')(function* (
  browser: Browser,
  folder: string,
): Effect.fn.Return<
  Pictures,
  LibraryNotFound | LibraryNotStarted,
  FileSystem.FileSystem | Scope.Scope
> {
  const server = yield* serveLibrary(folder);

  const contents = yield* readContents(browser, server);

  const pictures = yield* visitComponents(browser, contents, (shown) => picturesOf(server, shown), {
    reducedMotion: 'reduce',
  });

  return new Map(pictures);
}, Effect.scoped);

/** Writes a page with each example that looks different in the two checkouts, and sums it up. */
export const compareLibraries = Effect.fn('compareLibraries')(function* (
  before: string,
  after: string,
  report: string,
): Effect.fn.Return<
  string,
  LibraryNotFound | LibraryNotStarted | PlatformError.PlatformError,
  FileSystem.FileSystem | Scope.Scope
> {
  const files = yield* FileSystem.FileSystem;
  const browser = yield* openBrowser;
  const notes: string[] = [];

  const old = takePictures(browser, before).pipe(
    Effect.catchTag('LibraryNotFound', () =>
      Effect.sync((): Pictures => {
        notes.push('The other checkout has no library yet, so every example is new.');

        return new Map();
      }),
    ),
  );

  const both = [old, takePictures(browser, after)] as const;
  const [first, second] = yield* Effect.all(both, { concurrency: 2 });
  const changes = comparePictures(first, second);

  yield* files.makeDirectory(dirname(resolve(report)), { recursive: true });
  yield* files.writeFileString(report, pageOf(changes));

  return summaryOf(changes, notes);
}, Effect.scoped);
