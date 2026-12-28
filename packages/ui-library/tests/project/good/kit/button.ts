import type { View } from 'effect/ui';
import type { Html } from 'effect/ui/html';

export const button = <Message>(
  h: Html.H<Message>,
  label: string,
  onPress: Message,
  look: 'plain' | 'commit' = 'plain',
): View.Content<Message> =>
  h.button
    .class('button')
    .attr('type', 'button')
    .attr('data-kit', 'button')
    .attr('data-look', look)
    .on('click', onPress)
    .children(label);
