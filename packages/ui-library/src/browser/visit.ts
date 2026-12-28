import { Effect } from 'effect';
import type { Scope } from 'effect';
import type { Browser, BrowserContext, BrowserContextOptions, Page } from 'playwright-core';

import { ask, goTo, newContext, newPage } from './library.ts';
import type { LibraryServer, PageNotReady } from './library.ts';

export type Theme = 'light' | 'dark';

export interface Contents {
  readonly components: readonly string[];
  /** The themes that the styles of the project draw. */
  readonly themes: readonly Theme[];
  /** Why the library shows no examples. */
  readonly problems: readonly string[];
}

export interface Visit {
  readonly context: BrowserContext;
  readonly component: string;
  readonly theme: Theme;
  /** A theme seldom changes a layout, so a width needs only one of them. */
  readonly isFirstTheme: boolean;
}

/** So tall that every list has room to open downwards, inside its own box. */
export const tallWindow = { width: 1366, height: 2400 };

const pagesAtOnce = 4;

const namesOf = (items: readonly Element[]) =>
  items.map((item) => item.getAttribute('data-component') ?? '');

const readPage = Effect.fn('readPage')(function* (
  page: Page,
): Effect.fn.Return<Contents, PageNotReady> {
  const items = page.locator('.library-item[data-component]');
  const root = page.locator('#library');

  const components = yield* ask(page, () => items.evaluateAll(namesOf));

  const themes = (yield* ask(page, () => root.getAttribute('data-themes'))) ?? '';

  const problems = yield* ask(page, () => root.locator('> .library-problem').allTextContents());

  return {
    components,
    themes: themes.includes('dark') ? ['light', 'dark'] : ['light'],
    problems,
  };
});

export const readContents = Effect.fn('readContents')(function* (
  browser: Browser,
  server: LibraryServer,
): Effect.fn.Return<Contents, PageNotReady, Scope.Scope> {
  const page = yield* newPage(yield* newContext(browser));

  // Not until the first component is drawn: if that never happens, the check of it must say so.
  yield* goTo(page, server, undefined, '.library-item, #library > .library-problem');

  return yield* readPage(page);
}, Effect.scoped);

/** Visits each component in each theme. A theme has one context, whose cache saves most loading. */
export const visitComponents = <Found, Failure, Needs>(
  browser: Browser,
  { components, themes }: Contents,
  visit: (shown: Visit) => Effect.Effect<readonly Found[], Failure, Needs>,
  options: BrowserContextOptions = {},
): Effect.Effect<readonly Found[], Failure, Needs> => {
  const visitOf = (context: BrowserContext, component: string, theme: Theme): Visit => ({
    context,
    component,
    theme,
    isFirstTheme: theme === themes[0],
  });

  const visitTheme = (theme: Theme) =>
    newContext(browser, { viewport: tallWindow, colorScheme: theme, ...options }).pipe(
      Effect.flatMap((context) =>
        Effect.forEach(components, (component) => visit(visitOf(context, component, theme)), {
          concurrency: pagesAtOnce,
        }),
      ),
      Effect.scoped,
    );

  return Effect.map(Effect.forEach(themes, visitTheme), (found) => found.flat(2));
};
