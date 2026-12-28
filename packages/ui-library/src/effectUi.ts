import { Cause, Effect, Exit, Predicate, Schema } from 'effect';
import type { Data, Scope } from 'effect';
import { UiSchema } from 'effect/ui';
import type { Component, View } from 'effect/ui';
import { BrowserHost, Html } from 'effect/ui/html';
import { HtmlPlay } from 'effect/ui/html/testing';
import { TestHost } from 'effect/ui/testing';
import type { Locator, Play } from 'effect/ui/testing';

import type { Example } from './example.ts';

export type { Example } from './example.ts';

export interface Shown {
  readonly container: TestHost.TestElement;
  readonly all: (locator: Locator.Locator) => readonly TestHost.TestNode[];
}

/** What an example must show: one element for each. */
export type Finds = readonly [Locator.Locator, ...Locator.Locator[]];

/** An example that Effect UI draws, in a browser or on its test host. */
export interface EffectUiExample extends Example {
  /** Each matches one element when the example shows what it says. */
  readonly finds: readonly Locator.Locator[];
  readonly play: Effect.Effect<Shown, Play.StepError, TestHost.TestHost | Scope.Scope>;
}

type Changed<Value> = Data.TaggedEnum<{ Changed: { readonly value: Value } }>;

type Draw<Value> = (
  h: Html.H<Changed<Value>>,
  value: Value,
  change: (value: Value) => Changed<Value>,
) => View.Content<Changed<Value>>;

export const isEffectUiExample = (example: Example): example is EffectUiExample => {
  const canPlay = 'play' in example && Effect.isEffect(example.play);

  return canPlay && 'finds' in example && Array.isArray(example.finds);
};

const marksIn = (node: TestHost.TestNode, attributes: readonly string[]): readonly string[] => {
  if (Predicate.isTagged(node, 'Text')) {
    return [];
  }

  const { attrs, children } = node;

  const own = attributes.flatMap((attribute) => {
    const mark = attrs[attribute];

    return mark === undefined ? [] : [mark];
  });

  return [...own, ...children.flatMap((child) => marksIn(child, attributes))];
};

const problemsIn = ({ container, all }: Shown, finds: readonly Locator.Locator[]) => {
  if (container.children.length === 0) {
    return ['It draws nothing.'];
  }

  return finds.flatMap((locator) => {
    const { length } = all(locator);

    return length === 1
      ? []
      : [`It must show one element with ${locator.description}, but shows ${length}.`];
  });
};

const makeExample = <
  Name extends string,
  Props,
  Model,
  Message,
  Events,
  Elements extends View.Elements,
>(
  component: BrowserHost.HtmlRoot<Elements> &
    Component.Members<Name, Props, Model, Message, Events, never, Elements>,
  state: string,
  given: Props,
  shows: string,
  finds: readonly Locator.Locator[],
): EffectUiExample => {
  const props = Effect.succeed(given);
  const play = Effect.map(HtmlPlay.make(component, props), ({ root }) => root);

  const onTestHost = <Value>(read: (shown: Shown) => Value) =>
    Effect.map(play, read).pipe(Effect.scoped, Effect.provide(TestHost.layer()), Effect.exit);

  return {
    name: `${component.definition.name}/${state}`,
    shows,
    finds,
    play,
    mount: (container) =>
      BrowserHost.mountEffect(component, props, container, { key: state, head: false }),
    check: Effect.map(
      onTestHost((shown) => problemsIn(shown, finds)),
      (exit) => (Exit.isSuccess(exit) ? exit.value : [Cause.pretty(exit.cause)]),
    ),
    // An example that fails says so where it stands, so here it only has no marks.
    marks: (attributes) =>
      Effect.map(
        onTestHost(({ container }) => marksIn(container, attributes)),
        (exit) => (Exit.isSuccess(exit) ? exit.value : []),
      ),
  };
};

/**
 * Examples of a component: the state, its props, what a person must see, and what the example must
 * therefore contain.
 */
export const examplesOf =
  <Name extends string, Props, Model, Message, Events, Elements extends View.Elements>(
    component: BrowserHost.HtmlRoot<Elements> &
      Component.Members<Name, Props, Model, Message, Events, never, Elements>,
  ) =>
  (state: string, given: Props, shows: string, ...finds: Finds): EffectUiExample =>
    makeExample(component, state, given, shows, finds);

/**
 * Examples of a view function, such as `button(h, …)`. Each holds one value, which the view can
 * change, so a switch in an example turns.
 */
export const viewExamplesOf =
  <Value>(component: string, value: Schema.Codec<Value>) =>
  (
    state: string,
    start: Value,
    shows: string,
    draw: Draw<Value>,
    ...finds: readonly Locator.Locator[]
  ): EffectUiExample => {
    const message = UiSchema.TaggedEnum({ Changed: { value } });

    const root = Html.component({
      name: component,
      props: Schema.Struct({}),
      model: Schema.Struct({ value }),
      message,
    }).make({
      init: () => ({ value: start }),
      update: { Changed: (_, { value: next }) => ({ value: next }) },
      view: (h, model) => draw(h, model.value, (next) => message.Changed({ value: next })),
    });

    return makeExample(root, state, {}, shows, finds);
  };
