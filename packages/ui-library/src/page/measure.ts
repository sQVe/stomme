export interface TextStyle {
  readonly size: string;
  readonly line: string;
  readonly weight: string;
  readonly slant: string;
  readonly family: string;
}

interface MeasuredToken {
  /** Whether it says everything about a text, as the `font` property does, or only the size. */
  readonly isWhole: boolean;
  readonly isSize: boolean;
  readonly style: TextStyle;
}

interface MeasuredElement {
  readonly text: string;
  readonly tag: string;
  readonly style: TextStyle;
  readonly isCut: boolean;
  readonly isOutside: boolean;
  readonly isSeen: boolean;
  readonly isMarked: boolean;
  readonly hasOwnText: boolean;
}

interface MeasuredPart {
  /** The name of the example. */
  readonly name: string;
  readonly elements: readonly MeasuredElement[];
}

declare global {
  /** What the browser check asks the page, because only code in the page can measure it. */
  const stommeUiLibrary: {
    readonly measureParts: typeof measureParts;
    readonly measureTokens: typeof measureTokens;
  };
}

const hiding = new Set(['hidden', 'clip']);

/** A field scrolls what a person types, and text for screen readers alone stands in a tiny box. */
const mayHide = (element: Element) =>
  element.matches('input, textarea') || element.clientWidth <= 1 || element.clientHeight <= 1;

const isCut = (element: Element) => {
  if (mayHide(element)) {
    return false;
  }

  const { overflowX, overflowY, textOverflow } = getComputedStyle(element);
  const { scrollWidth, clientWidth, scrollHeight, clientHeight } = element;
  const hidesBeside = hiding.has(overflowX) && textOverflow !== 'ellipsis';
  const isCutBeside = hidesBeside && scrollWidth > clientWidth + 1;
  const isCutBelow = hiding.has(overflowY) && scrollHeight > clientHeight + 1;

  return isCutBeside || isCutBelow;
};

const isOutside = (element: Element, stage: Element | null) => {
  const { left, right, top, bottom, width } = element.getBoundingClientRect();
  const edge = stage?.getBoundingClientRect();

  if (edge === undefined || width === 0) {
    return false;
  }

  const isBeside = left < edge.left || right > edge.right;
  const isAboveOrBelow = top < edge.top || bottom > edge.bottom;

  return isBeside || isAboveOrBelow;
};

const isSeen = (element: Element) => {
  const { width, height } = element.getBoundingClientRect();

  return width > 0 && height > 0 && element.checkVisibility({ visibilityProperty: true });
};

const styleOf = (element: Element) => {
  const computed = getComputedStyle(element);
  const { fontSize: size, lineHeight: line, fontWeight: weight } = computed;
  const { fontStyle: slant, fontFamily: family } = computed;

  return { size, line, weight, slant, family };
};

const hasOwnText = ({ childNodes }: Element) =>
  [...childNodes].some(
    ({ nodeType, textContent }) => nodeType === Node.TEXT_NODE && textContent?.trim() !== '',
  );

const measureTokens = (names: readonly string[]): readonly MeasuredToken[] =>
  names.map((name) => {
    const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    const sample = document.createElement('span');
    const isWhole = CSS.supports('font', value);
    const property = isWhole ? 'font' : 'font-size';

    sample.style.setProperty(property, `var(${name})`);
    document.body.append(sample);

    const style = styleOf(sample);

    sample.remove();

    return { isWhole, isSize: CSS.supports('font-size', value), style };
  });

const measureParts = (roots: string, marks: readonly string[]): readonly MeasuredPart[] =>
  [...document.querySelectorAll<HTMLElement>(roots)].map((root) => {
    const row = root.closest<HTMLElement>('.library-row');
    // What opens over the page may leave the stage.
    const stage = root.matches('.library-box') ? root.closest('.library-stage') : null;

    const elements = [...root.querySelectorAll('*')].map((element) => ({
      text: element.textContent.trim(),
      tag: element.localName,
      style: styleOf(element),
      isCut: isCut(element),
      isOutside: isOutside(element, stage),
      isSeen: isSeen(element),
      isMarked: marks.some((mark) => element.hasAttribute(mark)),
      hasOwnText: hasOwnText(element),
    }));

    return { name: row?.dataset['example'] ?? '', elements };
  });

export const offerMeasures = (): void => {
  Object.assign(globalThis, { stommeUiLibrary: { measureParts, measureTokens } });
};
