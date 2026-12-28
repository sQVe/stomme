import { builtExamplesOf } from '@sqve/stomme-ui-library';
import type { Example } from '@sqve/stomme-ui-library';
import { viewExamplesOf } from '@sqve/stomme-ui-library/effect-ui';
import { Effect, Schema } from 'effect';
import { HtmlLocator } from 'effect/ui/html/testing';

const textOf = (className: string, text: string) => () => {
  const element = document.createElement('p');

  element.className = className;
  element.textContent = text;

  return { element };
};

const buttonThatOpens = (openPart?: () => HTMLElement) => () => {
  const element = document.createElement('div');
  const button = document.createElement('button');

  button.type = 'button';
  button.className = 'small';
  button.textContent = 'Open';

  button.addEventListener('contextmenu', (event) => {
    event.preventDefault();

    if (openPart !== undefined) {
      element.append(openPart());
    }
  });

  element.append(button);

  return { element };
};

const paleMenu = () => {
  const menu = document.createElement('div');
  const item = document.createElement('div');

  menu.setAttribute('role', 'menu');
  menu.setAttribute('aria-label', 'Pale');
  item.setAttribute('role', 'menuitem');
  item.className = 'pale';
  item.textContent = 'Pale item';
  menu.append(item);

  return menu;
};

const fixedInClipped = () => {
  const { element } = textOf('clips', 'Held')();

  element.append(textOf('escapes', 'Escaped')().element);

  return { element };
};

const shapeInClipped = () => {
  const { element } = textOf('clips', 'Held')();
  const shape = document.createElementNS('http://www.w3.org/2000/svg', 'svg');

  shape.setAttribute('class', 'far');
  shape.setAttribute('role', 'img');
  shape.setAttribute('aria-label', 'Shape');
  element.append(shape);

  return { element };
};

const fixedInScroller = () => {
  const { element } = textOf('scrolls', 'Held')();

  element.tabIndex = 0;
  element.append(textOf('escapes far', 'Reached by scrolling')().element);

  return { element };
};

const hiddenOutside = () => {
  const { element } = textOf('room', 'Shown')();

  const { element: wrapper } = textOf('no-box', 'Fits')();

  element.append(wrapper);

  for (const className of ['hidden-far', 'clear-far']) {
    const { element: tip } = textOf(className, 'Waits for the pointer')();

    element.append(tip);
  }

  return { element };
};

const shownInHidden = () => {
  const { element } = textOf('room', 'Held')();
  const { element: hidden } = textOf('hidden-far', '')();

  hidden.append(textOf('shows', 'Shown again')().element);
  element.append(hidden);

  return { element };
};

const longInNoBox = () => {
  const { element } = textOf('runs-out', '')();
  const { element: wrapper } = textOf('no-box', 'Without a box '.repeat(20))();

  element.append(wrapper);

  return { element };
};

const narrowBox = 260;

const complainsWhenNarrow = () => {
  const { element } = textOf('', 'Never narrow')();

  new ResizeObserver(() => {
    if ((element.parentElement?.clientWidth ?? narrowBox) < narrowBox) {
      console.error('Too narrow for me');
    }
  }).observe(element);

  return { element };
};

const text = builtExamplesOf('Text');
const opening = builtExamplesOf('Opening');
const broken = builtExamplesOf('Broken');
const missing = viewExamplesOf('Missing', Schema.Boolean);

export const examples: readonly Example[] = [
  text('cut', 'Its end is missing.', textOf('cut', 'A line that is cut')),
  text('dots', 'Dots show that there is more.', textOf('cut dots', 'A line that has dots')),
  text('outside', 'It has left its box.', textOf('outside', 'Far away')),
  text('runsOut', 'It runs out of its box.', textOf('runs-out', 'Far too long '.repeat(20))),
  text('escapes', 'It leaves the element that would cut it.', fixedInClipped),
  text('shape', 'A shape leaves too.', shapeInClipped),
  text('scrolls', 'A moved box places what is fixed in it.', fixedInScroller),
  text('waits', 'What waits for the pointer is not outside.', hiddenOutside),
  text('suffix', 'Its generated end is missing.', textOf('suffix', 'Word')),
  text(
    'fadesIn',
    'It is clear until it fades in.',
    textOf('cut fades-in', 'A late line that is cut'),
  ),
  text('shows', 'It shows inside a hidden part.', shownInHidden),
  text('noBox', 'Its wrapper has no box.', longInNoBox),
  { ...text('wide', 'It needs 300 pixels.', textOf('wide', 'Wide')), widths: [200, 300] },
  text('wideOnly', 'It names no other width.', complainsWhenNarrow),
  {
    ...text('breaks', 'It fails in a narrow box.', textOf('', '')),
    widths: [200],
    mount: (container) =>
      Effect.sync(() => {
        container.textContent = 'Drawn';

        if (container.clientWidth < narrowBox) {
          throw new Error('Too narrow to draw');
        }
      }),
  },
  text('odd', 'Another font.', textOf('odd', 'Odd font')),
  text('small', 'A size of the project.', textOf('small', 'Small font')),
  text('pale', 'Too pale to read.', textOf('pale', 'Pale text')),
  text('blank', 'Nothing.', textOf('', '')),
  { ...opening('nothing', 'It never opens.', buttonThatOpens()), opens: { rightClick: 'button' } },
  {
    ...opening('hover', 'Its tip never shows.', buttonThatOpens()),
    opens: { hover: 'button' },
  },
  {
    ...opening('pale', 'Its menu is too pale.', buttonThatOpens(paleMenu)),
    opens: { rightClick: 'button' },
  },
  broken('throws', 'It fails.', () => {
    throw new Error('No data came');
  }),
  missing(
    'locator',
    false,
    'A button that is not there.',
    (h) => h.p.children('No button'),
    HtmlLocator.role('button', { name: 'Go' }),
  ),
];
