import { Effect } from 'effect';
import type { Page } from 'playwright-core';

import type { MeasuredPart, TextStyle } from '../page/measure.ts';
import { ask } from './library.ts';
import type { PageNotReady } from './library.ts';

export interface LayoutRules {
  /** The tokens that text must use, such as `--text-body`. None allows every text. */
  readonly textTokens: readonly string[];
  readonly marks: readonly string[];
}

interface Allowed {
  readonly styles: ReadonlySet<string>;
  readonly sizes: ReadonlySet<string>;
}

const describeStyle = ({ size, line, weight, slant, family }: TextStyle) =>
  `${size} / ${line}, weight ${weight}, ${slant}, ${family}`;

const allowedStyles = Effect.fn('allowedStyles')(function* (
  page: Page,
  textTokens: readonly string[],
): Effect.fn.Return<Allowed, PageNotReady> {
  const measured = yield* ask(page, () =>
    page.evaluate((names) => stommeUiLibrary.measureTokens(names), textTokens),
  );

  const whole = measured.filter(({ isWhole }) => isWhole);
  const sizes = measured.filter(({ isWhole, isSize }) => isSize && !isWhole);

  return {
    styles: new Set(whole.map(({ style }) => describeStyle(style))),
    sizes: new Set(sizes.map(({ style }) => style.size)),
  };
});

/** Runs in the page. */
const measure = (asked: { readonly roots: string; readonly marks: readonly string[] }) =>
  stommeUiLibrary.measureParts(asked.roots, asked.marks);

const faultsIn = (
  { name, elements }: MeasuredPart,
  { styles, sizes }: Allowed,
  checksText: boolean,
): readonly string[] => {
  const marked = elements.filter(({ isMarked }) => isMarked);
  const drawn = marked.length > 0 ? marked : elements;
  const blank = drawn.some(({ isSeen }) => isSeen) ? [] : [`${name}: shows nothing`];

  const faults = elements.flatMap(({ text, tag, style, isOutside, isCut, hasOwnText }) => {
    const what = text === '' ? `<${tag}>` : `"${text}"`;
    const isKnown = styles.has(describeStyle(style)) || sizes.has(style.size);
    const isOdd = checksText && hasOwnText && !isKnown;

    return [
      ...(isOutside ? ['is outside the box'] : []),
      ...(isCut ? ['is cut without dots'] : []),
      ...(isOdd ? [`has no text style of the project: ${describeStyle(style)}`] : []),
    ].map((fault) => `${name}: ${what} ${fault}`);
  });

  return [...blank, ...faults];
};

/** What is cut, outside its box, not seen or in an odd text style, in each part the roots match. */
export const layoutFaults = Effect.fn('layoutFaults')(function* (
  page: Page,
  roots: string,
  { textTokens, marks }: LayoutRules,
): Effect.fn.Return<readonly string[], PageNotReady> {
  const allowed = yield* allowedStyles(page, textTokens);

  const parts = yield* ask(page, () => page.evaluate(measure, { roots, marks }));

  return parts.flatMap((part) => faultsIn(part, allowed, textTokens.length > 0));
});
