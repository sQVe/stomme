import { join } from 'node:path';

import axeCore from 'axe-core';
import type { RuleObject } from 'axe-core';
import { Effect, FileSystem } from 'effect';
import type { PlatformError, Scope } from 'effect';
import type { Page } from 'playwright-core';

import { tokensIn } from '../page/tokens.ts';
import { layoutFaults } from './layout.ts';
import type { LayoutRules } from './layout.ts';
import { goToExamples, newPage, openBrowser, serveLibrary } from './library.ts';
import type {
  LibraryNotFound,
  LibraryNotStarted,
  LibraryPage,
  LibraryServer,
  PageNotReady,
} from './library.ts';
import { openedPart, openingsOn, openPart } from './opening.ts';
import type { Opening } from './opening.ts';
import { readContents, visitComponents } from './visit.ts';
import type { Theme, Visit } from './visit.ts';
import { fitsOn } from './widths.ts';
import type { Fit } from './widths.ts';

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

declare global {
  const axe: typeof axeCore;
}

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

/** Runs in the page. */
const runAxe = async (asked: { readonly within: string; readonly rules: RuleObject }) => {
  const { violations } = await axe.run(asked.within, { rules: asked.rules });

  return violations.flatMap(({ help, nodes }) => nodes.map(({ html }) => `${help}: ${html}`));
};

const accessibilityFaults = Effect.fn('accessibilityFaults')(function* (
  page: Page,
  within: string,
  skipped: readonly string[],
) {
  const off = [repeatedRegions, ...skipped].map((rule) => [rule, { enabled: false }] as const);
  const rules = Object.fromEntries(off);

  yield* Effect.promise(() => page.addScriptTag({ content: axeCore.source }));

  return yield* Effect.promise(() => page.evaluate(runAxe, { within, rules }));
});

const firstLine = (cause: unknown) => String(cause).split('\n', 1)[0];

const openedFaults = Effect.fn('openedFaults')(function* (
  { page, errors }: Watched,
  opening: Opening,
  rules: CheckRules,
) {
  const problem = yield* openPart(page, opening);

  if (problem !== undefined) {
    const why = `opened no dialog, menu, listbox, tooltip or popover. ${firstLine(problem)}`;

    return [`${opening.example}: its \`opens\` ${why}`, ...errors];
  }

  const layout = yield* layoutFaults(page, openedPart, rules);
  const accessibility = yield* accessibilityFaults(page, openedPart, rules.skippedAxeRules);

  return [...layout.map((fault) => `Opened ${fault}`), ...accessibility, ...errors];
});

/** What the examples say about their own failure. */
const problemsOn = (page: Page) =>
  Effect.promise(() => page.locator('.library-problem').allTextContents());

const checkComponent = Effect.fn('checkComponent')(function* (
  server: LibraryServer,
  rules: CheckRules,
  { context, component, theme, isFirstTheme }: Visit,
) {
  const open = Effect.fnUntraced(function* (shown: LibraryPage) {
    const watched = watch(yield* newPage(context));

    yield* goToExamples(watched.page, server, shown);

    return watched;
  });

  const look = Effect.gen(function* () {
    const { page, errors } = yield* open({ component });

    const box = '.library-box';
    const problems = yield* problemsOn(page);
    const layout = yield* layoutFaults(page, box, rules);
    const accessibility = yield* accessibilityFaults(page, box, rules.skippedAxeRules);

    return {
      openings: yield* openingsOn(page),
      fits: isFirstTheme ? yield* fitsOn(page) : [],
      faults: [...problems, ...layout, ...accessibility, ...errors],
    };
  }).pipe(Effect.scoped);

  const { faults, openings, fits } = yield* look;

  // Each on a page of its own, because an open dialog covers the other examples.
  const lookInside = Effect.fnUntraced(function* (opening: Opening) {
    const watched = yield* open({ example: opening.example });

    return yield* openedFaults(watched, opening, rules);
  }, Effect.scoped);

  const inside = yield* Effect.forEach(openings, lookInside);

  // Alone on a page, so another example cannot fail at a width that it does not name.
  const lookAt = Effect.fnUntraced(function* (fit: Fit) {
    const { page, errors } = yield* open({ example: fit.example, width: fit.width });
    const problems = yield* problemsOn(page);
    const layout = yield* layoutFaults(page, '.library-box', rules);
    const fresh = [...problems, ...layout, ...errors].filter((fault) => !faults.includes(fault));

    return fresh.map((fault) => `${fit.width} pixels wide: ${fault}`);
  }, Effect.scoped);

  const narrow = yield* Effect.forEach(fits, lookAt);

  // An opened part can hold another, such as a menu in a popover.
  return [...new Set([...faults, ...inside.flat(), ...narrow.flat()])].map(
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
  LibraryNotFound | LibraryNotStarted | PageNotReady | PlatformError.PlatformError,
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
    Effect.catchTag(checkComponent(server, rules, shown), 'PageNotReady', ({ address, cause }) =>
      Effect.succeed([
        `${shown.component}, ${shown.theme}: ${address} did not get ready. ${firstLine(cause)}`,
      ]),
    ),
  );

  return { components: components.length, themes, faults };
}, Effect.scoped);
