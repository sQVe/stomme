import { join } from 'node:path';

import axeCore from 'axe-core';
import { Effect, FileSystem } from 'effect';
import type { PlatformError, Scope } from 'effect';
import type { Page } from 'playwright-core';

import { tokensIn } from '../page/tokens.ts';
import { layoutFaults } from './layout.ts';
import type { LayoutRules } from './layout.ts';
import { goTo, newPage, openBrowser, serveLibrary } from './library.ts';
import type { LibraryNotFound, LibraryNotStarted, LibraryServer } from './library.ts';
import { readContents, visitComponents } from './visit.ts';
import type { Theme, Visit } from './visit.ts';

export interface CheckReport {
  readonly components: number;
  readonly themes: readonly Theme[];
  readonly faults: readonly string[];
}

interface CheckRules extends LayoutRules {
  readonly skippedAxeRules: readonly string[];
}

interface Watched {
  readonly page: Page;
  /** What the browser reported since the page opened. */
  readonly errors: readonly string[];
}

interface Opening {
  readonly example: string;
  readonly selector: string;
  readonly button: 'left' | 'right';
}

declare global {
  const axe: typeof axeCore;
}

const overlays = ['dialog[open]', '[role="dialog"]', '[role="menu"]', '[role="listbox"]'];
const overlay = [...overlays, ':popover-open'].map((one) => `${one}:visible`).join(', ');
const openedMark = 'data-library-opened';
// Long, because a busy machine draws slowly. Only an example that fails waits this long.
const timeToOpen = 5000;

const watch = (page: Page): Watched => {
  const errors: string[] = [];

  page.on('pageerror', ({ message }) => errors.push(message));

  page.on('console', (message) => {
    if (message.type() === 'error') {
      errors.push(message.text());
    }
  });

  return { page, errors };
};

/** The page repeats a component, so its region appears once for each state. */
const repeatedRegions = 'landmark-unique';

const accessibilityFaults = async (page: Page, within: string, skipped: readonly string[]) => {
  const rules = [repeatedRegions, ...skipped].map((rule) => [rule, { enabled: false }] as const);

  await page.addScriptTag({ content: axeCore.source });

  return page.evaluate(
    async (asked) => {
      const { violations } = await axe.run(asked.within, { rules: asked.rules });

      return violations.flatMap(({ help, nodes }) => nodes.map(({ html }) => `${help}: ${html}`));
    },
    { within, rules: Object.fromEntries(rules) },
  );
};

const openingsOn = (page: Page): Promise<readonly Opening[]> =>
  page.locator('.library-row[data-opens]').evaluateAll((rows) =>
    rows.map((row) => ({
      example: row.getAttribute('data-example') ?? '',
      selector: row.getAttribute('data-opens') ?? '',
      button: row.getAttribute('data-button') === 'right' ? 'right' : 'left',
    })),
  );

const openPart = async (page: Page, { selector, button }: Opening) => {
  const before = await page.locator(overlay).count();

  await page.locator('.library-box').locator(selector).click({ button, timeout: timeToOpen });
  await page.locator(overlay).nth(before).waitFor({ timeout: timeToOpen });

  await page.locator(overlay).evaluateAll((opened, mark) => {
    for (const part of opened) {
      part.setAttribute(mark, '');
    }
  }, openedMark);
};

const openedFaults = async (watched: Watched, opening: Opening, rules: CheckRules) => {
  const { page, errors } = watched;

  try {
    await openPart(page, opening);
  } catch (error) {
    const reason = error instanceof Error ? error.message.split('\n', 1)[0] : String(error);

    return [`${opening.example}: its \`opens\` opened nothing. ${reason}`, ...errors];
  }

  const opened = `[${openedMark}]`;
  const layout = await layoutFaults(page, opened, rules);

  return [
    ...layout.map((fault) => `Opened ${fault}`),
    ...(await accessibilityFaults(page, opened, rules.skippedAxeRules)),
    ...errors,
  ];
};

const checkComponent = Effect.fn('checkComponent')(function* (
  server: LibraryServer,
  rules: CheckRules,
  { context, component, theme }: Visit,
) {
  const open = Effect.map(newPage(context), watch);

  const { faults, openings } = yield* Effect.flatMap(open, (watched) =>
    Effect.promise(async () => {
      const { page, errors } = watched;

      await goTo(page, server, { component });

      return {
        openings: await openingsOn(page),
        faults: [
          ...(await page.locator('.library-problem').allTextContents()),
          ...(await layoutFaults(page, '.library-box', rules)),
          ...(await accessibilityFaults(page, '.library-box', rules.skippedAxeRules)),
          ...errors,
        ],
      };
    }),
  ).pipe(Effect.scoped);

  // Each on a page of its own, because an open dialog covers the other examples.
  const lookInside = Effect.fnUntraced(function* (opening: Opening) {
    const watched = yield* open;

    yield* Effect.promise(() => goTo(watched.page, server, { example: opening.example }));

    return yield* Effect.promise(() => openedFaults(watched, opening, rules));
  }, Effect.scoped);

  const inside = yield* Effect.forEach(openings, lookInside);

  // An opened part can hold another, such as a menu in a popover.
  return [...new Set([...faults, ...inside.flat()])].map(
    (fault) => `${component}, ${theme}: ${fault}`,
  );
});

const readTextTokens = Effect.fn('readTextTokens')(function* ({ root, options }: LibraryServer) {
  const files = yield* FileSystem.FileSystem;

  const sheets = yield* Effect.forEach(options.tokens ?? [], (path) =>
    files.readFileString(join(root, path)),
  );

  return tokensIn(sheets).flatMap(({ name }) => (name.startsWith('--text-') ? [name] : []));
});

/** Opens every example in a browser, in each theme, and looks for what a script can tell is wrong. */
export const checkLibrary = Effect.fn('checkLibrary')(function* (
  folder: string,
  checksTextStyles: boolean,
): Effect.fn.Return<
  CheckReport,
  LibraryNotFound | LibraryNotStarted | PlatformError.PlatformError,
  FileSystem.FileSystem | Scope.Scope
> {
  const server = yield* serveLibrary(folder);
  const browser = yield* openBrowser;
  const textTokens = checksTextStyles ? yield* readTextTokens(server) : [];
  const { marks = [], skippedAxeRules = [] } = server.options;
  const rules = { textTokens, marks, skippedAxeRules };

  const contents = yield* readContents(browser, server);
  const { components, themes, problems } = contents;

  if (components.length === 0) {
    const faults = problems.length === 0 ? ['The library has no examples.'] : problems;

    return { components: 0, themes, faults };
  }

  if (checksTextStyles && textTokens.length === 0) {
    const fault =
      'No style sheet in `tokens` defines a `--text-` token, so no text can be checked.';

    return { components: components.length, themes, faults: [fault] };
  }

  const faults = yield* visitComponents(browser, contents, (shown) =>
    checkComponent(server, rules, shown),
  );

  return { components: components.length, themes, faults };
}, Effect.scoped);
