import { Effect } from 'effect';
import type { Scope } from 'effect';
import type { Browser, BrowserContext, BrowserContextOptions, Page } from 'playwright-core';

import { goTo, newContext, newPage } from './library.ts';
import type { LibraryServer } from './library.ts';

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
}

/** So tall that every list has room to open downwards, inside its own box. */
const tallWindow = { width: 1366, height: 2400 };

const pagesAtOnce = 4;

const readPage = async (page: Page): Promise<Contents> => {
  const items = page.locator('.library-item[data-component]');

  const components = await items.evaluateAll((all) =>
    all.map((item) => item.getAttribute('data-component') ?? ''),
  );

  const themes = (await page.locator('#library').getAttribute('data-themes')) ?? '';

  return {
    components,
    themes: themes.includes('dark') ? ['light', 'dark'] : ['light'],
    problems: await page.locator('#library > .library-problem').allTextContents(),
  };
};

export const readContents = Effect.fn('readContents')(function* (
  browser: Browser,
  server: LibraryServer,
): Effect.fn.Return<Contents, never, Scope.Scope> {
  const page = yield* newPage(yield* newContext(browser));

  yield* Effect.promise(() => goTo(page, server));

  return yield* Effect.promise(() => readPage(page));
}, Effect.scoped);

/** Visits each component in each theme. A theme has one context, whose cache saves most loading. */
export const visitComponents = <Found, Failure, Needs>(
  browser: Browser,
  { components, themes }: Contents,
  visit: (shown: Visit) => Effect.Effect<readonly Found[], Failure, Needs>,
  options: BrowserContextOptions = {},
): Effect.Effect<readonly Found[], Failure, Needs> => {
  const visitTheme = (theme: Theme) =>
    newContext(browser, { viewport: tallWindow, colorScheme: theme, ...options }).pipe(
      Effect.flatMap((context) =>
        Effect.forEach(components, (component) => visit({ context, component, theme }), {
          concurrency: pagesAtOnce,
        }),
      ),
      Effect.scoped,
    );

  return Effect.map(Effect.forEach(themes, visitTheme), (found) => found.flat(2));
};
