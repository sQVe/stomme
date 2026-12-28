# stomme-ui-library

stomme-ui-library gives a project a UI library: a development page that shows each component in all
its states. It also checks those states in a browser, and makes before and after pictures of the
ones that changed.

It runs on [Vite Plus](https://viteplus.dev) and Node 24. It draws
[Effect UI](https://effect.website) components, and any code that builds DOM nodes.

## Install

```sh
pnpm add --save-dev --save-exact @sqve/stomme-ui-library vite-plus@1.8.0
pnpm add --save-exact effect@4.2.0
```

The package pins the Vite Plus version it supports, and accepts any patch of its Effect version. The
commands need Google Chrome or Chromium. They look for `chromium` or `google-chrome` on the `PATH`.
Set `CHROMIUM_PATH` for a browser elsewhere.

## Set up

Add the plugin to `vite.config.ts`. Paths start at the Vite root:

```ts
import { uiLibrary } from '@sqve/stomme-ui-library/vite';
import { defineConfig } from 'vite-plus';

export default defineConfig({
  plugins: [
    uiLibrary({
      title: 'My app',
      examples: { Kit: 'src/kit/**/*.cases.ts', Screens: 'src/ui/**/*.cases.ts' },
      styles: ['src/kit/kit.css'],
      tokens: ['src/kit/tokens.css'],
    }),
  ],
});
```

Start the development server and open `/ui-library/`. A build never contains the page.

| Option            | What it holds                                                                                                                                |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `title`           | The name of the project.                                                                                                                     |
| `examples`        | The groups in the menu, each with the glob or globs of its example files.                                                                    |
| `styles`          | The style sheets that the components need. The `tokens` sheets apply too.                                                                    |
| `tokens`          | The style sheets that define the design tokens. The page shows each token with its value and the comment after it.                           |
| `setup`           | A module that runs first, for what the app sets up once, such as a place for tooltips.                                                       |
| `marks`           | Attributes whose value names the component that drew an element, such as `data-kit`. The page then links the components that use each other. |
| `skippedAxeRules` | The [axe rules](https://dequeuniversity.com/rules/axe/) that the project does not follow. Say why in a comment.                              |

The page offers a light and a dark theme when the styles use `prefers-color-scheme`, or a
`color-scheme` with both. To give the examples another background or more room, style
`.library-stage` in a sheet of the project. `[data-group='Kit'] .library-stage` reaches one group.

## Write examples

Put the examples of a component in a `*.cases.ts` file beside it. Export them as `examples`. The
name of an example is its component and state, and the text says what a person must see.

For a view function, `viewExamplesOf` holds one value that the view can change:

```ts
import type { Example } from '@sqve/stomme-ui-library';
import { viewExamplesOf } from '@sqve/stomme-ui-library/effect-ui';
import { Schema } from 'effect';
import { HtmlLocator } from 'effect/ui/html/testing';

import { button } from './button.ts';

const example = viewExamplesOf('Button', Schema.Finite);

export const examples: readonly Example[] = [
  example(
    'standard',
    0,
    'A thin edge. The number grows with each press.',
    (h, count, change) => button(h, `Pressed ${count}`, change(count + 1)),
    HtmlLocator.role('button', { name: 'Pressed 0' }),
  ),
];
```

| Function                       | Import from  | Use it for                         | Arguments after the state                                      |
| ------------------------------ | ------------ | ---------------------------------- | -------------------------------------------------------------- |
| `viewExamplesOf(name, schema)` | `/effect-ui` | A view function.                   | The first value, the text, the view, and locators if you want. |
| `examplesOf(component)`        | `/effect-ui` | An Effect UI component.            | Its props, the text, and at least one locator.                 |
| `builtExamplesOf(name)`        | The package  | Code that builds DOM nodes itself. | The text and a function that returns `{ element, close }`.     |

Each locator must match one element, or the example fails. Three more fields fit any example:

```ts
{
  ...example('standard', false, 'Press the button to open the list.', draw),
  // The width of its box: 'narrow', 'wide' or 'full'.
  width: 'wide',
  // More widths that it must fit, in pixels.
  widths: [280, 420],
  // How a person opens a part that starts closed. The text is a Playwright selector.
  opens: { click: 'role=button[name="Show"]' },
}
```

`opens` also takes `rightClick`, `hover` and `focus` in place of `click`, such as
`{ hover: 'button' }` for a tooltip. The part must be a `<dialog>`, a popover, or an element with
the role `dialog`, `menu`, `listbox`, or `tooltip`. The commands find no other.

At a width from `widths`, the box around the example is exactly that wide. The window is not, so a
container query answers to it and a media query does not. The check looks there for cut text, parts
outside the box and console errors, in the first theme only.

The page has a switch for the width of every box, and a button that opens the file with the examples
in your editor. Vite finds the editor that runs, or the one that `LAUNCH_EDITOR` names.

## Check the examples

```sh
pnpm exec stomme-ui-library check
```

The command opens every example in a browser, in each theme of the project. It fails when an
example:

- does not draw, shows nothing, or misses what one of its locators must find
- writes an error to the console
- has an accessibility fault that axe finds, also inside the part that `opens` opens
- cuts text without dots, or draws outside its box, also at each width in its `widths`

With `--text-styles`, each text must also use a `--text-` token from the `tokens` sheets. A token
with a whole `font` value sets the size, line height, weight, slant, and family. A token with only a
size sets the size.

The check cannot tell whether a component looks good. Open the page for that.

## Compare pictures in a pull request

```sh
pnpm exec stomme-ui-library pictures ../base report.html
```

The command draws every example here and in another checkout, such as one of the target branch. It
also draws the example with its part from `opens` open, and at each of its `widths`. It writes a
page with the ones that look different, and prints a summary in Markdown. Differences never fail the
command. Both checkouts need their packages installed.

This GitHub Actions job runs it on a pull request. Pin each action as your project does:

```yaml
pictures:
  runs-on: ubuntu-latest
  continue-on-error: true
  steps:
    - uses: actions/checkout@v7
      with:
        fetch-depth: 0
    - uses: pnpm/action-setup@v6
    - uses: actions/setup-node@v7
      with:
        node-version: 24
        cache: pnpm
    - run: pnpm install --frozen-lockfile
    - run: git worktree add ../base "origin/$GITHUB_BASE_REF"
    - run: pnpm install --frozen-lockfile
      working-directory: ../base
    - run: pnpm exec stomme-ui-library pictures ../base report.html >> "$GITHUB_STEP_SUMMARY"
    - uses: actions/upload-artifact@v7
      with:
        name: ui-library-pictures
        path: report.html
```

## Add your own rules

`@sqve/stomme-ui-library/entries` holds the examples in a Vitest test that uses the same Vite
config. Use it for a rule that only your project has:

```ts
import { entries } from '@sqve/stomme-ui-library/entries';
import { expect, it } from 'vitest';

it('shows every component in its standard state', () => {
  const standard = entries.filter(({ example }) => example.name.endsWith('/standard'));
  const components = new Set(entries.map(({ component }) => component));

  expect(standard).toHaveLength(components.size);
});
```

`isEffectUiExample` from `@sqve/stomme-ui-library/effect-ui` finds the examples that also run
without a browser. Their `play` returns what they draw.

To test how one component behaves in a browser, open its page with `openLibrary` from
`@sqve/stomme-ui-library/browser`. It is an Effect that needs `NodeServices.layer`, and it closes
the browser when its scope ends:

```ts
const { open } = yield * openLibrary();
const page = yield * open({ component: 'Menu' }, { colorScheme: 'dark' });
```

`page` is a Playwright page. Find an example with `[data-example="Menu/standard"]`.

## For agents

`/ui-library/list.json` on the development server lists each example with its component, group,
text, address, file, and the components it uses.
