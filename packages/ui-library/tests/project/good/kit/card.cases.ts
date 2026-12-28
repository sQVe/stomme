import type { Example } from '@sqve/stomme-ui-library';
import { examplesOf } from '@sqve/stomme-ui-library/effect-ui';
import { Schema } from 'effect';
import { UiSchema } from 'effect/ui';
import { Html } from 'effect/ui/html';
import { HtmlLocator } from 'effect/ui/html/testing';

import { button } from './button.ts';

const message = UiSchema.TaggedEnum({ Pressed: {} });

const card = Html.component({
  name: 'Card',
  props: Schema.Struct({ title: Schema.String }),
  model: Schema.Struct({ isDone: Schema.Boolean }),
  message,
}).make({
  init: () => ({ isDone: false }),
  update: { Pressed: () => ({ isDone: true }) },
  view: (h, { isDone }) => {
    const text = isDone ? 'Done.' : 'Not done yet.';

    return h.section
      .class('card')
      .attr('data-kit', 'card')
      .children(
        h.h3.class('card-title').children(h.props.title),
        h.p.class('card-text').children(text),
        button(h, 'Finish', message.Pressed()),
      );
  },
});

const example = examplesOf(card);

export const examples: readonly Example[] = [
  {
    ...example(
      'standard',
      { title: 'Water the plants' },
      'A title, a line of text and a button.',
      HtmlLocator.role('heading', { name: 'Water the plants' }),
      HtmlLocator.role('button', { name: 'Finish' }),
    ),
    width: 'narrow',
    widths: [240],
  },
];
