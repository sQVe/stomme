import { Effect } from 'effect';
import type { Scope } from 'effect';

/** One state of a component, as the library shows it and the checks read it. */
export interface Example {
  /** The component and the state, such as `Button/disabled`. */
  readonly name: string;
  /** What a person must see. */
  readonly shows: string;
  /** How wide its box is, when the usual width says too little. */
  readonly width?: 'narrow' | 'wide' | 'full';
  /**
   * How a person opens the part that starts closed, such as a menu, so the browser check can look
   * inside it. The text is a Playwright selector that finds one element in the box.
   */
  readonly opens?: { readonly click: string } | { readonly rightClick: string };
  readonly mount: (container: HTMLElement) => Effect.Effect<unknown, never, Scope.Scope>;
  /** What it fails to show, found without a browser. */
  readonly check?: Effect.Effect<readonly string[]>;
  /** The values of these attributes in what it draws, read without a browser. */
  readonly marks?: (attributes: readonly string[]) => Effect.Effect<readonly string[]>;
}

export interface Built {
  readonly element: HTMLElement;
  /** Frees what the element holds when the example goes away. */
  readonly close?: () => void;
}

/** Examples of code that builds DOM nodes itself. Only a browser can draw them. */
export const builtExamplesOf =
  (component: string) =>
  (state: string, shows: string, build: () => Built): Example => ({
    name: `${component}/${state}`,
    shows,
    mount: (container) =>
      Effect.acquireRelease(
        Effect.sync(() => {
          const built = build();

          container.append(built.element);

          return built;
        }),
        ({ close }) => Effect.sync(() => close?.()),
      ),
  });
