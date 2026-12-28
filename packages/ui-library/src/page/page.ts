import { Cause, Effect } from 'effect';

import type { Entry } from '../entry.ts';
import { findLinks } from '../links.ts';
import type { Links } from '../links.ts';
import { addressOf, button, link, make, words } from './elements.ts';
import { fileButtons } from './file.ts';
import { offerMeasures } from './measure.ts';
import { rowOf } from './row.ts';
import { applyTheme, hasDarkTheme, themeButtons } from './theme.ts';
import { tokenGroups, tokensIn } from './tokens.ts';
import type { TokenGroup } from './tokens.ts';
import { tokenRow } from './tokenSamples.ts';
import { applyWidth, widthButtons } from './width.ts';

export interface LibraryStart {
  readonly title: string;
  readonly marks: readonly string[];
  /** The Vite root on this machine, for the editor. */
  readonly root: string;
  /** The start of every address on the development server. */
  readonly base: string;
  readonly tokenSheets: readonly string[];
  readonly setUp: () => Promise<void>;
  /** Loaded late, so that a file of examples that cannot start is reported and not a blank page. */
  readonly load: () => Promise<readonly Entry[]>;
}

type Shown =
  | { readonly kind: 'component'; readonly name: string }
  | { readonly kind: 'example'; readonly name: string; readonly component: string }
  | { readonly kind: 'tokens'; readonly name: string };

const byId = (id: string) => {
  const element = document.getElementById(id);

  if (element === null) {
    throw new Error(`The page has no element with the id "${id}".`);
  }

  return element;
};

const shownIn = (query: URLSearchParams, entries: readonly Entry[]): Shown => {
  const example = query.get('example');
  const tokens = query.get('tokens');

  if (example !== null) {
    const [component = example] = example.split('/');

    return { kind: 'example', name: example, component };
  }

  return tokens === null
    ? { kind: 'component', name: query.get('component') ?? entries[0]?.component ?? '' }
    : { kind: 'tokens', name: tokens };
};

const drawProblem = (root: HTMLElement, problem: string) => {
  const alert = make('p', 'library-problem', problem);

  alert.setAttribute('role', 'alert');
  root.append(alert);
  root.dataset['library'] = 'failed';
};

const drawMenu = (entries: readonly Entry[], groups: readonly TokenGroup[], shown: Shown) => {
  const component = shown.kind === 'example' ? shown.component : shown.name;

  const sectionOf = (
    title: string,
    kind: 'component' | 'tokens',
    names: readonly string[],
  ): HTMLElement => {
    const links = names.map((name) => {
      const item = link(words(name), addressOf(kind, name), 'library-item');

      item.dataset[kind] = name;

      if (name === component && (kind === 'tokens') === (shown.kind === 'tokens')) {
        item.setAttribute('aria-current', 'page');
      }

      return item;
    });

    return make('section', 'library-group', make('h2', 'library-group-name', title), ...links);
  };

  const titles = [...new Set(entries.map(({ group }) => group))];

  const sections = titles.map((title) => {
    const members = entries.filter(({ group }) => group === title);

    return sectionOf(title, 'component', [...new Set(members.map((entry) => entry.component))]);
  });

  const reference = groups.map(({ name }) => name);
  const menu = byId('library-menu');

  menu.append(...sections);

  if (reference.length > 0) {
    menu.append(sectionOf('Reference', 'tokens', reference));
  }

  menu.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' });
};

const drawHeading = (root: HTMLElement, name: string, note: string, themeChanged: () => void) => {
  const title = make('h1', 'library-title', words(name));

  // So that the focus has a place to go when a button in the heading hides itself.
  title.tabIndex = -1;

  const line = make('div', 'library-line', title, make('p', 'library-note', note));
  const heading = make('header', 'library-heading', line);

  const settings = make('div', 'library-settings');

  if (hasDarkTheme()) {
    settings.append(themeButtons(themeChanged));
  }

  line.append(settings);

  root.append(heading);

  // Else a person who came by keyboard would start at the top of the menu again.
  if (document.referrer.startsWith(`${location.origin}${location.pathname}`)) {
    title.focus({ preventScroll: true });
  }

  return { heading, line, title, settings };
};

type Heading = ReturnType<typeof drawHeading>;

const drawLinks = ({ heading }: Heading, { uses, usedIn }: Links) => {
  const lines = [
    { text: 'Uses', components: uses },
    { text: 'Used in', components: usedIn },
  ].filter(({ components }) => components.length > 0);

  if (lines.length === 0) {
    return;
  }

  const drawn = lines.flatMap(({ text, components }) => {
    const links = components.map((name) => link(words(name), addressOf('component', name)));

    return [make('dt', '', text), make('dd', '', ...links)];
  });

  heading.append(make('dl', 'library-uses', ...drawn));
};

/** The `font` property is empty when the project sets a part that it cannot hold. */
const bodyFont = () => {
  const { fontWeight, fontSize, fontFamily } = getComputedStyle(document.body);

  return `${fontWeight} ${fontSize} ${fontFamily}`;
};

const placeOf = (state: unknown) =>
  typeof state === 'object' && state !== null && 'top' in state ? Number(state.top) : 0;

