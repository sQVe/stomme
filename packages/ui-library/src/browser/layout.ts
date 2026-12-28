import type { Page } from 'playwright-core';

import type { TextStyle } from '../page/measure.ts';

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

const allowedStyles = async (page: Page, textTokens: readonly string[]): Promise<Allowed> => {
  const measured = await page.evaluate((names) => stommeUiLibrary.measureTokens(names), textTokens);
  const whole = measured.filter(({ isWhole }) => isWhole);
  const sizes = measured.filter(({ isWhole, isSize }) => isSize && !isWhole);

  return {
    styles: new Set(whole.map(({ style }) => describeStyle(style))),
    sizes: new Set(sizes.map(({ style }) => style.size)),
  };
};

/** What is cut, outside its box, not seen or in an odd text style, in each part the roots match. */
export const layoutFaults = async (
  page: Page,
  roots: string,
  { textTokens, marks }: LayoutRules,
): Promise<readonly string[]> => {
  const { styles, sizes } = await allowedStyles(page, textTokens);

  const parts = await page.evaluate(
    (asked) => stommeUiLibrary.measureParts(asked.roots, asked.marks),
    { roots, marks },
  );

  return parts.flatMap(({ name, elements }) => {
    const marked = elements.filter(({ isMarked }) => isMarked);
    const drawn = marked.length > 0 ? marked : elements;
    const isBlank = !drawn.some(({ isSeen }) => isSeen);

    const faults = elements.flatMap(({ text, tag, style, isOutside, isCut, hasOwnText }) => {
      const what = text === '' ? `<${tag}>` : `"${text}"`;
      const isKnown = styles.has(describeStyle(style)) || sizes.has(style.size);
      const isOdd = textTokens.length > 0 && hasOwnText && !isKnown;

      return [
        ...(isOutside ? ['is outside the box'] : []),
        ...(isCut ? ['is cut without dots'] : []),
        ...(isOdd ? [`has no text style of the project: ${describeStyle(style)}`] : []),
      ].map((fault) => `${name}: ${what} ${fault}`);
    });

    const blank = isBlank ? [`${name}: shows nothing`] : [];

    return blank.concat(faults);
  });
};
