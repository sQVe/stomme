import { Cause, Effect, Exit } from 'effect';

import type { Entry } from '../entry.ts';
import { addressOf, button, link, make, words } from './elements.ts';

export interface Row {
  readonly element: HTMLElement;
  /** Shows the example, and draws it anew after each Reset. It never ends. */
  readonly show: Effect.Effect<never>;
}

export interface RowEvents {
  /** An example is ready or has failed. */
  readonly settled: () => void;
  /** An example offers Reset, or no longer does. */
  readonly resetChanged: () => void;
}

const problemClass = 'library-problem';
const drewNothing = 'This example failed. It drew no component. The console may say why.';

const setState = (stage: HTMLElement, problem?: string) => {
  stage.dataset['state'] = problem === undefined ? 'ready' : 'failed';
  stage.querySelector(`.${problemClass}`)?.remove();

  if (problem !== undefined) {
    const alert = make('p', problemClass, problem);

    alert.setAttribute('role', 'alert');
    stage.append(alert);
  }
};

/** What the box draws, without the marks that only follow the focus. */
const drawingOf = (box: Element) => box.innerHTML.replaceAll(/ tabindex="-?\d"/gu, '');

const hasDrawing = (box: Element, marks: readonly string[]) => {
  const marked = marks.map((mark) => `[${mark}]`).join(', ');

  return marks.length === 0 ? box.childElementCount > 0 : box.querySelector(marked) !== null;
};

const mountInto = Effect.fnUntraced(function* (
  { example }: Entry,
  stage: HTMLElement,
  reset: HTMLButtonElement,
  marks: readonly string[],
  events: RowEvents,
) {
  const box = make('div', 'library-box');

  const settle = (problem?: string) => {
    setState(stage, problem);
    events.settled();
  };

  stage.replaceChildren(box, reset);
  reset.hidden = true;
  events.resetChanged();

  const mounted = yield* Effect.exit(example.mount(box));

  if (Exit.isFailure(mounted)) {
    settle(`This example failed. ${Cause.pretty(mounted.cause)}`);

    return;
  }

  const missing = yield* example.check ?? Effect.succeed<readonly string[]>([]);
  const broken = missing.length === 0 ? undefined : missing.join(' ');
  let start = drawingOf(box);
  let isUsed = false;

  const offerReset = () => {
    reset.hidden = false;
    events.resetChanged();
  };

  // A view that throws can leave nothing behind, at once or after a click, though its mount succeeds.
  const look = () => {
    // A change can also hide in the state, so once an example has changed, only a reset is certain.
    const drawing = drawingOf(box);

    if (!isUsed) {
      // An open list still settles after it is drawn.
      start = drawing;
    } else if (drawing !== start && reset.hidden !== false) {
      offerReset();
    }

    const problem = hasDrawing(box, marks) ? broken : drewNothing;

    settle(problem);
  };

  look();

  const observer = new MutationObserver(look);

  const use = () => {
    isUsed = true;
  };

  // A screen reader can press a button with a click alone.
  for (const kind of ['pointerdown', 'keydown', 'click']) {
    box.addEventListener(kind, use, { capture: true, once: true });
  }

  // What a person types stands in the field and not in the drawing.
  box.addEventListener('input', offerReset, { capture: true });
  observer.observe(box, { attributes: true, characterData: true, childList: true, subtree: true });

  yield* Effect.addFinalizer(() =>
    Effect.sync(() => {
      observer.disconnect();
    }),
  );
});

const pressed = (reset: HTMLButtonElement) =>
  Effect.callback<Event>((resume) => {
    const press = (event: Event) => {
      resume(Effect.succeed(event));
    };

    reset.addEventListener('click', press, { once: true });
  });

/** One example: what it is, what a person must see, and the component itself. */
export const rowOf = (entry: Entry, marks: readonly string[], events: RowEvents): Row => {
  const { example, component, group } = entry;
  const { name, shows, width = 'usual', opens } = example;
  const state = words(name.slice(component.length + 1));
  const reset = button('library-reset', 'Reset');
  const title = link(state, addressOf('example', name));

  const caption = make(
    'div',
    'library-caption',
    make('h2', 'library-name', title),
    make('p', 'library-note', shows),
  );

  const stage = make('div', 'library-stage');
  const element = make('section', 'library-row', caption, stage);

  stage.dataset['state'] = 'loading';
  stage.dataset['width'] = width;
  element.dataset['example'] = name;
  element.dataset['component'] = component;
  element.dataset['group'] = group;
  element.setAttribute('aria-label', `${words(component)}, ${state}`);

  if (opens !== undefined) {
    const isClick = 'click' in opens;

    element.dataset['opens'] = isClick ? opens.click : opens.rightClick;
    element.dataset['button'] = isClick ? 'left' : 'right';
  }

  const show = mountInto(entry, stage, reset, marks, events).pipe(
    Effect.andThen(pressed(reset)),
    Effect.tap(({ isTrusted }) =>
      Effect.sync(() => {
        // The button hides itself, which would leave the keyboard nowhere. "Reset all" presses it
        // from code and places the focus itself.
        if (isTrusted) {
          title.focus();
        }
      }),
    ),
    Effect.scoped,
    Effect.forever,
  );

  return { element, show };
};
