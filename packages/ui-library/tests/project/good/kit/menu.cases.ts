import type { Example } from '@sqve/stomme-ui-library';
import { viewExamplesOf } from '@sqve/stomme-ui-library/effect-ui';
import { Schema } from 'effect';
import type { View } from 'effect/ui';
import type { Html } from 'effect/ui/html';

const example = viewExamplesOf('Menu', Schema.Boolean);

const sheet = <Message>(h: Html.H<Message>, close: Message): View.Content<Message> =>
  h.div
    .class('menu-sheet')
    .attr('role', 'menu')
    .attr('aria-label', 'Show')
    .children(
      h.button
        .class('menu-item')
        .attr('role', 'menuitem')
        .on('click', close)
        .children('Everything'),
    );

export const examples: readonly Example[] = [
  {
    ...example('standard', false, 'Press the button to open the list.', (h, isOpen, change) => {
      const opened = isOpen ? sheet(h, change(false)) : null;

      const button = h.button
        .class('button')
        .attr('type', 'button')
        .attr('aria-label', 'Open the list')
        .on('click', change(!isOpen))
        .children('Show');

      return h.div.class('menu').attr('data-kit', 'menu').children(button, opened);
    }),
    opens: { click: 'button' },
  },
];
