import { builtExamplesOf } from '@sqve/stomme-ui-library';
import type { Example } from '@sqve/stomme-ui-library';

// A module that cannot start in one theme only.
if (matchMedia('(prefers-color-scheme: dark)').matches) {
  throw new Error('No dark colors yet');
}

export const examples: readonly Example[] = [
  builtExamplesOf('Note')('standard', 'One line of text.', () => {
    const element = document.createElement('p');

    element.textContent = 'A note';

    return { element };
  }),
];
