import { Effect } from 'effect';
import type { Page } from 'playwright-core';

import { ask, firstLine } from './library.ts';
import type { PageNotReady } from './library.ts';

/** How a person opens the part of an example that starts closed. */
export interface Opening {
  readonly example: string;
  readonly selector: string;
  readonly way: string;
}

interface Marking {
  readonly parts: string;
  readonly known: string;
  readonly mark: string;
}

const overlay =
  'dialog[open], [role="dialog"], [role="menu"], [role="listbox"], [role="tooltip"], :popover-open';

const knownMark = 'data-library-known';
const openedMark = 'data-library-opened';

/** Finds what `openPart` opened. */
export const openedPart = `[${openedMark}]`;

// Long, because a busy machine draws slowly. Only an example that fails waits this long.
const timeout = 5000;

/** Runs in the page. */
const readOpenings = (rows: readonly Element[]): readonly Opening[] =>
  rows.map((row) => ({
    example: row.getAttribute('data-example') ?? '',
    selector: row.getAttribute('data-opens') ?? '',
    way: row.getAttribute('data-way') ?? '',
  }));

export const openingsOn = (page: Page): Effect.Effect<readonly Opening[], PageNotReady> =>
  ask(page, () => page.locator('.library-row[data-opens]').evaluateAll(readOpenings));

const act = (page: Page, { selector, way }: Opening) => {
  const target = page.locator('.library-box').locator(selector);

  switch (way) {
    case 'hover':
      return target.hover({ timeout });

    case 'focus':
      return target.focus({ timeout });

    case 'rightClick':
      return target.click({ button: 'right', timeout });

    default:
      return target.click({ timeout });
  }
};

/**
 * Runs in the page. Marks each part that shows and that is not known. A tooltip can wait as a clear
 * or a hidden element, so being on the page says too little.
 */
const markShown = ({ parts, known, mark }: Marking) => {
  const fresh = [...document.querySelectorAll(parts)].filter((part) => {
    const { width, height } = part.getBoundingClientRect();
    const hasSize = width > 0 && height > 0;
    const isShown = part.checkVisibility({ opacityProperty: true, visibilityProperty: true });

    return hasSize && isShown && !part.hasAttribute(known);
  });

  for (const part of fresh) {
    part.setAttribute(mark, '');
  }

  // A part that fades in, or whose holder does, is judged by how it ends.
  for (const animation of mark === known ? [] : document.getAnimations()) {
    const { effect } = animation;
    const target = effect instanceof KeyframeEffect ? effect.target : null;
    const moves = fresh.some((part) => part.contains(target) || target?.contains(part) === true);

    if (moves && effect?.getComputedTiming().endTime !== Infinity) {
      animation.finish();
    }
  }

  return fresh.length > 0;
};

/** Marks what opened, or returns what Playwright says when nothing did. */
export const openPart = (page: Page, opening: Opening): Effect.Effect<string | undefined> =>
  Effect.tryPromise(async () => {
    const marking = { parts: overlay, known: knownMark };

    await page.evaluate(markShown, { ...marking, mark: knownMark });
    await act(page, opening);
    await page.waitForFunction(markShown, { ...marking, mark: openedMark }, { timeout });
  }).pipe(
    Effect.as(undefined),
    Effect.catch(({ cause }) => Effect.succeed(firstLine(cause))),
  );
