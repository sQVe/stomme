import { dirname, resolve } from 'node:path';

import { Effect, FileSystem } from 'effect';
import type { PlatformError, Scope } from 'effect';
import type { Browser, Locator, Page } from 'playwright-core';

import { ask, goToExamples, newPage, openBrowser, PageNotReady, serveLibrary } from './library.ts';
import type { LibraryNotFound, LibraryNotStarted, LibraryServer } from './library.ts';
import { comparePictures, pageOf, summaryOf } from './pictureReport.ts';
import type { Pictures } from './pictureReport.ts';
import { readContents, visitComponents } from './visit.ts';
import type { Visit } from './visit.ts';

const pictureOf = Effect.fn('pictureOf')(function* (page: Page, row: Locator, suffix: string) {
  const name = (yield* ask(page, () => row.getAttribute('data-example'))) ?? '';
  const stage = row.locator('.library-stage');
  const picture = yield* ask(page, () => stage.screenshot({ animations: 'disabled' }));

  return [`${name}${suffix}`, picture.toString('base64')] as const;
});

const picturesOf = Effect.fn('picturesOf')(function* (
  server: LibraryServer,
  { context, component, theme }: Visit,
) {
  const page = yield* newPage(context);

  yield* goToExamples(page, server, { component }).pipe(
    Effect.mapError(
      ({ address, cause }) => new PageNotReady({ address: `${address}, ${theme},`, cause }),
    ),
  );

  yield* ask(page, () =>
    page.evaluate(async () => {
      await document.fonts.ready;
    }),
  );

  const rows = yield* ask(page, () => page.locator('.library-row').all());
  const suffix = theme === 'dark' ? ', dark' : '';

  return yield* Effect.forEach(rows, (row) => pictureOf(page, row, suffix));
}, Effect.scoped);

const takePictures = Effect.fn('takePictures')(function* (
  browser: Browser,
  folder: string,
): Effect.fn.Return<
  Pictures,
  LibraryNotFound | LibraryNotStarted | PageNotReady,
  FileSystem.FileSystem | Scope.Scope
> {
  const server = yield* serveLibrary(folder);

  const contents = yield* readContents(browser, server);
  const [problem] = contents.problems;

  // Without this, a library that does not start would look as if someone removed every example.
  if (problem !== undefined) {
    return yield* new PageNotReady({ address: `The library in ${folder}`, cause: problem });
  }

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
  LibraryNotFound | LibraryNotStarted | PageNotReady | PlatformError.PlatformError,
  FileSystem.FileSystem | Scope.Scope
> {
  const files = yield* FileSystem.FileSystem;
  const browser = yield* openBrowser;
  const notes: string[] = [];

  const withoutPictures = (note: string) =>
    Effect.sync((): Pictures => {
      notes.push(`${note} So every example is new.`);

      return new Map();
    });

  // A pull request that repairs its base must still get its pictures.
  const old = takePictures(browser, before).pipe(
    Effect.catchTags({
      LibraryNotFound: () => withoutPictures('The other checkout has no library yet.'),
      LibraryNotStarted: ({ what }) => withoutPictures(`${what} did not start.`),
      PageNotReady: ({ address }) => withoutPictures(`${address} did not get ready.`),
    }),
  );

  const both = [old, takePictures(browser, after)] as const;
  const [first, second] = yield* Effect.all(both, { concurrency: 2 });
  const changes = comparePictures(first, second);

  yield* files.makeDirectory(dirname(resolve(report)), { recursive: true });
  yield* files.writeFileString(report, pageOf(changes));

  return summaryOf(changes, notes);
}, Effect.scoped);
