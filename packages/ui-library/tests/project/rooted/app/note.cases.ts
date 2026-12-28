import { builtExamplesOf } from '@sqve/stomme-ui-library';
import type { Example } from '@sqve/stomme-ui-library';
import { viewExamplesOf } from '@sqve/stomme-ui-library/effect-ui';
import { Schema } from 'effect';
import { View } from 'effect/ui';

const example = builtExamplesOf('Note');

export const examples: readonly Example[] = [
  example('standard', 'One line of text, without a mark.', () => {
    const element = document.createElement('p');

    element.style.fontSize = 'var(--text-size-body)';
    element.textContent = 'A note';

    return { element };
  }),
  viewExamplesOf('Words', Schema.String)('standard', 'Hello', 'Text alone.', (_, text) =>
    View.text(text),
  ),
];
