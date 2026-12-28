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

export interface MeasuredPart {
  /** The name of the example. */
  readonly name: string;
  readonly elements: readonly MeasuredElement[];
}

type Axis = 'overflowX' | 'overflowY';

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

const ownTexts = ({ childNodes }: Element) =>
  [...childNodes].filter(
    ({ nodeType, textContent }) => nodeType === Node.TEXT_NODE && textContent?.trim() !== '',
  );

/** Text can run out of an element that has a width of its own. */
const textBoxes = (element: Element) =>
  ownTexts(element).map((text) => {
    const range = document.createRange();

    range.selectNodeContents(text);

    return range.getBoundingClientRect();
  });

/** A tooltip that waits for the pointer can be hidden and still have a place. */
const isShown = (element: Element): boolean => {
  const { display, visibility } = getComputedStyle(element);
  const { parentElement } = element;

  // It has no box of its own, so the browser calls it hidden while its text shows.
  return display === 'contents' && parentElement !== null
    ? visibility === 'visible' && isShown(parentElement)
    : element.checkVisibility({ opacityProperty: true, visibilityProperty: true });
};

const hasHiddenContent = (element: Element) => {
  const { overflowX, overflowY, textOverflow } = getComputedStyle(element);
  const { scrollWidth, clientWidth, scrollHeight, clientHeight } = element;
  const hidesBeside = hiding.has(overflowX) && textOverflow !== 'ellipsis';
  const isCutBeside = hidesBeside && scrollWidth > clientWidth + 1;
  const isCutBelow = hiding.has(overflowY) && scrollHeight > clientHeight + 1;

  return isCutBeside || isCutBelow;
};

/** Parts that no person sees and that take no room, such as a tooltip that waits. */
const waitingIn = (element: Element) =>
  [...element.querySelectorAll<HTMLElement | SVGElement>('*')].filter((one) => {
    const isPlaced = ['absolute', 'fixed'].includes(getComputedStyle(one).position);

    // A part can show inside a hidden one.
    return isPlaced && ![one, ...one.querySelectorAll('*')].some(isShown);
  });

/** What fades in or out is judged by how it ends. */
const finishAnimations = () => {
  for (const animation of document.getAnimations()) {
    if (animation.effect?.getComputedTiming().endTime !== Infinity) {
      animation.finish();
    }
  }
};

/** Measures without some parts, and puts them back before the browser draws. */
const without = <Value>(parts: readonly (HTMLElement | SVGElement)[], measure: () => Value) => {
  const styles = parts.map((part) => part.getAttribute('style'));

  for (const part of parts) {
    part.style.setProperty('display', 'none', 'important');
  }

  const measured = measure();

  for (const [index, part] of parts.entries()) {
    const style = styles[index] ?? null;

    if (style === null) {
      part.removeAttribute('style');
    } else {
      part.setAttribute('style', style);
    }
  }

  // A part that comes back starts its animations again.
  finishAnimations();

  return measured;
};

const isCut = (element: Element) => {
  if (mayHide(element) || !hasHiddenContent(element)) {
    return false;
  }

  const waiting = waitingIn(element);

  // A part that waits makes an element scroll too.
  return waiting.length === 0 || without(waiting, () => hasHiddenContent(element));
};

const moving = new Set([
  'transform',
  'translate',
  'rotate',
  'scale',
  'perspective',
  'filter',
  'backdrop-filter',
  'contain',
]);

/** Whether a fixed element inside this one is placed by it instead of by the window. */
const placesFixed = (element: Element) => {
  const style = getComputedStyle(element);

  const moves = [
    style.transform,
    style.translate,
    style.rotate,
    style.scale,
    style.perspective,
    style.filter,
    style.backdropFilter,
  ].some((value) => value !== 'none' && value !== '');

  const willMove = style.willChange.split(/,\s*/u).some((name) => moving.has(name));
  const isMoved = moves || willMove || style.transformStyle === 'preserve-3d';
  const isContained = /layout|paint|strict|content/u.test(style.contain);
  const isIsolated = isContained || style.contentVisibility === 'auto';

  return isMoved || isIsolated;
};

const placesAbsolute = (element: Element) =>
  getComputedStyle(element).position !== 'static' || placesFixed(element);

const closest = (
  element: Element | null,
  matches: (candidate: Element) => boolean,
): Element | null =>
  element === null || matches(element) ? element : closest(element.parentElement, matches);

/** The element whose overflow can hide this one. A placed element skips those that do not place it. */
const holderOf = (element: Element) => {
  const { position } = getComputedStyle(element);

  if (position === 'fixed') {
    return closest(element.parentElement, placesFixed);
  }

  return position === 'absolute'
    ? closest(element.parentElement, placesAbsolute)
    : element.parentElement;
};

/** What scrolls or is cut inside the stage is not outside it. */
const isHeldBack = (holder: Element | null, stage: Element, axis: Axis): boolean => {
  if (holder === null || holder === stage || !stage.contains(holder)) {
    return false;
  }

  return getComputedStyle(holder)[axis] !== 'visible' || isHeldBack(holderOf(holder), stage, axis);
};

/** Under a width that someone picked, the box says how wide the example may be. */
const edgeOf = (stage: Element) => {
  const { left, right, top, bottom } = stage.getBoundingClientRect();
  const box = stage.closest('.library[data-width]') && stage.querySelector('.library-box');

  if (box === null) {
    return { left, right, top, bottom };
  }

  const exact = box.getBoundingClientRect();

  // Half a pixel can be left when the browser centers an example.
  return { left: exact.left - 1, right: exact.right + 1, top, bottom };
};

const isOutside = (element: Element, stage: Element | null) => {
  if (stage === null) {
    return false;
  }

  const edge = edgeOf(stage);

  const isBeyond = (box: DOMRect, holder: Element | null) => {
    const isBeside = box.left < edge.left || box.right > edge.right;
    const isAboveOrBelow = box.top < edge.top || box.bottom > edge.bottom;
    const escapesBeside = isBeside && !isHeldBack(holder, stage, 'overflowX');
    const escapesBelow = isAboveOrBelow && !isHeldBack(holder, stage, 'overflowY');
    const escapes = escapesBeside || escapesBelow;

    return box.width > 0 && escapes;
  };

  const isBoxBeyond = isBeyond(element.getBoundingClientRect(), holderOf(element));

  return isBoxBeyond || textBoxes(element).some((box) => isBeyond(box, element));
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

const measureParts = (roots: string, marks: readonly string[]): readonly MeasuredPart[] => {
  finishAnimations();

  return [...document.querySelectorAll<HTMLElement>(roots)].map((root) => {
    const row = root.closest<HTMLElement>('.library-row');
    const isBox = root.matches('.library-box');
    // What opens over the page may leave the stage.
    const stage = isBox ? root.closest('.library-stage') : null;
    const inside = [...root.querySelectorAll('*')];
    const isOnlyInside = isBox && ownTexts(root).length === 0;
    const drawn = isOnlyInside ? inside : [root, ...inside];

    const elements = drawn.map((element) => ({
      text: element.textContent.trim(),
      tag: element.localName,
      style: styleOf(element),
      isCut: isShown(element) && isCut(element),
      isOutside: isShown(element) && isOutside(element, stage),
      isSeen: isSeen(element),
      isMarked: marks.some((mark) => element.hasAttribute(mark)),
      hasOwnText: ownTexts(element).length > 0,
    }));

    return { name: row?.dataset['example'] ?? '', elements };
  });
};

export const offerMeasures = (): void => {
  Object.assign(globalThis, { stommeUiLibrary: { measureParts, measureTokens } });
};
