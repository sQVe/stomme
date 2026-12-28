import { dirname, resolve } from 'node:path';

import { Effect, FileSystem } from 'effect';
import type { PlatformError, Scope } from 'effect';
import type { Browser, Locator, Page } from 'playwright-core';

import { ask, goToExamples, newPage, openBrowser, PageNotReady, serveLibrary } from './library.ts';
import type { LibraryNotFound, LibraryNotStarted, LibraryPage, LibraryServer } from './library.ts';
import { openedPart, openingsOn, openPart } from './opening.ts';
import type { Opening } from './opening.ts';
import { comparePictures, pageOf, summaryOf } from './pictureReport.ts';
import type { Pictures } from './pictureReport.ts';
import { readContents, tallWindow, visitComponents } from './visit.ts';
import type { Visit } from './visit.ts';
import { fitsOn } from './widths.ts';
import type { Fit } from './widths.ts';

interface Taken {
  readonly pictures: Pictures;
  /** The opened parts without a picture, because a change in them would go unseen. */
  readonly notes: readonly string[];
}

const shoot = (part: Locator) =>
  ask(part.page(), async () => {
    const picture = await part.screenshot({ animations: 'disabled' });

    return picture.toString('base64');
  });

/** Room below the example. With little of it, a dialog lands near its button. */
const littleRoom = 600;
const muchRoom = 2400;

// The page's own parts would make an example look changed when only its caption or the menu is.
const onlyTheExample = `
  .library-menu { visibility: hidden; }
  .library-heading, .library-caption, .library-reset { display: none; }
`;

const makeRoom = Effect.fn('makeRoom')(function* (page: Page, room: number) {
  yield* ask(page, () => page.addStyleTag({ content: onlyTheExample }));

  const box = yield* ask(page, () => page.locator('.library-stage').boundingBox());
  const { width } = page.viewportSize() ?? tallWindow;
  const height = Math.ceil((box?.y ?? 0) + (box?.height ?? 0)) + room;

  yield* ask(page, () => page.setViewportSize({ width, height }));
});

/** Runs in the page, and leaves out a part that closed again, whether it is gone or only hidden. */
const readBoxes = (elements: readonly Element[]) =>
  elements.flatMap((element) => {
    const { x, y, width, height } = element.getBoundingClientRect();

    const isShown = element.checkVisibility({ opacityProperty: true, visibilityProperty: true });

    // A part can close by shrinking to nothing.
    return isShown && width > 0 && height > 0 ? [{ x, y, width, height }] : [];
  });

/** The part of the window that holds the example and what opened, which may lie far from it. */
const areaOf = Effect.fn('areaOf')(function* (page: Page) {
  const shown = page.locator(`.library-stage, ${openedPart}`);
  const boxes = yield* ask(page, () => shown.evaluateAll(readBoxes));

  if (boxes.length < 2) {
    return undefined;
  }

  const x = Math.max(0, Math.floor(Math.min(...boxes.map((box) => box.x))));
  const y = Math.max(0, Math.floor(Math.min(...boxes.map((box) => box.y))));
  const right = Math.ceil(Math.max(...boxes.map((box) => box.x + box.width)));
  const bottom = Math.ceil(Math.max(...boxes.map((box) => box.y + box.height)));

  return { x, y, width: right - x, height: bottom - y };
});

const shootArea = (page: Page, clip: { x: number; y: number; width: number; height: number }) =>
  ask(page, async () => {
    const picture = await page.screenshot({ animations: 'disabled', clip });

    return picture.toString('base64');
  });

const fontsReady = (page: Page) =>
  ask(page, () =>
    page.evaluate(async () => {
      await document.fonts.ready;
    }),
  );

const pictureOf = Effect.fn('pictureOf')(function* (row: Locator, suffix: string) {
  const name = (yield* ask(row.page(), () => row.getAttribute('data-example'))) ?? '';
  const picture = yield* shoot(row.locator('.library-stage'));

  return [`${name}${suffix}`, picture] as const;
});

