import type { Effect } from 'effect';
import type { Page } from 'playwright-core';

import { ask } from './library.ts';
import type { PageNotReady } from './library.ts';

/** An example at one of the widths that it must fit. */
export interface Fit {
  readonly example: string;
  readonly width: string;
}

/** Runs in the page. */
const readFits = (rows: readonly Element[]): readonly Fit[] =>
  rows.flatMap((row) => {
    const named = row.getAttribute('data-widths')?.split(' ');
    const widths = new Set(named);
    const example = row.getAttribute('data-example') ?? '';

    return Array.from(widths, (width) => ({ example, width }));
  });

export const fitsOn = (page: Page): Effect.Effect<readonly Fit[], PageNotReady> =>
  ask(page, () => page.locator('.library-row[data-widths]').evaluateAll(readFits));
