import { builtExamplesOf } from '@sqve/stomme-ui-library';
import type { Example } from '@sqve/stomme-ui-library';

const example = builtExamplesOf('Note');

export const examples: readonly Example[] = [
  example('standard', 'One line of text, without a mark.', () => {
    const element = document.createElement('p');

    element.style.fontSize = 'var(--text-size-body)';
    element.textContent = 'A note';

    return { element };
  }),
];