const drawExamples = (root: HTMLElement, entries: readonly Entry[], { line, title }: Heading) => {
  const changed = () =>
    root.querySelectorAll<HTMLButtonElement>('.library-stage > .library-reset:not([hidden])');

  const resetAll = button('library-reset-all', 'Reset all', () => {
    for (const reset of changed()) {
      reset.click();
    }

    title.focus();
  });

  // A page that only reads this mark must learn about a failure too.
  const settled = () => {
    const stages = [...root.querySelectorAll<HTMLElement>('.library-stage')];
    const states = new Set(stages.map(({ dataset }) => dataset['state']));

    if (states.has('loading')) {
      return;
    }

    // The examples are drawn after the page loads, too late for the browser to find the place again.
    if (root.dataset['library'] === undefined) {
      window.scrollTo(0, placeOf(history.state));
    }

    root.dataset['library'] = states.has('failed') ? 'failed' : 'ready';
  };

  const resetChanged = () => {
    resetAll.hidden = entries.length === 1 || changed().length === 0;
  };

  const rows = entries.map((entry) => rowOf(entry, { settled, resetChanged }));

  resetAll.hidden = true;
  line.append(resetAll);
  root.append(...rows.map(({ element }) => element));

  return Effect.forEach(rows, ({ show }) => show, { concurrency: 'unbounded', discard: true });
};

const drawTokens = (root: HTMLElement, groups: readonly TokenGroup[], name: string) => {
  const group = groups.find((one) => one.name === name);

  if (group === undefined) {
    drawProblem(root, `There is no page of tokens with the name "${name}".`);

    return;
  }

  const rowsNow = () => group.tokens.map((token) => tokenRow(token));
  const list = make('div', 'library-tokens');

  drawHeading(root, name, 'From the style sheets of the project', () => {
    list.replaceChildren(...rowsNow());
  });

  root.append(list);
  list.append(...rowsNow());
  root.dataset['library'] = 'ready';
};

const countOf = (count: number) => (count === 1 ? '1 state' : `${count} states`);

const drawStates = Effect.fnUntraced(function* (
  root: HTMLElement,
  entries: readonly Entry[],
  { marks, root: folder, base }: LibraryStart,
  shown: Exclude<Shown, { readonly kind: 'tokens' }>,
) {
  const component = shown.kind === 'example' ? shown.component : shown.name;
  const states = entries.filter((entry) => entry.component === component);
  const place = states.findIndex(({ example }) => example.name === shown.name);
  const isAlone = shown.kind === 'example';
  const isUnknown = isAlone ? place === -1 : states.length === 0;

  if (isUnknown) {
    drawProblem(root, `There is no ${shown.kind} with the name "${shown.name}".`);

    return;
  }

  const count = countOf(states.length);
  const note = isAlone ? `State ${place + 1} of ${states.length}` : count;
  const heading = drawHeading(root, component, note, () => undefined);
  const drawn = isAlone ? states.slice(place, place + 1) : states;

  heading.settings.prepend(
    widthButtons(
      root,
      drawn.flatMap(({ example }) => example.widths ?? []),
    ),
  );

  applyWidth(root);

  if (isAlone) {
    const near = [
      { text: 'Previous', other: states[place - 1] },
      { text: 'Next', other: states[place + 1] },
    ].map(({ text, other }) =>
      other === undefined
        ? make('span', 'library-note', text)
        : link(text, addressOf('example', other.example.name)),
    );

    heading.line.append(link('All states', addressOf('component', component)), ...near);
  }

  // Before the examples, because the page is ready when the last one shows, and a picture taken then
  // must have the links.
  const links = marks.length === 0 ? undefined : (yield* findLinks(entries, marks)).get(component);

  if (links !== undefined) {
    drawLinks(heading, links);
  }

  heading.line.append(...fileButtons(drawn, folder, base));

  yield* drawExamples(root, drawn, heading);
});

/** Draws the page and keeps it alive. The Vite plugin writes the module that calls this. */
export const startLibrary = (start: LibraryStart): void => {
  const { title, tokenSheets, setUp, load } = start;
  const root = byId('library');

  offerMeasures();
  history.scrollRestoration = 'manual';

  window.addEventListener('scrollend', () => {
    history.replaceState({ top: window.scrollY }, '');
  });

  const page = Effect.gen(function* () {
    yield* Effect.promise(setUp);

    const entries = yield* Effect.promise(load);

    if (entries.length === 0) {
      throw new Error('No file with examples matches the globs in the Vite config.');
    }

    applyTheme();
    root.dataset['themes'] = hasDarkTheme() ? 'light dark' : 'light';

    // A script takes its picture as soon as the page is ready.
    yield* Effect.promise(() => document.fonts.load(bodyFont()));

    const shown = shownIn(new URLSearchParams(location.search), entries);
    const groups = tokenGroups(tokensIn(tokenSheets));

    document.title = `${words(shown.name).replace('/', ': ')} · ${title} UI library`;
    drawMenu(entries, groups, shown);

    if (shown.kind === 'tokens') {
      drawTokens(root, groups, shown.name);

      return;
    }

    yield* drawStates(root, entries, start, shown);
  }).pipe(
    Effect.catchCause((cause) =>
      Effect.sync(() => {
        drawProblem(root, Cause.pretty(cause));
      }),
    ),
  );

  Effect.runFork(page);
};