const picturesOn = Effect.fn('picturesOn')(function* (page: Page, suffix: string) {
  const drawn = yield* ask(page, () => page.locator('.library-row').all());

  return yield* Effect.forEach(drawn, (row) => pictureOf(row, suffix));
});

const picturesOf = Effect.fn('picturesOf')(function* (
  server: LibraryServer,
  { context, component, theme, isFirstTheme }: Visit,
) {
  const open = Effect.fnUntraced(function* (shown: LibraryPage) {
    const page = yield* newPage(context);

    yield* goToExamples(page, server, shown).pipe(
      Effect.mapError(
        ({ address, cause }) => new PageNotReady({ address: `${address}, ${theme},`, cause }),
      ),
    );

    yield* fontsReady(page);

    return page;
  });

  const suffix = theme === 'dark' ? ', dark' : '';

  const look = Effect.gen(function* () {
    const page = yield* open({ component });

    return {
      usual: yield* picturesOn(page, suffix),
      openings: yield* openingsOn(page),
      fits: isFirstTheme ? yield* fitsOn(page) : [],
    };
  }).pipe(Effect.scoped);

  const { usual, openings, fits } = yield* look;

  const lookInside = Effect.fnUntraced(function* (opening: Opening, room: number) {
    const page = yield* open({ example: opening.example });

    yield* makeRoom(page, room);

    const name = `${opening.example}, opened${suffix}`;
    const problem = yield* openPart(page, opening);
    const clip = problem === undefined ? yield* areaOf(page) : undefined;

    if (clip === undefined) {
      const why = problem === undefined ? 'It closed again.' : `Nothing opened. ${problem}`;

      return { isWhole: true, pictures: [], notes: [`${name}: no picture. ${why}`] };
    }

    const isWhole = clip.y + clip.height <= (page.viewportSize()?.height ?? 0);
    const picture = yield* shootArea(page, clip);

    return { isWhole, pictures: [[name, picture] as const], notes: [] };
  }, Effect.scoped);

  const lookInsideWhole = Effect.fnUntraced(function* (opening: Opening) {
    const near = yield* lookInside(opening, littleRoom);

    return near.isWhole ? near : yield* lookInside(opening, muchRoom);
  });

  const lookAt = Effect.fnUntraced(function* (fit: Fit) {
    const page = yield* open({ example: fit.example, width: fit.width });

    return yield* picturesOn(page, `, ${fit.width} pixels wide`);
  }, Effect.scoped);

  const opened = yield* Effect.forEach(openings, lookInsideWhole);
  const narrow = yield* Effect.forEach(fits, lookAt);

  const pictures = [...usual, ...opened.flatMap((inside) => inside.pictures), ...narrow.flat()];

  return [{ pictures, notes: opened.flatMap((inside) => inside.notes) }];
});

const takePictures = Effect.fn('takePictures')(function* (
  browser: Browser,
  folder: string,
): Effect.fn.Return<
  Taken,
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

  const looks = yield* visitComponents(browser, contents, (shown) => picturesOf(server, shown), {
    reducedMotion: 'reduce',
  });

  return {
    pictures: new Map(looks.flatMap(({ pictures }) => pictures)),
    notes: looks.flatMap(({ notes }) => notes),
  };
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
    Effect.sync((): Taken => {
      notes.push(`${note} So every example is new.`);

      return { pictures: new Map(), notes: [] };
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
  const changes = comparePictures(first.pictures, second.pictures);

  yield* files.makeDirectory(dirname(resolve(report)), { recursive: true });
  yield* files.writeFileString(report, pageOf(changes));

  const unseen = [...first.notes.map((note) => `In the other checkout, ${note}`), ...second.notes];

  return summaryOf(changes, [...notes, ...unseen]);
}, Effect.scoped);
