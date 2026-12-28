import { button, make } from './elements.ts';

const devices = { phone: 320, widePhone: 480, tablet: 768 };
const usual = 'Default';
const parameter = 'width';

/** Anything but a whole number of pixels, which a person can type in the address, counts as none. */
const pickedWidth = () => {
  const width = Number(new URLSearchParams(location.search).get(parameter));

  return Number.isSafeInteger(width) && width > 0 ? String(width) : usual;
};

const pickWidth = (width: string) => {
  const address = new URL(location.href);

  if (width === usual) {
    address.searchParams.delete(parameter);
  } else {
    address.searchParams.set(parameter, width);
  }

  history.replaceState(history.state, '', address);
};

/** Makes every box as wide as the address says. */
export const applyWidth = (root: HTMLElement): void => {
  const width = Number(pickedWidth());

  if (width > 0) {
    root.dataset['width'] = String(width);
    root.style.setProperty('--library-width', `${width}px`);
  } else {
    delete root.dataset['width'];
  }
};

/** Buttons that change the width of every box and leave each example as it is. */
export const widthButtons = (root: HTMLElement, widths: readonly number[]): HTMLElement => {
  const group = make('div', 'library-choices');
  const picked = Number(pickedWidth());
  const all = [...Object.values(devices), ...widths, ...(picked > 0 ? [picked] : [])];
  const offered = [...new Set(all)].toSorted((first, second) => first - second);

  const showPicked = () => {
    for (const one of buttons) {
      one.setAttribute('aria-pressed', String(one.textContent === pickedWidth()));
    }
  };

  const buttons = [usual, ...offered.map(String)].map((width) =>
    button('library-width', width, () => {
      pickWidth(width);
      applyWidth(root);
      showPicked();
    }),
  );

  group.append(make('span', 'library-note', 'Box width'), ...buttons);
  buttons[0]?.setAttribute('title', 'The width that each example has by itself');
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', 'Box width in pixels');
  showPicked();

  return group;
};
